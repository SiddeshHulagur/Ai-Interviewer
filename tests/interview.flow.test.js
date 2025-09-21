const request = require('supertest');
const app = require('../backend/server');
const InterviewSession = require('../models/InterviewSession');

jest.setTimeout(20000);

describe('Interview flow (offline AI fallback)', () => {
  const userId = 'test-user-flow';

  test('conversation -> finalize', async () => {
    // converse behavioral
    let res = await request(app).post('/api/interview/converse').send({ userInput: 'Hello there', conversationHistory: [], interviewState: { stage: 'behavioral' }, userId });
    expect(res.status).toBe(200);

    // technical question
    res = await request(app).post('/api/interview/converse').send({ userInput: 'Ask me a coding question', conversationHistory: [], interviewState: { stage: 'technical-question' }, userId });
    expect(res.status).toBe(200);

    // finalize (will use offline summary if no key)
    res = await request(app).post('/api/interview/finalize').send({ userId });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('finalReport');
  });

  afterAll(async () => {
    try { await InterviewSession.deleteMany({ userId }); } catch (e) { console.warn('Cleanup failed (ignored):', e.message); }
  });
});
