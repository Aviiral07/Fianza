const mongoose = require('mongoose');

const evidenceSchema = new mongoose.Schema({
  agreement: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Agreement',
    required: true,
    index: true,
  },
  uploader: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  kind: {
    type: String,
    enum: ['move_in', 'move_out'],
    required: true,
  },
  url: {
    type: String,
    required: true,
  },
  publicId: {
    type: String,
    required: true,
  },
  sha256: {
    type: String,
    required: true,
  },
  bytes: {
    type: Number,
    required: true,
  },
  mimeType: {
    type: String,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
});

evidenceSchema.index({ agreement: 1, sha256: 1 }, { unique: true });

module.exports = mongoose.model('Evidence', evidenceSchema);
