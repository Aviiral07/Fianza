const multer = require('multer');
const AppError = require('../utils/AppError');

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({ message: err.message });
  }

  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File too large'
        : 'Invalid file upload';
    return res.status(400).json({ message: msg });
  }

  if (err && err.name === 'ValidationError') {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({
      message: first ? first.message : 'Validation failed',
    });
  }

  if (err && err.name === 'CastError') {
    return res.status(400).json({ message: 'Invalid resource identifier' });
  }

  if (err && err.code === 11000) {
    return res.status(409).json({ message: 'Resource already exists' });
  }

  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request payload too large' });
  }

  if (err && err.name === 'SyntaxError' && err.status === 400) {
    return res.status(400).json({ message: 'Malformed JSON body' });
  }

  console.error('Unhandled error:', err && err.message ? err.message : err);
  return res.status(500).json({ message: 'Internal server error' });
}

module.exports = errorHandler;
