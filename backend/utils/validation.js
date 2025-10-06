const { z } = require('zod');

const ConverseSchema = z
  .object({
    userInput: z.string().min(1),
    conversationHistory: z
      .array(
        z.object({
          speaker: z.enum(['user', 'ai']),
          text: z.string(),
          timestamp: z.number().optional(),
        }),
      )
      .max(200)
      .default([]),
    interviewState: z
      .object({
        stage: z.enum(['behavioral', 'technical-question', 'technical-evaluation']).default('behavioral'),
        role: z.string().max(80).optional(),
        experience: z.enum(['junior', 'mid-level', 'senior']).optional(),
        difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
        phase: z.enum(['warmup','core','deep-dive','wrap-up']).optional(),
        objective: z.string().max(300).optional(),
        candidateSummary: z.string().max(500).optional(),
      })
      .strict()
      .default({ stage: 'behavioral' }),
    userId: z.string().regex(/^[A-Za-z0-9_-]{2,64}$/).optional(),
  })
  .strict();

const FinalizeSchema = z.object({ userId: z.string().regex(/^[A-Za-z0-9_-]{2,64}$/) }).strict();

const CodeEvalSchema = z
  .object({
    language: z.enum(['javascript', 'python', 'java']).default('javascript'),
    code: z.string().min(1).max(8000),
    stdin: z.string().max(2000).optional(),
    version: z.string().max(20).optional(),
  })
  .strict();

const CodeReviewSchema = z
  .object({
    language: z.enum(['javascript', 'python', 'java']).default('javascript'),
    code: z.string().min(10).max(8000),
    context: z.string().max(500).optional(),
  })
  .strict();

// Evaluate code against the most recent technical-evaluation AI prompt in the active session
const CodeEvaluateSchema = z
  .object({
    userId: z.string().regex(/^[A-Za-z0-9_-]{2,64}$/),
    language: z.enum(['javascript', 'python', 'java']).default('javascript'),
    code: z.string().min(10).max(8000),
  })
  .strict();

const validate = (schema) => (req, res, next) => {
  try {
    req.validated = schema.parse(req.body ?? {});
    next();
  } catch (e) {
    return res.status(400).json({ error: 'Invalid request', details: e.errors || String(e) });
  }
};

module.exports = { validate, ConverseSchema, FinalizeSchema, CodeEvalSchema, CodeReviewSchema, CodeEvaluateSchema };
