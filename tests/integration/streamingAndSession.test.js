const request = require('supertest');
const express = require('express');
const interviewRoutes = require('../../backend/routes/interviewRoutes');

function buildApp(){
  const app = express();
  app.use(express.json());
  app.use('/api/interview', interviewRoutes);
  return app;
}

describe('Streaming + Session persistence', () => {
  let app;
  const userId = 'streamUser1';
  beforeAll(()=>{ app = buildApp(); });

  test('streaming endpoint returns text and persists conversation', async () => {
    const res = await request(app)
      .post('/api/interview/converse-stream')
      .send({ userInput: 'Hello, please start interview', conversationHistory: [], interviewState:{ stage:'behavioral'}, userId });
    expect(res.status).toBe(200);
    expect(typeof res.text).toBe('string');
    expect(res.text.length).toBeGreaterThan(15);
    // fetch sessions list then session detail
    const list = await request(app).get('/api/interview/sessions').query({ userId });
    expect(list.status).toBe(200);
    const sessionId = list.body.sessions[0]._id;
    const detail = await request(app).get(`/api/interview/sessions/${sessionId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.session.conversationLog.length).toBe(2); // user + ai
  });

  test('active session endpoint returns derived interviewState', async () => {
    const active = await request(app).get('/api/interview/active').query({ userId });
    expect(active.status).toBe(200);
    expect(active.body.interviewState).toBeDefined();
  });

  test('per-user throttle triggers on rapid streaming requests', async () => {
    const bursts = [];
    for (let i=0;i<10;i++) {
      bursts.push(request(app).post('/api/interview/converse-stream').send({ userInput: 'Ping '+i, conversationHistory: [], interviewState:{ stage:'behavioral'}, userId:'throttleStream' }));
    }
    const results = await Promise.all(bursts);
    const any429 = results.some(r=>r.status===429);
    expect(any429).toBe(true);
  });
});
