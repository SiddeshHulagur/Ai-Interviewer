const request = require('supertest');
const express = require('express');
const interviewRoutes = require('../../backend/routes/interviewRoutes');

function appFactory(){
  const app = express();
  app.use(express.json());
  app.use('/api/interview', interviewRoutes);
  return app;
}

describe('Code endpoints offline', () => {
  let app; const userId='codeUser1';
  beforeAll(()=>{ app = appFactory(); });

  test('code-eval executes JS snippet (local path)', async () => {
    const res = await request(app).post('/api/interview/code-eval').send({ language:'javascript', code:'console.log("hi")' });
    expect(res.status).toBe(200);
    expect(res.body.stdout).toMatch(/hi/);
  });

  test('code-review returns offline guidance when no API key', async () => {
    const res = await request(app).post('/api/interview/code-review').send({ language:'javascript', code:'function x(){return 1}\nconsole.log(x())', context:'test' });
    expect(res.status).toBe(200);
    expect(res.body.review).toMatch(/Offline review:/);
  });

  test('code-evaluate returns offline evaluation string or JSON fallback', async () => {
    // Need a session first or evaluation will fail (looks it requires active session). Create by conversing.
    await request(app).post('/api/interview/converse').send({ userInput:'start tech', conversationHistory:[], interviewState:{ stage:'technical-evaluation'}, userId });
    const res = await request(app).post('/api/interview/code-evaluate').send({ userId, language:'javascript', code:'function sum(a,b){return a+b}' });
    expect(res.status).toBe(200);
    expect(res.body.evaluation).toBeDefined();
  });
});
