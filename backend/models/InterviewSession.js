const mongoose = require('mongoose');

const conversationEntrySchema = new mongoose.Schema(
  {
    speaker: { type: String, enum: ['user', 'ai'], required: true },
    text: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const interviewSessionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
  title: { type: String },
    startTime: { type: Date, default: Date.now },
    interviewState: { type: Object, default: { stage: 'behavioral' } },
    conversationLog: { type: [conversationEntrySchema], default: [] },
    finalReport: { type: String },
  },
  { timestamps: true }
);

module.exports = mongoose.model('InterviewSession', interviewSessionSchema);
