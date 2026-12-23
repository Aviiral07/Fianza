const mongoose = require('mongoose');

const findingSchema = new mongoose.Schema(
  {
    area: { type: String, required: true },
    description: { type: String, required: true },
    severity: { type: String, enum: ['low', 'medium', 'high'], required: true },
    confidence: { type: Number, min: 0, max: 1, required: true },
  },
  { _id: false }
);

const damageReportSchema = new mongoose.Schema({
  agreement: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Agreement',
    required: true,
    index: true,
  },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  inputEvidenceDigest: {
    type: String,
    required: true,
  },
  findings: {
    type: [findingSchema],
    default: [],
  },
  estimatedRepairCostRange: {
    min: { type: Number, required: true, min: 0 },
    max: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR', enum: ['INR'] },
    isEstimate: { type: Boolean, default: true },
  },
  modelName: {
    type: String,
    required: true,
  },
  disclaimer: {
    type: String,
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
});

module.exports = mongoose.model('DamageReport', damageReportSchema);
