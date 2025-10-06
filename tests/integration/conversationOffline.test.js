const request = require('supertest');
const express = require('express');

// Use the real router but without hitting external AI (GEMINI_API_KEY empty from setup)
const interviewRoutes = require('../../backend/routes/interviewRoutes');
const bodyParser = require('express').json;

describe('Conversation offline fallback', () => {
  let app;
  beforeAll(() => {
    app = express();
    app.use(bodyParser());
    app.use('/api/interview', interviewRoutes);
  });

  test('POST /converse returns fallback text', async () => {
    const res = await request(app)
      .post('/api/interview/converse')
      .send({ userInput: 'Tell me about a challenge', conversationHistory: [], interviewState: { stage:'behavioral' }, userId: 'tester1' });
    expect(res.status).toBe(200);
    expect(typeof res.body.text).toBe('string');
    expect(res.body.text.length).toBeGreaterThan(10);
  });

  test('rate limit throttle returns 429 after bursts (logical throttle)', async () => {
    // Hit endpoint >8 times inside 15s for same user
    const promises = [];
    for (let i=0;i<10;i++) {
      promises.push(request(app).post('/api/interview/converse').send({ userInput: 'Ping '+i, conversationHistory: [], interviewState:{ stage:'behavioral'}, userId:'throttleUser' }));
    }
    const results = await Promise.all(promises);
    const codes = results.map(r=>r.status);
    expect(codes.filter(c=>c===429).length).toBeGreaterThan(0);
  });
});
