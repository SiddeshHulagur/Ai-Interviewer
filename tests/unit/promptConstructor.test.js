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
});
