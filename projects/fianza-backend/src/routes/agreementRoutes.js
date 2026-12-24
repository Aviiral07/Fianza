const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { protect } = require('../middleware/authMiddleware');
const { requireRole } = require('../middleware/roleGuard');
const imageUpload = require('../middleware/imageUpload');
const {
  createAgreement,
  listAgreements,
  getAgreement,
  updateAgreement,
  regenerateInvite,
  acceptInvite,
  cancelAgreement,
  linkEscrow,
} = require('../controllers/agreementController');
const {
  uploadEvidence,
  listEvidence,
  getEvidenceDigest,
  verifyEvidence,
  createDamageReport,
  getDamageReports,
} = require('../controllers/evidenceController');

const router = express.Router();

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Upload rate limit exceeded, please try again later' },
});

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => (req.user && req.user._id ? String(req.user._id) : ipKeyGenerator(req.ip)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'AI damage report rate limit exceeded (5/hour)' },
});

router.use(protect);

router.post('/', requireRole('landlord'), createAgreement);
router.get('/', listAgreements);
router.post('/accept', requireRole('tenant'), acceptInvite);
router.get('/:id', getAgreement);
router.patch('/:id', requireRole('landlord'), updateAgreement);
router.post('/:id/invite', requireRole('landlord'), regenerateInvite);
router.post('/:id/cancel', requireRole('landlord'), cancelAgreement);
router.post('/:id/escrow', requireRole('landlord'), linkEscrow);

router.post('/:id/evidence', uploadLimiter, imageUpload.single('image'), uploadEvidence);
router.get('/:id/evidence', listEvidence);
router.get('/:id/evidence/digest', getEvidenceDigest);
router.get('/:id/evidence/verify', verifyEvidence);

router.post('/:id/damage-report', aiLimiter, createDamageReport);
router.get('/:id/damage-report', getDamageReports);

module.exports = router;
