const crypto = require('crypto');
const express = require('express');
const rateLimit = require('express-rate-limit');
const { getCloudinary } = require('../config/cloudinary');
const { protect } = require('../middleware/authMiddleware');
const imageUpload = require('../middleware/imageUpload');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { sniffImageMagicBytes } = require('../utils/imageSniffer');

const router = express.Router();

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Upload rate limit exceeded, please try again later' },
});

router.post(
  '/images',
  protect,
  uploadLimiter,
  imageUpload.single('image'),
  asyncHandler(async (req, res) => {
    if (!req.file || !req.file.buffer) {
      throw new AppError(400, 'Please select a valid image file.');
    }

    const mimeType = sniffImageMagicBytes(req.file.buffer);
    if (!mimeType) {
      throw new AppError(400, 'Unsupported image format (JPEG, PNG, GIF, or WebP only).');
    }

    const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
    const cloudinary = getCloudinary();

    const image = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'fianza/property-evidence', resource_type: 'image' },
        (error, result) => {
          if (error) return reject(error);
          if (!result?.secure_url) {
            return reject(new Error('Cloudinary returned no secure image URL.'));
          }
          return resolve({ secure_url: result.secure_url, sha256 });
        }
      );
      stream.end(req.file.buffer);
    });

    return res.status(201).json(image);
  })
);

module.exports = router;
