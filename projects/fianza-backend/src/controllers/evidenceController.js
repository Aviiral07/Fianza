const crypto = require('crypto');
const Agreement = require('../models/Agreement');
const Evidence = require('../models/Evidence');
const DamageReport = require('../models/DamageReport');
const { getCloudinary } = require('../config/cloudinary');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sniffImageMagicBytes } = require('../utils/imageSniffer');
const { computeEvidenceDigest } = require('../utils/evidenceDigest');
const { generateDamageAssessment } = require('../services/aiAssessment');

const VALID_KINDS = new Set(['move_in', 'move_out']);
const MAX_PER_KIND = 50;

function isParty(agreement, userId) {
  const uid = String(userId);
  return (
    String(agreement.landlord) === uid ||
    (agreement.tenant && String(agreement.tenant) === uid)
  );
}

function isPartyOrArbiter(agreement, user) {
  if (isParty(agreement, user._id)) return true;
  return user.role === 'arbiter' && Boolean(agreement.escrow && agreement.escrow.appId);
}

const uploadEvidence = asyncHandler(async (req, res) => {
  const kind = typeof req.body.kind === 'string' ? req.body.kind.trim() : '';
  if (!VALID_KINDS.has(kind)) {
    throw new AppError(400, 'kind must be move_in or move_out');
  }
  if (!req.file || !req.file.buffer) {
    throw new AppError(400, 'Please select a valid image file');
  }

  const mimeType = sniffImageMagicBytes(req.file.buffer);
  if (!mimeType) {
    throw new AppError(400, 'Unsupported image format (JPEG, PNG, GIF, or WebP only)');
  }

  const agreement = await Agreement.findById(req.params.id);
  if (!agreement || !isParty(agreement, req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status !== 'active') {
    throw new AppError(409, 'Evidence can only be uploaded to active agreements');
  }

  const count = await Evidence.countDocuments({ agreement: agreement._id, kind });
  if (count >= MAX_PER_KIND) {
    throw new AppError(409, `Maximum ${MAX_PER_KIND} ${kind} evidence items reached`);
  }

  const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const existing = await Evidence.findOne({ agreement: agreement._id, sha256 }).lean();
  if (existing) {
    throw new AppError(409, 'Duplicate evidence image already uploaded for this agreement');
  }

  const cloudinary = getCloudinary();
  const uploaded = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `fianza/agreements/${agreement._id}/${kind}`,
        public_id: sha256,
        overwrite: false,
        resource_type: 'image',
      },
      (err, result) => {
        if (err) return reject(err);
        if (!result?.secure_url || !result?.public_id) {
          return reject(new Error('Cloudinary returned incomplete upload result'));
        }
        return resolve({ secureUrl: result.secure_url, publicId: result.public_id });
      }
    );
    stream.end(req.file.buffer);
  });

  try {
    const evidence = await Evidence.create({
      agreement: agreement._id,
      uploader: req.user._id,
      kind,
      url: uploaded.secureUrl,
      publicId: uploaded.publicId,
      sha256,
      bytes: req.file.buffer.length,
      mimeType,
    });

    agreement.history.push({
      action: 'evidence_uploaded',
      actor: req.user._id,
      note: `${kind} (${sha256.slice(0, 12)}...)`,
    });
    await agreement.save();

    return res.status(201).json({ evidence });
  } catch (err) {
    await cloudinary.uploader.destroy(uploaded.publicId).catch(() => {});
    throw err;
  }
});

const listEvidence = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id).lean();
  if (!agreement || !isPartyOrArbiter(agreement, req.user)) {
    throw new AppError(404, 'Agreement not found');
  }

  const evidence = await Evidence.find({ agreement: agreement._id })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  return res.json({ evidence });
});

const getEvidenceDigest = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id).lean();
  if (!agreement || !isPartyOrArbiter(agreement, req.user)) {
    throw new AppError(404, 'Agreement not found');
  }

  const filter = { agreement: agreement._id };
  if (req.query.kind && VALID_KINDS.has(req.query.kind)) {
    filter.kind = req.query.kind;
  }

  const evidence = await Evidence.find(filter)
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const digest = computeEvidenceDigest(evidence);
  return res.json({ digest, count: evidence.length });
});

const verifyEvidence = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id).lean();
  if (!agreement || !isPartyOrArbiter(agreement, req.user)) {
    throw new AppError(404, 'Agreement not found');
  }

  const evidence = await Evidence.find({ agreement: agreement._id })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const items = [];
  for (const ev of evidence) {
    let actualSha256 = null;
    let intact = false;
    try {
      const resp = await fetch(ev.url);
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        actualSha256 = crypto.createHash('sha256').update(buf).digest('hex');
        intact = actualSha256 === ev.sha256;
      }
    } catch {
      intact = false;
    }
    items.push({
      id: ev._id,
      kind: ev.kind,
      expectedSha256: ev.sha256,
      actualSha256,
      intact,
    });
  }

  const verified = items.every((item) => item.intact);
  const digest = computeEvidenceDigest(evidence);
  return res.json({ verified, digest, items });
});

const createDamageReport = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id).lean();
  if (!agreement || !isParty(agreement, req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status !== 'active') {
    throw new AppError(409, 'Agreement must be active to generate a damage report');
  }

  const evidences = await Evidence.find({ agreement: agreement._id })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const hasMoveIn = evidences.some((e) => e.kind === 'move_in');
  const hasMoveOut = evidences.some((e) => e.kind === 'move_out');
  if (!hasMoveIn || !hasMoveOut) {
    throw new AppError(400, 'Both move_in and move_out evidence are required');
  }

  const inputEvidenceDigest = computeEvidenceDigest(evidences);
  const assessment = await generateDamageAssessment(evidences);

  const report = await DamageReport.create({
    agreement: agreement._id,
    requestedBy: req.user._id,
    inputEvidenceDigest,
    ...assessment,
  });

  return res.status(201).json({ report });
});

const getDamageReports = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id).lean();
  if (!agreement || !isPartyOrArbiter(agreement, req.user)) {
    throw new AppError(404, 'Agreement not found');
  }

  const reports = await DamageReport.find({ agreement: agreement._id })
    .sort({ createdAt: -1 })
    .lean();

  return res.json({ reports });
});

module.exports = {
  uploadEvidence,
  listEvidence,
  getEvidenceDigest,
  verifyEvidence,
  createDamageReport,
  getDamageReports,
};
