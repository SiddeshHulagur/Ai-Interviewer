process.env.JWT_SECRET = 'test-secret';
// Optionally set process.env.MONGO_URI_TEST in your test environment to isolate test data from development/production.
// Force offline AI fallback for deterministic tests
process.env.GEMINI_API_KEY = '';
