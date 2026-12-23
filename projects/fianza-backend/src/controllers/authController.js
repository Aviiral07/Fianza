const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getConfig } = require('../config/env');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const {
  requireNonEmptyString,
  validateEmail,
  validatePassword,
  validateSelfRegisterRole,
} = require('../utils/validators');

const DUMMY_BCRYPT_HASH =
  '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

function getCookieOptions(config) {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/',
  };
}

function generateToken(user, config) {
  return jwt.sign(
    { id: String(user._id), tokenVersion: user.tokenVersion },
    config.jwtSecret,
    { expiresIn: `${config.sessionDays}d` }
  );
}

function setAuthCookie(res, token, config) {
  res.cookie('token', token, {
    ...getCookieOptions(config),
    maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
  });
}

function sanitizeUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    walletAddress: user.walletAddress || null,
  };
}

const registerUser = asyncHandler(async (req, res) => {
  const nameCheck = requireNonEmptyString(req.body.name, 'name', 100);
  if (!nameCheck.ok) throw new AppError(400, nameCheck.error);

  const emailCheck = validateEmail(req.body.email);
  if (!emailCheck.ok) throw new AppError(400, emailCheck.error);

  const passCheck = validatePassword(req.body.password);
  if (!passCheck.ok) throw new AppError(400, passCheck.error);

  const roleCheck = validateSelfRegisterRole(req.body.role);
  if (!roleCheck.ok) throw new AppError(400, roleCheck.error);

  const existing = await User.findOne({ email: emailCheck.value });
  if (existing) {
    throw new AppError(409, 'An account with this email already exists');
  }

  const user = await User.create({
    name: nameCheck.value,
    email: emailCheck.value,
    password: passCheck.value,
    role: roleCheck.value,
  });

  const config = getConfig();
  const token = generateToken(user, config);
  setAuthCookie(res, token, config);

  const payload = {
    message: 'User registered successfully',
    user: sanitizeUser(user),
  };
  if (config.returnTokenInBody) payload.token = token;

  return res.status(201).json(payload);
});

const loginUser = asyncHandler(async (req, res) => {
  const emailCheck = validateEmail(req.body.email);
  if (!emailCheck.ok) throw new AppError(400, 'Invalid email or password');

  if (typeof req.body.password !== 'string' || !req.body.password) {
    throw new AppError(400, 'Invalid email or password');
  }

  const user = await User.findOne({ email: emailCheck.value });
  const hashToCheck = user ? user.password : DUMMY_BCRYPT_HASH;
  const isMatch = await bcrypt.compare(req.body.password, hashToCheck);

  if (!user || !isMatch) {
    throw new AppError(401, 'Invalid email or password');
  }

  const config = getConfig();
  const token = generateToken(user, config);
  setAuthCookie(res, token, config);

  const payload = {
    message: 'Login successful',
    user: sanitizeUser(user),
  };
  if (config.returnTokenInBody) payload.token = token;

  return res.json(payload);
});

const logoutUser = (req, res) => {
  const config = getConfig();
  res.clearCookie('token', getCookieOptions(config));
  return res.json({ message: 'Logged out successfully' });
};

const getCurrentUser = asyncHandler(async (req, res) => {
  return res.json({ user: sanitizeUser(req.user) });
});

const updateMe = asyncHandler(async (req, res) => {
  const nameCheck = requireNonEmptyString(req.body.name, 'name', 100);
  if (!nameCheck.ok) throw new AppError(400, nameCheck.error);

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { name: nameCheck.value } },
    { new: true, runValidators: true }
  ).select('-password');

  if (!user) throw new AppError(404, 'User not found');
  return res.json({ user: sanitizeUser(user) });
});

const changePassword = asyncHandler(async (req, res) => {
  if (typeof req.body.currentPassword !== 'string' || !req.body.currentPassword) {
    throw new AppError(400, 'currentPassword is required');
  }
  const newPassCheck = validatePassword(req.body.newPassword);
  if (!newPassCheck.ok) throw new AppError(400, newPassCheck.error);

  const user = await User.findById(req.user._id);
  if (!user) throw new AppError(404, 'User not found');

  const isMatch = await user.matchPassword(req.body.currentPassword);
  if (!isMatch) {
    throw new AppError(401, 'Current password is incorrect');
  }

  user.password = newPassCheck.value;
  user.tokenVersion += 1;
  await user.save();

  const config = getConfig();
  const token = generateToken(user, config);
  setAuthCookie(res, token, config);

  const payload = { message: 'Password updated successfully', user: sanitizeUser(user) };
  if (config.returnTokenInBody) payload.token = token;
  return res.json(payload);
});

module.exports = {
  registerUser,
  loginUser,
  logoutUser,
  getCurrentUser,
  updateMe,
  changePassword,
};
