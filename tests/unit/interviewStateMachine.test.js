const { updateInterviewState } = require('../../backend/utils/interviewStateMachine');

function makeHistory(userCount, aiCount=0) {
  const hist = [];
  for (let i=0;i<userCount;i++) hist.push({ speaker:'user', text:`user msg ${i}` });
  for (let j=0;j<aiCount;j++) hist.push({ speaker:'ai', text:`ai msg ${j}` });
  return hist;
}

describe('updateInterviewState()', () => {
  test('starts in warmup', () => {
    const s = updateInterviewState({}, makeHistory(0));
    expect(s.phase).toBe('warmup');
  });
  test('progresses to core after >=2 user msgs', () => {
    const s = updateInterviewState({}, makeHistory(2));
    expect(s.phase).toBe('core');
  });
  test('progresses to deep-dive after >=6 user msgs', () => {
    const s = updateInterviewState({}, makeHistory(6));
    expect(s.phase).toBe('deep-dive');
  });
  test('wrap-up after >=10 user msgs', () => {
    const s = updateInterviewState({}, makeHistory(10));
    expect(s.phase).toBe('wrap-up');
  });
  test('user wrap keyword forces wrap-up', () => {
    const hist = makeHistory(1);
    hist.push({ speaker:'user', text:'Can we wrap up now?' });
    const s = updateInterviewState({}, hist);
    expect(s.phase).toBe('wrap-up');
  });
});
