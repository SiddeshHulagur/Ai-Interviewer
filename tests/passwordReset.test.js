const request = require('supertest');
const app = require('../backend/server');
const User = require('../models/User');

jest.setTimeout(15000);

describe('Password reset flow', () => {
  const email = `reset-${Date.now()}@example.com`;
  const initialPassword = 'initial1';

  test('request token then reset password', async () => {
    // register
    let res = await request(app).post('/api/auth/register').send({ email, password: initialPassword, name: 'ResetUser' });
    expect(res.status).toBe(200);

    // logout to clear session
    const cookie = res.headers['set-cookie']?.[0]?.split(';')[0];
    await request(app).post('/api/auth/logout').set('Cookie', cookie);

  // request reset
  res = await request(app).post('/api/auth/request-password-reset').send({ email });
  expect(res.status).toBe(200);
  const capturedToken = res.body.testToken; // provided in test env

    // fetch user to read hashed token fields (poll in case of slight write delay)
    let user = null; let attempts = 0;
    while (attempts < 10) {
      // eslint-disable-next-line no-await-in-loop
      user = await User.findOne({ email });
      if (user && user.resetTokenHash && user.resetTokenExpires) break;
      // eslint-disable-next-line no-await-in-loop
      await new Promise(r => setTimeout(r, 50));
      attempts += 1;
    }
    expect(user && user.resetTokenHash).toBeTruthy();
    expect(user && user.resetTokenExpires).toBeTruthy();

  expect(capturedToken).toBeTruthy();

  // reset password
  const newPassword = 'newStrong1';
  res = await request(app).post('/api/auth/reset-password').send({ email, token: capturedToken, newPassword });
  if (res.status !== 200) {
    // eslint-disable-next-line no-console
    console.error('Reset-password failed status', res.status, 'body:', res.body);
  }
  expect(res.status).toBe(200);

  // login with new password
  res = await request(app).post('/api/auth/login').send({ email, password: newPassword });
  expect(res.status).toBe(200);
  });
});
