const request = require('supertest');
const app = require('../backend/server');

describe('GET /api/health', () => {
  it('returns ok status and env flags', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('status', 'ok');
    expect(res.body).toHaveProperty('service', 'AI Interviewer API');
    expect(res.body).toHaveProperty('env');
  });
});
