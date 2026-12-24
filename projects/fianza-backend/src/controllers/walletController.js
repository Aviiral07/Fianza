const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const WalletChallenge = require('../models/WalletChallenge');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const {
  isValidAlgorandAddress,
  verifyAlgorandSignature,
  verifySignedWalletTxn,
} = require('../utils/algorand');

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

async function assertNoActiveEscrow(userId) {
  const Agreement = mongoose.models.Agreement;
  if (!Agreement) return;
  const activeEscrow = await Agreement.findOne({
    $or: [{ landlord: userId }, { tenant: userId }],
    status: 'active',
    'escrow.appId': { $exists: true, $ne: null },
  }).lean();
  if (activeEscrow) {
    throw new AppError(
      409,
      'Cannot change or unlink wallet while an active agreement has an escrow'
    );
  }
}

const createChallenge = asyncHandler(async (req, res) => {
  const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
  if (!isValidAlgorandAddress(address)) {
    throw new AppError(400, 'Invalid Algorand address');
  }

  const nonce = crypto.randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
  const message = `Fianza wallet link|user:${req.user._id}|address:${address}|nonce:${nonce}|exp:${expiresAt.toISOString()}`;

  await WalletChallenge.create({
    user: req.user._id,
    address,
    nonce,
    message,
    expiresAt,
  });

  return res.status(201).json({
    address,
    nonce,
    message,
    expiresAt: expiresAt.toISOString(),
  });
});

const linkWallet = asyncHandler(async (req, res) => {
  const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
  const signature = typeof req.body.signature === 'string' ? req.body.signature.trim() : '';
  const signedTxn = typeof req.body.signedTxn === 'string' ? req.body.signedTxn.trim() : '';

  if (!isValidAlgorandAddress(address)) {
    throw new AppError(400, 'Invalid Algorand address');
  }
  if (!signature && !signedTxn) {
    throw new AppError(400, 'Signature or signedTxn is required');
  }

  await assertNoActiveEscrow(req.user._id);

  const challenge = await WalletChallenge.findOneAndDelete(
    {
      user: req.user._id,
      address,
      expiresAt: { $gt: new Date() },
    },
    { sort: { createdAt: -1 } }
  );

  if (!challenge) {
    throw new AppError(400, 'Wallet challenge missing or expired');
  }

  const verified = signedTxn
    ? verifySignedWalletTxn(address, challenge.message, signedTxn)
    : verifyAlgorandSignature(address, challenge.message, signature);
  if (!verified) {
    throw new AppError(401, 'Invalid wallet signature');
  }

  const updated = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { walletAddress: address } },
    { new: true, runValidators: true }
  ).select('-password');

  return res.json({
    message: 'Wallet linked successfully',
    walletAddress: updated.walletAddress,
  });
});

const unlinkWallet = asyncHandler(async (req, res) => {
  await assertNoActiveEscrow(req.user._id);

  await User.findByIdAndUpdate(req.user._id, {
    $unset: { walletAddress: '' },
  });

  return res.json({ message: 'Wallet unlinked successfully', walletAddress: null });
});

module.exports = {
  createChallenge,
  linkWallet,
  unlinkWallet,
};
