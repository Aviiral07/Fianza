const cloudinary = require('cloudinary').v2;
const AppError = require('../utils/AppError');
const { getConfig } = require('./env');

let configured = false;

function getCloudinary() {
  const { cloudinary: cfg } = getConfig();
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    throw new AppError(503, 'Image upload service is not configured');
  }
  if (!configured) {
    cloudinary.config({
      cloud_name: cfg.cloudName,
      api_key: cfg.apiKey,
      api_secret: cfg.apiSecret,
    });
    configured = true;
  }
  return cloudinary;
}

module.exports = { getCloudinary };
