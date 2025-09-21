const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
  name: { type: String, trim: true },
  googleId: { type: String, index: true },
  passwordHash: { type: String }, // stored bcrypt hash
  avatarUrl: { type: String },
  resetTokenHash: { type: String },
  resetTokenExpires: { type: Date },
  isOwner: { type: Boolean, default: false },
}, { timestamps: true });

userSchema.methods.toSafe = function () {
  return { id: this.id, email: this.email, name: this.name, avatarUrl: this.avatarUrl, isOwner: this.isOwner };
};

module.exports = mongoose.model('User', userSchema);
