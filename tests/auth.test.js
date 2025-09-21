const request = require('supertest');
const app = require('../backend/server');
const User = require('../backend/models/User');

// Uses cloud Mongo (MONGO_URI or MONGO_URI_TEST). Ensure a test database URI is configured.

describe('Auth basic flow', () => {
  const email = `test-${Date.now()}@example.com`;
  jest.setTimeout(15000);
  afterAll(async () => {
    try { await User.deleteMany({}); } catch (e) { console.warn('Cleanup failed (ignored):', e.message); }
  });

  test('register then login with password', async () => {
    const password = 'secretpw';
    const reg = await request(app).post('/api/auth/register').send({ email, name: 'Tester', password });
    expect(reg.status).toBe(200);
    const regCookie = reg.headers['set-cookie']?.find(c=>c.startsWith('auth='));
    expect(regCookie).toBeTruthy();

    // logout
    await request(app).post('/api/auth/logout').set('Cookie', regCookie.split(';')[0]);

    const login = await request(app).post('/api/auth/login').send({ email, password });
    expect(login.status).toBe(200);
    expect(login.body).toHaveProperty('user.email', email);
    const cookie = login.headers['set-cookie']?.find(c=>c.startsWith('auth='));
    expect(cookie).toBeTruthy();

    const me = await request(app).get('/api/auth/me').set('Cookie', cookie.split(';')[0]);
    expect(me.status).toBe(200);
    expect(me.body).toHaveProperty('user.email', email);
  });
});
