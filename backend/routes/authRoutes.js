const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';
const TOKEN_MAX_AGE_DAYS = 7;
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const crypto = require('crypto');

function issueToken(userId) {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: `${TOKEN_MAX_AGE_DAYS}d` });
}
function setAuthCookie(res, token) {
  res.cookie('auth', token, { httpOnly: true, sameSite: 'lax', secure: !!process.env.PRODUCTION, maxAge: TOKEN_MAX_AGE_DAYS * 24 * 60 * 60 * 1000 });
}

// Registration with password
router.post('/register', async (req, res) => {
  try {
    const { email, name, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
    if (!emailRegex.test(String(email).toLowerCase())) return res.status(400).json({ error: 'Invalid email format' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
    const existing = await User.findOne({ email: String(email).toLowerCase() });
    if (existing) return res.status(409).json({ error: 'Email already registered' });
    const passwordHash = await bcrypt.hash(password, 10);
  const lower = String(email).toLowerCase();
  const isOwner = process.env.OWNER_EMAIL && lower === process.env.OWNER_EMAIL.toLowerCase();
  const user = await User.create({ email: lower, name, passwordHash, isOwner });
    const token = issueToken(user.id);
    setAuthCookie(res, token);
    // If login matches OWNER_EMAIL but user not yet flagged (e.g. pre-existing), promote
    if (process.env.OWNER_EMAIL && user.email === process.env.OWNER_EMAIL.toLowerCase() && !user.isOwner) {
      user.isOwner = true; await user.save();
    }
    res.json({ ok: true, user: user.toSafe() });
  } catch (e) { /* log for diagnostics */
    console.error('Register error full:', e); // include in test to debug
    res.status(500).json({ error: 'Registration failed' });
  }
});

// Login with password
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user || !user.passwordHash) return res.status(401).json({ error: 'Invalid credentials' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
    const token = issueToken(user.id);
    setAuthCookie(res, token);
    // Ensure owner flag stays in sync with env on /me as well
    if (process.env.OWNER_EMAIL && user.email === process.env.OWNER_EMAIL.toLowerCase() && !user.isOwner) {
      user.isOwner = true; await user.save();
    }
    res.json({ ok: true, user: user.toSafe() });
  } catch (e) {
    if (process.env.NODE_ENV !== 'test') console.error('Login error:', e.message);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('auth');
  res.json({ ok: true });
});

router.get('/me', async (req, res) => {
  try {
    const token = req.cookies?.auth;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); } catch { return res.status(401).json({ error: 'Invalid token' }); }
    const user = await User.findById(payload.sub);
    if (!user) return res.status(404).json({ error: 'User missing' });
    res.json({ ok: true, user: user.toSafe() });
  } catch (e) {
    if (process.env.NODE_ENV !== 'test') console.error('Me error:', e.message);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// Change password (requires current password)
router.post('/change-password', async (req, res) => {
  try {
    const token = req.cookies?.auth;
    if (!token) return res.status(401).json({ error: 'Not authenticated' });
    let payload;
    try { payload = jwt.verify(token, JWT_SECRET); } catch { return res.status(401).json({ error: 'Invalid token' }); }
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Both currentPassword and newPassword required' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'New password too short' });
    const user = await User.findById(payload.sub);
    if (!user || !user.passwordHash) return res.status(400).json({ error: 'Password not set' });
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Invalid current password' });
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ ok: true });
  } catch (e) {
    if (process.env.NODE_ENV !== 'test') console.error('Change password error:', e.message);
    res.status(500).json({ error: 'Failed to change password' });
  }
});

// Request password reset (generates token and logs it - replace with email integration)
router.post('/request-password-reset', async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email) return res.status(400).json({ error: 'Email required' });
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user) return res.status(200).json({ ok: true }); // do not leak
    const rawToken = crypto.randomBytes(24).toString('hex');
    const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
    user.resetTokenHash = hash;
    user.resetTokenExpires = new Date(Date.now() + 1000 * 60 * 30); // 30 min
    await user.save();
  // Always log token (including test) so automated tests can capture it.
  console.log('[Password reset token]', rawToken, 'for user', user.email);
  const payload = { ok: true };
  if (process.env.NODE_ENV === 'test') payload.testToken = rawToken; // expose for deterministic tests
  res.json(payload);
  } catch (e) {
    if (process.env.NODE_ENV !== 'test') console.error('Request reset error:', e.message);
    res.status(500).json({ error: 'Failed to create reset token' });
  }
});

// Confirm password reset
router.post('/reset-password', async (req, res) => {
  try {
    const { email, token, newPassword } = req.body || {};
    if (!email || !token || !newPassword) return res.status(400).json({ error: 'email, token, newPassword required' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password too short' });
    const user = await User.findOne({ email: String(email).toLowerCase() });
    if (!user || !user.resetTokenHash || !user.resetTokenExpires) return res.status(400).json({ error: 'Invalid token' });
    if (user.resetTokenExpires.getTime() < Date.now()) return res.status(400).json({ error: 'Token expired' });
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    if (hash !== user.resetTokenHash) return res.status(400).json({ error: 'Invalid token' });
    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.resetTokenHash = undefined;
    user.resetTokenExpires = undefined;
    await user.save();
    res.json({ ok: true });
  } catch (e) {
  console.error('Reset password error:', e); // always log for now for diagnostics
  res.status(500).json({ error: 'Failed to reset password', detail: e.message });
  }
});

module.exports = router;
