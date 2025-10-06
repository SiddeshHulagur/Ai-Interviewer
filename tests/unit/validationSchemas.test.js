const { ConverseSchema, CodeEvalSchema, CodeReviewSchema } = require('../../backend/utils/validation');

describe('Validation Schemas', () => {
  test('ConverseSchema rejects invalid stage', () => {
    expect(() => ConverseSchema.parse({ userInput:'hi', conversationHistory:[], interviewState:{ stage:'weird' } })).toThrow();
  });
  test('ConverseSchema allows behavioral', () => {
    const parsed = ConverseSchema.parse({ userInput:'hello', conversationHistory:[], interviewState:{ stage:'behavioral' } });
    expect(parsed.interviewState.stage).toBe('behavioral');
  });
  test('CodeEvalSchema requires code', () => {
    expect(() => CodeEvalSchema.parse({ language:'javascript' })).toThrow();
  });
  test('CodeReviewSchema enforces min length', () => {
    expect(() => CodeReviewSchema.parse({ language:'javascript', code:'short' })).toThrow();
  });
});
