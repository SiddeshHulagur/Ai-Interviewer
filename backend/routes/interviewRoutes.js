const express = require('express');
const router = express.Router();

const { validate, ConverseSchema, FinalizeSchema, CodeEvalSchema, CodeReviewSchema, CodeEvaluateSchema } = require('../utils/validation');
const { handleConversation, finalizeInterview, codeEval, codeReview, codeEvaluate, handleConversationStream, endSession, listSessions, getSession, deleteSession, startSession, renameSession, activeSession } = require('../controllers/interviewController');

// Main interaction endpoint
router.post('/converse', validate(ConverseSchema), handleConversation);
router.post('/converse-stream', validate(ConverseSchema), handleConversationStream);
router.post('/finalize', validate(FinalizeSchema), finalizeInterview);
router.post('/code-eval', validate(CodeEvalSchema), codeEval);
router.post('/code-review', validate(CodeReviewSchema), codeReview);
router.post('/code-evaluate', validate(CodeEvaluateSchema), codeEvaluate);
router.post('/end-session', validate(FinalizeSchema), endSession);
router.get('/sessions', listSessions);
router.get('/sessions/:id', getSession);
router.delete('/sessions/:id', deleteSession);
router.post('/sessions', startSession);
router.patch('/sessions/:id', renameSession);
router.get('/active', activeSession);

module.exports = router;
