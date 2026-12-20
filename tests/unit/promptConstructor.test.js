const { constructDynamicPrompt } = require('../../backend/utils/promptConstructor');

describe('constructDynamicPrompt', () => {
  test('includes stage modules', () => {
    const p = constructDynamicPrompt({ stage: 'behavioral' }, [], 'Hello');
    expect(p).toMatch(/Behavioral Module/);
    const t = constructDynamicPrompt({ stage: 'technical-question' }, [], 'Hi');
    expect(t).toMatch(/Technical Module/);
  });
  test('injects dynamic phase lines', () => {
    const p = constructDynamicPrompt({ stage:'behavioral' }, [{ speaker:'user', text:'one' }], 'next');
    expect(p).toMatch(/Interview phase:/);
  });
  test('contains candidate latest input', () => {
    const p = constructDynamicPrompt({ stage:'behavioral'}, [], 'X value');
    expect(p).toMatch(/Candidate latest input: X value/);
  });
  test('uses concise live-interview behavior', () => {
    const p = constructDynamicPrompt({ stage:'behavioral'}, [], 'I led a migration.');
    expect(p).toMatch(/Ask one focused question at a time/);
    expect(p).toMatch(/2-4 short sentences per turn/);
    expect(p).not.toMatch(/4-6 sentence reply/);
  });
  test('forbids analysis and structured labels in interviewer output', () => {
    const p = constructDynamicPrompt({ stage:'behavioral'}, [], 'I led a migration.');
    expect(p).toMatch(/Return only the words the interviewer would speak aloud/);
    expect(p).toMatch(/Do not return headings, bullets, markdown/);
  });
});
