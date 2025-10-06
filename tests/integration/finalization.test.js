const request = require('supertest');
const express = require('express');
const interviewRoutes = require('../../backend/routes/interviewRoutes');

function build(){
  const app = express();
  app.use(express.json());
  app.use('/api/interview', interviewRoutes);
  return app;
}

describe('Finalization offline', () => {
  let app; const userId='finalUser1';
  beforeAll(()=>{ app = build(); });

  test('finalize returns offline report when no model key', async () => {
    // Create some conversation to seed session
    await request(app).post('/api/interview/converse').send({ userInput:'Tell me about yourself', conversationHistory:[], interviewState:{ stage:'behavioral'}, userId });
    const res = await request(app).post('/api/interview/finalize').send({ userId });
    expect(res.status).toBe(200);
    expect(res.body.finalReport).toMatch(/Summary \(offline\):/);
  });

  test('end-session marks session closed', async () => {
    // Start a fresh active session explicitly
    const newUser = userId + 'x';
    await request(app).post('/api/interview/converse').send({ userInput:'kickoff', conversationHistory:[], interviewState:{ stage:'behavioral'}, userId: newUser });
    const endRes = await request(app).post('/api/interview/end-session').send({ userId: newUser });
    expect([200,404]).toContain(endRes.status); // allow 404 if race closed
    const res2 = await request(app).post('/api/interview/finalize').send({ userId: newUser });
    expect(res2.status).toBe(404);
  });
});
