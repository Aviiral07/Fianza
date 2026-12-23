const crypto = require('crypto');
const Agreement = require('../models/Agreement');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { requireNonEmptyString } = require('../utils/validators');

function hashInviteCode(code) {
  return crypto.createHash('sha256').update(code, 'utf8').digest('hex');
}

function isPartyOrArbiter(agreement, user) {
  const uid = String(user._id);
  if (String(agreement.landlord._id || agreement.landlord) === uid) return true;
  if (agreement.tenant && String(agreement.tenant._id || agreement.tenant) === uid) return true;
  if (user.role === 'arbiter' && agreement.escrow && agreement.escrow.appId) return true;
  return false;
}

const createAgreement = asyncHandler(async (req, res) => {
  const prop = req.body.property || {};
  const addrCheck = requireNonEmptyString(prop.address, 'property.address', 300);
  if (!addrCheck.ok) throw new AppError(400, addrCheck.error);

  const desc =
    typeof prop.description === 'string' ? prop.description.trim().slice(0, 1000) : '';
  const conditions =
    typeof req.body.conditions === 'string'
      ? req.body.conditions.trim().slice(0, 2000)
      : '';

  const rentStart = new Date(req.body.rentStart);
  const rentEnd = new Date(req.body.rentEnd);
  if (Number.isNaN(rentStart.getTime()) || Number.isNaN(rentEnd.getTime())) {
    throw new AppError(400, 'rentStart and rentEnd must be valid dates');
  }
  if (rentEnd <= rentStart) {
    throw new AppError(400, 'rentEnd must be after rentStart');
  }

  const depositMicroAlgo = Number(req.body.depositMicroAlgo);
  if (!Number.isSafeInteger(depositMicroAlgo) || depositMicroAlgo <= 0) {
    throw new AppError(400, 'depositMicroAlgo must be a positive integer');
  }

  const inviteCode = crypto.randomBytes(16).toString('hex');
  const inviteCodeHash = hashInviteCode(inviteCode);

  const agreement = await Agreement.create({
    landlord: req.user._id,
    property: { address: addrCheck.value, description: desc },
    rentStart,
    rentEnd,
    depositMicroAlgo,
    conditions,
    inviteCodeHash,
    history: [{ action: 'created', actor: req.user._id, note: 'Agreement created' }],
  });

  const clean = agreement.toObject();
  delete clean.inviteCodeHash;

  return res.status(201).json({
    agreement: clean,
    inviteCode,
  });
});

const listAgreements = asyncHandler(async (req, res) => {
  let query;
  if (req.user.role === 'arbiter') {
    query = {
      $or: [
        { landlord: req.user._id },
        { tenant: req.user._id },
        { 'escrow.appId': { $exists: true, $ne: null } },
      ],
    };
  } else {
    query = { $or: [{ landlord: req.user._id }, { tenant: req.user._id }] };
  }

  const agreements = await Agreement.find(query)
    .populate('landlord', 'name email role walletAddress')
    .populate('tenant', 'name email role walletAddress')
    .sort({ createdAt: -1 })
    .lean();

  return res.json({ agreements });
});

const getAgreement = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id)
    .populate('landlord', 'name email role walletAddress')
    .populate('tenant', 'name email role walletAddress')
    .lean();

  if (!agreement || !isPartyOrArbiter(agreement, req.user)) {
    throw new AppError(404, 'Agreement not found');
  }

  return res.json({ agreement });
});

const updateAgreement = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id);
  if (!agreement || String(agreement.landlord) !== String(req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status !== 'pending') {
    throw new AppError(409, 'Only pending agreements can be edited');
  }

  if (req.body.property && typeof req.body.property === 'object') {
    if (req.body.property.address !== undefined) {
      const check = requireNonEmptyString(req.body.property.address, 'property.address', 300);
      if (!check.ok) throw new AppError(400, check.error);
      agreement.property.address = check.value;
    }
    if (typeof req.body.property.description === 'string') {
      agreement.property.description = req.body.property.description.trim().slice(0, 1000);
    }
  }
  if (typeof req.body.conditions === 'string') {
    agreement.conditions = req.body.conditions.trim().slice(0, 2000);
  }
  if (req.body.rentStart !== undefined) {
    const d = new Date(req.body.rentStart);
    if (Number.isNaN(d.getTime())) throw new AppError(400, 'Invalid rentStart');
    agreement.rentStart = d;
  }
  if (req.body.rentEnd !== undefined) {
    const d = new Date(req.body.rentEnd);
    if (Number.isNaN(d.getTime())) throw new AppError(400, 'Invalid rentEnd');
    agreement.rentEnd = d;
  }
  if (agreement.rentEnd <= agreement.rentStart) {
    throw new AppError(400, 'rentEnd must be after rentStart');
  }
  if (req.body.depositMicroAlgo !== undefined) {
    const dep = Number(req.body.depositMicroAlgo);
    if (!Number.isSafeInteger(dep) || dep <= 0) {
      throw new AppError(400, 'depositMicroAlgo must be a positive integer');
    }
    agreement.depositMicroAlgo = dep;
  }

  agreement.history.push({ action: 'updated', actor: req.user._id, note: 'Pending terms updated' });
  await agreement.save();

  return res.json({ agreement });
});

const regenerateInvite = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id);
  if (!agreement || String(agreement.landlord) !== String(req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status !== 'pending') {
    throw new AppError(409, 'Can only regenerate invite for pending agreements');
  }

  const inviteCode = crypto.randomBytes(16).toString('hex');
  agreement.inviteCodeHash = hashInviteCode(inviteCode);
  agreement.history.push({ action: 'invite_regenerated', actor: req.user._id });
  await agreement.save();

  return res.json({ inviteCode });
});

const acceptInvite = asyncHandler(async (req, res) => {
  const codeCheck = requireNonEmptyString(req.body.inviteCode, 'inviteCode', 128);
  if (!codeCheck.ok) throw new AppError(400, codeCheck.error);

  const inviteCodeHash = hashInviteCode(codeCheck.value);

  const agreement = await Agreement.findOneAndUpdate(
    {
      inviteCodeHash,
      status: 'pending',
      tenant: null,
      landlord: { $ne: req.user._id },
    },
    {
      $set: { tenant: req.user._id, status: 'active' },
      $unset: { inviteCodeHash: '' },
      $push: {
        history: {
          action: 'accepted',
          actor: req.user._id,
          note: 'Tenant accepted invite',
        },
      },
    },
    { new: true }
  );

  if (!agreement) {
    throw new AppError(404, 'Invalid or already used invite code');
  }

  return res.json({ agreement });
});

const cancelAgreement = asyncHandler(async (req, res) => {
  const agreement = await Agreement.findById(req.params.id);
  if (!agreement || String(agreement.landlord) !== String(req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status === 'cancelled' || agreement.status === 'closed') {
    throw new AppError(409, 'Agreement is already closed or cancelled');
  }
  if (agreement.escrow && agreement.escrow.appId) {
    throw new AppError(409, 'Cannot cancel agreement after escrow app is linked');
  }

  agreement.status = 'cancelled';
  agreement.inviteCodeHash = undefined;
  agreement.history.push({ action: 'cancelled', actor: req.user._id });
  await agreement.save();

  return res.json({ agreement });
});

const linkEscrow = asyncHandler(async (req, res) => {
  const appId = Number(req.body.appId);
  if (!Number.isSafeInteger(appId) || appId <= 0) {
    throw new AppError(400, 'appId must be a positive integer');
  }

  const agreement = await Agreement.findById(req.params.id);
  if (!agreement || String(agreement.landlord) !== String(req.user._id)) {
    throw new AppError(404, 'Agreement not found');
  }
  if (agreement.status !== 'active') {
    throw new AppError(409, 'Agreement must be active before linking escrow');
  }
  if (agreement.escrow && agreement.escrow.appId) {
    throw new AppError(409, 'Escrow app is already linked to this agreement');
  }

  const [landlord, tenant] = await Promise.all([
    User.findById(agreement.landlord).select('walletAddress').lean(),
    User.findById(agreement.tenant).select('walletAddress').lean(),
  ]);

  if (!landlord?.walletAddress || !tenant?.walletAddress) {
    throw new AppError(400, 'Both landlord and tenant must link wallets first');
  }

  agreement.escrow = {
    appId,
    landlordWallet: landlord.walletAddress,
    tenantWallet: tenant.walletAddress,
    linkedAt: new Date(),
  };
  agreement.history.push({
    action: 'escrow_linked',
    actor: req.user._id,
    note: `Linked Algorand app ${appId}`,
  });
  await agreement.save();

  return res.json({ agreement });
});

module.exports = {
  createAgreement,
  listAgreements,
  getAgreement,
  updateAgreement,
  regenerateInvite,
  acceptInvite,
  cancelAgreement,
  linkEscrow,
};
