const mongoose = require('mongoose');

const documentSchema = new mongoose.Schema({
  name: { type: String, required: true },
  type: { type: String, required: true }, // 'Receipt', 'Invoice', 'Contract', 'Report'
  category: { type: String, required: true }, // 'Finance', 'Legal', 'Expense', 'Compliance'
  status: { type: String, default: 'Processing' }, // 'Processing', 'Verified', 'Flagged'
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  filePath: { type: String },
  fileSize: { type: Number },
  uploadDate: { type: Date, default: Date.now },
  hasAnomaly: { type: Boolean, default: false },
  riskLevel: { type: String, default: 'Low' }, // 'Low', 'Medium', 'High'
  extractedData: { type: Object },
  notes: { type: String }
}, { timestamps: true });

module.exports = mongoose.model('Document', documentSchema);
