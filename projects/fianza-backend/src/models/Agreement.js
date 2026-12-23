const mongoose = require('mongoose');

const historyEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const agreementSchema = new mongoose.Schema(
  {
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    property: {
      address: { type: String, required: true, trim: true, maxlength: 300 },
      description: { type: String, default: '', trim: true, maxlength: 1000 },
    },
    rentStart: { type: Date, required: true },
    rentEnd: { type: Date, required: true },
    depositMicroAlgo: { type: Number, required: true, min: 1 },
    conditions: { type: String, default: '', trim: true, maxlength: 2000 },
    status: {
      type: String,
      enum: ['pending', 'active', 'cancelled', 'closed'],
      default: 'pending',
      required: true,
    },
    inviteCodeHash: {
      type: String,
      select: false,
    },
    escrow: {
      appId: { type: Number, unique: true, sparse: true },
      landlordWallet: { type: String },
      tenantWallet: { type: String },
      linkedAt: { type: Date },
    },
    history: {
      type: [historyEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Agreement', agreementSchema);
