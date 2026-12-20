const { constructDynamicPrompt } = require('../utils/promptConstructor');
const { updateInterviewState } = require('../utils/interviewStateMachine');
const InterviewSession = require('../models/InterviewSession');

// Initialize Gemini client (use require to avoid experimental dynamic import flag issues in Jest)
let genAI = null;
let geminiTransport = null;
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_GEMINI_API_VERSION = 'v1beta';

function sanitizeGeminiBaseUrl(rawBase) {
  if (!rawBase) {
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, derivedVersion: null };
  }
  let candidate = rawBase.trim();
  if (!candidate) {
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, derivedVersion: null };
  }
  const ensureScheme = (value) => {
    if (/^https?:\/\//i.test(value)) return value;
    return `https://${value}`;
  };
  let parsed;
  try {
    parsed = new URL(ensureScheme(candidate));
  } catch (err) {
    console.warn('[Gemini] Unable to parse GEMINI_BASE_URL. Falling back to default endpoint.', err?.message || err);
    return { baseUrl: DEFAULT_GEMINI_BASE_URL, derivedVersion: null };
  }
  let pathname = parsed.pathname || '';
  pathname = pathname.replace(/:generatecontent.*$/i, '');
  const modelsIndex = pathname.toLowerCase().indexOf('/models');
  if (modelsIndex !== -1) {
    pathname = pathname.slice(0, modelsIndex);
  }
  pathname = pathname.replace(/\/+$/, '');
  let derivedVersion = null;
  const versionMatch = pathname.match(/\/(v[0-9]+(?:beta)?)(?:$|\/.*)/i);
  if (versionMatch) {
    derivedVersion = versionMatch[1];
    const idx = pathname.toLowerCase().lastIndexOf(`/${derivedVersion.toLowerCase()}`);
    pathname = idx >= 0 ? pathname.slice(0, idx) : pathname;
  }
  pathname = pathname.replace(/\/+$/, '');
  const sanitized = `${parsed.origin}${pathname}`;
  return { baseUrl: sanitized || DEFAULT_GEMINI_BASE_URL, derivedVersion };
}

function getGeminiTransport() {
  if (geminiTransport) return geminiTransport;
  const transport = {
    requestOptions: undefined,
    baseUrl: DEFAULT_GEMINI_BASE_URL,
    apiVersion: DEFAULT_GEMINI_API_VERSION,
  };
  const options = {};
  const { baseUrl, derivedVersion } = sanitizeGeminiBaseUrl(process.env.GEMINI_BASE_URL);
  if (baseUrl && baseUrl !== DEFAULT_GEMINI_BASE_URL) {
    transport.baseUrl = baseUrl;
    options.baseUrl = baseUrl;
  }
  let apiVersion = (process.env.GEMINI_API_VERSION || '').trim();
  if (!apiVersion && derivedVersion) {
    apiVersion = derivedVersion;
  }
  if (apiVersion) {
  const sanitizedVersion = apiVersion.replace(/^\/+/, '').replace(/\/+$/, '');
    transport.apiVersion = sanitizedVersion;
    options.apiVersion = sanitizedVersion;
  }
  const timeoutRaw = (process.env.GEMINI_TIMEOUT_MS || '').trim();
  if (timeoutRaw) {
    const timeout = Number.parseInt(timeoutRaw, 10);
    if (!Number.isNaN(timeout) && timeout >= 0) {
      options.timeout = timeout;
    }
  }
  transport.requestOptions = Object.keys(options).length ? options : undefined;
  if (transport.requestOptions) {
    console.info('[Gemini] Custom request options enabled:', JSON.stringify(transport.requestOptions));
  }
  geminiTransport = transport;
  return geminiTransport;
}

function getGeminiRequestOptions() {
  return getGeminiTransport().requestOptions;
}

function getGeminiBaseUrl() {
  return getGeminiTransport().baseUrl;
}

function getGeminiApiVersion() {
  return getGeminiTransport().apiVersion || DEFAULT_GEMINI_API_VERSION;
}

function getGenAI() {
  if (genAI) return genAI;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    // In test or offline mode we skip initializing client.
    if (process.env.NODE_ENV === 'test') return null;
    throw new Error('GEMINI_API_KEY not set in environment');
  }
  // eslint-disable-next-line global-require
  const { GoogleGenerativeAI } = require('@google/generative-ai');
  genAI = new GoogleGenerativeAI(apiKey);
  return genAI;
}

const FALLBACK_PROMPTS = {
  behavioral:
    'Thanks for sharing. Walk me through the situation, your specific actions, the measurable outcome, and one lesson you took away. What part of that story still feels unresolved today?',
  'technical-question':
    'To make sure I understand, restate the problem, outline your algorithm, call out one tricky edge case, and explain the expected complexity. What trade-off would you revisit if you had more time?',
  'technical-evaluation':
    'Summarize the core idea behind your solution, highlight the riskiest edge case, evaluate the time and space costs, and suggest one improvement. Which assumption worries you the most?',
};
const OFFLINE_REVIEW_TEXT = 'Offline review: Consider adding edge case tests, improve variable naming clarity, and handle potential error paths. Provide time/space complexity and justify key trade-offs.';
const OFFLINE_FINAL_REPORT_TEXT = 'Summary (offline): The candidate showed potential. Recommend focusing on clear STAR framing and deeper edge-case analysis. Recommendation: Leaning Hire.';
const OFFLINE_CODE_EVAL_TEXT = 'Offline evaluation: Provide time/space complexity, list at least 2 edge cases, add error handling, and ensure consistent naming. Include tests for empty / large inputs.';

function pickFallbackResponse(state, userInput = '') {
  const base = FALLBACK_PROMPTS[state?.stage] || 'Understood. Tell me more about your decision-making process.';
  const detail = String(userInput || '').trim();
  if (!detail) return base;
  const snippet = detail.length > 90 ? `${detail.slice(0, 87).trim()}…` : detail;
  return `Regarding “${snippet}”, ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
}

const parsedMinWords = Number.parseInt(process.env.MIN_INTERVIEW_RESPONSE_WORDS || '12', 10);
const MIN_RESPONSE_WORDS = Number.isFinite(parsedMinWords) && parsedMinWords > 0 ? parsedMinWords : 12;
const parsedMaxExpansions = Number.parseInt(process.env.MAX_INTERVIEW_RESPONSE_EXPANSIONS || '2', 10);
const MAX_EXPANSION_ATTEMPTS = Number.isFinite(parsedMaxExpansions) && parsedMaxExpansions > 0 ? parsedMaxExpansions : 2;
const parsedMaxTokens = Number.parseInt(process.env.INTERVIEW_MAX_OUTPUT_TOKENS || '900', 10);
const MAX_OUTPUT_TOKENS = Number.isFinite(parsedMaxTokens) && parsedMaxTokens > 100 ? parsedMaxTokens : 900;
const CONTINUATION_MAX_ATTEMPTS = 1; // single continuation pass to reduce latency

// Simple in-memory per-user throttle (best-effort; does not replace global rateLimit middleware)
const USER_THROTTLE_WINDOW_MS = 15_000; // 15s rolling window
const USER_THROTTLE_MAX = 8; // max 8 requests per window
const userRequestBuckets = new Map(); // userId -> array[timestamps]

function throttleUser(userId) {
  if (!userId) return null; // skip for anonymous
  const now = Date.now();
  const bucket = userRequestBuckets.get(userId) || [];
  const fresh = bucket.filter((t) => now - t < USER_THROTTLE_WINDOW_MS);
  fresh.push(now);
  userRequestBuckets.set(userId, fresh);
  if (fresh.length > USER_THROTTLE_MAX) {
    return { blocked: true, retryAfter: USER_THROTTLE_WINDOW_MS / 1000 };
  }
  return { blocked: false };
}

function countWords(value) {
  if (!value) return 0;
  return value
    .toString()
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function isStructuredInterviewResponse(text) {
  if (!text) return false;
  const structuredMarkers = [
    /\bRole\s*:/i,
    /\bCandidate\s*:/i,
    /\bContext\s*:/i,
    /\bGoal\s*:/i,
    /\bConstraint\s*:/i,
    /\bDraft\s+\d*\s*:/i,
    /^\s*[*-]\s+(Role|Candidate|Context|Goal|Constraint)\b/im,
  ];
  return structuredMarkers.some((pattern) => pattern.test(text));
}

function needsExpansion(text) {
  return countWords(text) < MIN_RESPONSE_WORDS;
}

function cloneGenerationPayload(payload) {
  return {
    ...payload,
    contents: (payload?.contents || []).map((item) => ({
      ...item,
      parts: (item?.parts || []).map((part) => ({ ...part })),
    })),
    generationConfig: { ...(payload?.generationConfig || {}) },
  };
}

function withExpansionInstruction(payload, attempt = 1) {
  const cloned = cloneGenerationPayload(payload);
  cloned.contents = [
    ...(cloned.contents || []),
    {
      role: 'user',
      parts: [
        {
          text:
            attempt > 1
              ? 'Your last attempts were too short. Provide a fully developed interviewer reply with 5-6 sentences, ground the feedback in something the candidate said, add a concrete follow-up, and avoid single-word acknowledgements.'
              : 'Your previous draft was too short. Provide a complete interviewer reply with 4-6 sentences, cite a detail from the candidate, and end with exactly one focused follow-up question.',
        },
      ],
    },
  ];
  const cfg = cloned.generationConfig || {};
  cfg.maxOutputTokens = Math.max(cfg.maxOutputTokens || 0, 640);
  cfg.temperature = Math.min(0.8, (cfg.temperature || 0.6) + 0.1);
  cloned.generationConfig = cfg;
  return cloned;
}

async function expandResponseIfNeeded({ client, activeModel, payload, currentText, state }) {
  let expandedText = currentText || '';
  let expanded = false;
  let attempt = 0;

  while (needsExpansion(expandedText) && attempt < MAX_EXPANSION_ATTEMPTS) {
    attempt += 1;
    const expansionPayload = withExpansionInstruction(payload, attempt);
    try {
      let candidate = expandedText;
      if (activeModel && typeof activeModel.generateContent === 'function') {
        const retry = await activeModel.generateContent(expansionPayload);
        candidate = retry?.response?.text?.() || candidate;
      } else if (client) {
        const { result: retryResult } = await runWithModel(client, (model) => model.generateContent(expansionPayload));
        candidate = retryResult?.response?.text?.() || candidate;
      }
      if (candidate && candidate !== expandedText) {
        expandedText = candidate;
        expanded = true;
      }
    } catch (err) {
      console.warn(`[Gemini] Expansion attempt ${attempt} failed:`, err?.message || err);
    }
  }

  if (needsExpansion(expandedText)) {
    const fallback = pickFallbackResponse(state, userInput);
    if (!expandedText) {
      expandedText = fallback;
    } else if (expandedText.indexOf(fallback) === -1) {
      expandedText = `${expandedText}\n\n${fallback}`;
    }
  }

  return { text: expandedText, expanded };
}

async function persistAiMessage(session, text, state) {
  if (!session || !text) return;
  session.conversationLog.push({ speaker: 'ai', text });
  session.interviewState = state || session.interviewState;
  await session.save();
}

const DEFAULT_MODEL_CANDIDATES = [
  'gemini-3.5-flash-lite',
  'gemini-1.5-flash-latest',
  'gemini-1.5-flash',
  'gemini-1.5-pro-latest',
  'gemini-1.5-pro',
  'gemini-1.0-pro',
  'gemini-pro',
];

function supportsGenerativeContent(model) {
  if (!model) return false;
  const methods = model.supportedGenerationMethods || model.supportedMethods;
  if (!methods) return true;
  if (Array.isArray(methods)) {
    return methods.some((method) => typeof method === 'string' && method.includes('generateContent'));
  }
  return false;
}

function sanitizeModelName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  return trimmed.startsWith('models/') ? trimmed.slice('models/'.length) : trimmed;
}

function dedupeModels(list) {
  return [...new Set(list.filter(Boolean))];
}

function resolveEnvModels() {
  if (!process.env.GEMINI_MODEL) return [];
  return dedupeModels(
    process.env.GEMINI_MODEL
      .split(',')
      .map((m) => sanitizeModelName(m))
      .filter(Boolean),
  );
}

let discoveredModels = null;
let attemptedDiscovery = false;

async function discoverModelCandidates(client) {
  if (discoveredModels) return discoveredModels;
  if (attemptedDiscovery) return null;
  attemptedDiscovery = true;
  try {
    const iterable = client.listModels?.();
    const found = [];
    if (iterable && typeof iterable[Symbol.asyncIterator] === 'function') {
      for await (const model of iterable) {
        if (!supportsGenerativeContent(model)) continue;
        const sanitized = sanitizeModelName(model?.name);
        if (sanitized) found.push(sanitized);
      }
    } else if (Array.isArray(iterable)) {
      iterable.forEach((model) => {
        if (!supportsGenerativeContent(model)) return;
        const sanitized = sanitizeModelName(model?.name);
        if (sanitized) found.push(sanitized);
      });
    }
    if (found.length) {
      discoveredModels = dedupeModels([...found, ...DEFAULT_MODEL_CANDIDATES]);
      return discoveredModels;
    }
  } catch (err) {
    console.warn('[Gemini] Failed to list models:', err?.message || err);
  }
  const httpDiscovered = await fetchGeminiModelsViaHttp();
  if (httpDiscovered.length) {
    discoveredModels = dedupeModels([...httpDiscovered, ...DEFAULT_MODEL_CANDIDATES]);
    return discoveredModels;
  }
  return null;
}

async function fetchGeminiModelsViaHttp() {
  if (!process.env.GEMINI_API_KEY) return [];
  const fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null;
  if (!fetchImpl) {
    console.warn('[Gemini] HTTP model discovery unavailable: global fetch not supported in this runtime.');
    return [];
  }
  try {
    let base = getGeminiBaseUrl() || DEFAULT_GEMINI_BASE_URL;
    const version = (getGeminiApiVersion() || DEFAULT_GEMINI_API_VERSION).replace(/^\/+/, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) {
      base = `https://${base}`;
    }
    let normalized = base.replace(/\/+$/, '');
    if (version) {
      const lower = normalized.toLowerCase();
      const versionSegment = `/${version.toLowerCase()}`;
      if (!lower.endsWith(versionSegment)) {
        normalized = `${normalized}/${version}`;
      }
    }
    const listUrl = `${normalized}/models`;
    const url = new URL(listUrl);
    if (!url.searchParams.has('key')) {
      url.searchParams.set('key', process.env.GEMINI_API_KEY);
    }
  const response = await fetchImpl(url.toString());
    if (!response.ok) {
      const text = await response.text();
      console.warn(`[Gemini] HTTP model discovery failed with ${response.status} ${response.statusText}: ${text}`);
      return [];
    }
    const payload = await response.json();
    const list = Array.isArray(payload?.models) ? payload.models : [];
    const names = [];
    for (const model of list) {
      if (!supportsGenerativeContent(model)) continue;
      const sanitized = sanitizeModelName(model?.name);
      if (sanitized) names.push(sanitized);
    }
    if (names.length) {
      console.info('[Gemini] Discovered models via HTTP:', names);
    }
    return names;
  } catch (err) {
    console.warn('[Gemini] HTTP model discovery error:', err?.message || err);
    return [];
  }
}

async function resolveModelCandidates(client) {
  const fromEnv = resolveEnvModels();
  if (fromEnv.length) {
    return dedupeModels([...fromEnv, ...DEFAULT_MODEL_CANDIDATES]);
  }
  const discovered = await discoverModelCandidates(client);
  if (discovered?.length) return discovered;
  return DEFAULT_MODEL_CANDIDATES;
}

function isModelNotFoundError(err) {
  if (!err) return false;
  const status = err.status || err.code || err?.response?.status;
  if (status === 404) return true;
  const msg = (err.message || '').toLowerCase();
  return msg.includes('404') || (msg.includes('not found') && msg.includes('model'));
}

async function runWithModel(client, executor) {
  const candidates = await resolveModelCandidates(client);
  const requestOptions = getGeminiRequestOptions();
  let lastError = null;
  let notFoundAttempts = 0;
  for (let index = 0; index < candidates.length; index += 1) {
    const modelName = candidates[index];
    try {
      const model = client.getGenerativeModel({ model: modelName }, requestOptions);
      const result = await executor(model, modelName);
      if (index > 0) {
        console.warn(`[Gemini] Falling back to model ${modelName}`);
      }
      return { result, modelName };
    } catch (err) {
      lastError = err;
      if (isModelNotFoundError(err)) {
        notFoundAttempts += 1;
        console.warn(`[Gemini] Model ${modelName} unavailable (${err?.message || err}). Trying next fallback.`);
        continue;
      }
      console.warn(`[Gemini] Model ${modelName} failed (${err?.message || err}). Trying next fallback.`);
      continue;
    }
  }
  const reason = notFoundAttempts === candidates.length ? 'model-not-found' : 'model-request-failed';
  return { result: null, modelName: null, error: lastError, reason };
}

async function handleConversation(req, res) {
  try {
  const { userInput, conversationHistory: history, interviewState: state, userId } = req.validated || req.body || {};

    const throttled = throttleUser(userId);
    if (throttled?.blocked) {
      return res.status(429).json({ error: 'Too many rapid requests. Slow down.', retryAfter: throttled.retryAfter });
    }

    if (!userInput) {
      return res.status(400).json({ error: 'userInput is required' });
    }

  const prompt = constructDynamicPrompt(state || {}, history || [], userInput);

    // Persist session (if userId provided)
    let session = null;
    if (userId) {
      session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
      if (!session) {
        session = await InterviewSession.create({ userId, interviewState: state || { stage: 'behavioral' } });
      }
      // Append user message now
      session.conversationLog.push({ speaker: 'user', text: userInput });
      session.interviewState = state || session.interviewState;
      await session.save();
    }

    // Fallback for local dev without API key
    if (!process.env.GEMINI_API_KEY) {
      const responseText = pickFallbackResponse(state, userInput);
      await persistAiMessage(session, responseText, state);
      return res.json({ text: responseText, state, sessionId: session?._id });
    }

  const client = getGenAI();
  if (!client) {
    // offline/test fallback already handled earlier, but guard
    return res.json({ text: 'Offline AI unavailable response.', state, sessionId: session?._id });
  }

    const requestPayload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        topP: 0.92,
        topK: 40,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: 'text/plain',
      },
    };
    // Generation settings tuned for thoughtful, grounded replies
    const { result, reason } = await runWithModel(client, (model) => model.generateContent(requestPayload));
  if (!result) {
    const fallbackText = pickFallbackResponse(state, userInput);
    console.warn(`[Gemini] No available model (reason=${reason || 'unknown'}). Using canned follow-up.`);
    await persistAiMessage(session, fallbackText, state);
    return res.json({ text: fallbackText, state, sessionId: session?._id });
  }
  let responseText = result?.response?.text?.() || 'I was unable to generate a response.';

    if (needsExpansion(responseText)) {
      const { text: expandedText } = await expandResponseIfNeeded({
        client,
        activeModel: null,
        payload: requestPayload,
        currentText: responseText,
        state,
      });
      responseText = expandedText;
    }

    // Lightweight post-processing: ensure we end with exactly one question (non-stream path only)
    try {
      if (responseText) {
        const trimmed = responseText.trim();
        // If there is no question mark at all, append a focused follow-up grounded in stage
        if (!/[?]/.test(trimmed)) {
          const followups = {
            behavioral: 'What specific decision did you make that most influenced the outcome?',
            'technical-question': 'Could you walk me through the edge case that worries you most?',
            'technical-evaluation': 'What trade-off would you reconsider if performance degraded in production?',
          };
          const fu = followups[state?.stage] || 'What aspect deserves deeper examination?';
          responseText = `${trimmed}\n\n${fu}`;
        } else {
          // Enforce single trailing question: capture the last sentence with a question mark
            const questMatches = [...trimmed.matchAll(/[^?\n]{0,300}\?+/g)].map(m => m[0]);
            if (questMatches.length > 1) {
              // Keep only the last question; remove earlier question marks inside tail if they are stacked.
              const lastQ = questMatches[questMatches.length - 1].replace(/\?{2,}$/,'?');
              // Remove everything after lastQ occurrence and re-append lastQ cleanly
              const idx = trimmed.lastIndexOf(lastQ);
              if (idx !== -1) {
                const withoutTail = trimmed.slice(0, idx + lastQ.length);
                responseText = withoutTail;
              }
            } else {
              // Normalize any multiple trailing question marks
              responseText = trimmed.replace(/\?{2,}$/,'?');
            }
        }
      }
    } catch (ppErr) {
      console.warn('[PostProcess] interviewer reply normalization failed:', ppErr?.message || ppErr);
    }

    // Persist enriched interview phase/objective (non-stream path)
    try {
      if (session && state) {
        const enriched = updateInterviewState(state, history || []);
        session.interviewState = { ...session.interviewState, ...enriched };
        await session.save();
      }
    } catch (persistPhaseErr) {
      console.warn('[Interview] Failed to persist enriched phase (non-stream):', persistPhaseErr?.message || persistPhaseErr);
    }

    // Integration point: technical evaluation sandbox
    if (state?.stage === 'technical-evaluation') {
      // In a future iteration, integrate with a code execution sandbox or grader API
      // Example: send code to sandbox and append results to response
    }
  console.info(`[Gemini] Response completed (words=${countWords(responseText)})`);
  await persistAiMessage(session, responseText, state);
    return res.json({ text: responseText, state, sessionId: session?._id });
  } catch (err) {
    console.error('handleConversation error:', err);
    const safeMsg = 'Internal error generating interviewer response.';
    return res.status(500).json({ error: safeMsg });
  }
}

async function codeEval(req, res) {
  try {
  const { language = 'javascript', code, stdin = '', version } = req.validated || req.body || {};
    if (!code) return res.status(400).json({ error: 'code is required' });
    const { executeCode } = require('../utils/codeExecutor');
    const result = await executeCode({ language, code, stdin, version });
    return res.json(result);
  } catch (err) {
    console.error('codeEval error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to execute code', details: err.message });
  }
}

async function codeReview(req, res) {
  try {
    const { language = 'javascript', code, context = '' } = req.validated || req.body || {};
    if (!code) return res.status(400).json({ error: 'code is required' });

    // Offline fallback
    if (!process.env.GEMINI_API_KEY) {
      return res.json({ ok: true, review: OFFLINE_REVIEW_TEXT });
    }
    const client = getGenAI();
    const prompt = [
      'You are a senior staff engineer performing a structured code review. Provide:',
      '1) High-level summary',
      '2) Correctness & edge cases (list)',
      '3) Complexity & performance commentary',
      '4) Readability & maintainability',
      '5) Security & reliability concerns',
      '6) Concrete prioritized recommendations (bullet list)',
      'Be concise but specific. Use markdown sections.',
      `Language: ${language}`,
      context ? `Context: ${context}` : '',
      '--- CODE START ---',
      code,
      '--- CODE END ---',
    ].join('\n');
    const { result, reason } = await runWithModel(client, (model) => model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.4, topP: 0.9, maxOutputTokens: 600 },
    }));
    if (!result) {
      console.warn(`[Gemini] No review model available (reason=${reason || 'unknown'}). Returning offline guidance.`);
      return res.json({ ok: true, review: OFFLINE_REVIEW_TEXT });
    }
    const review = result?.response?.text?.() || 'No review generated.';
    return res.json({ ok: true, review });
  } catch (err) {
    console.error('codeReview error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to review code', details: err.message });
  }
}

async function finalizeInterview(req, res) {
  try {
  const { userId } = req.validated || req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
    if (!session) return res.status(404).json({ error: 'No active session to finalize' });

    const history = session.conversationLog.map((m) => ({ speaker: m.speaker, text: m.text }));
    const ctx = session.interviewState || {};
    const evaluationPrompt = [
      'You are a principal engineering manager conducting a debrief. Produce:',
      '1) A concise narrative evaluation.',
      '2) A JSON rubric with numeric scores (0-5) for: communication, problemSolving, technicalDepth, testingEdgeCases, collaboration, ownership, overall. Include a recommendation string.',
      '',
      `Context: role=${ctx.role || 'Software Engineer'}, experience=${ctx.experience || 'mid-level'}, difficulty=${ctx.difficulty || 'medium'}`,
      'Guidance: Consider role seniority when assessing depth; weigh testingEdgeCases higher for backend/data roles, communication higher for frontend roles. overall should be a reasoned aggregate, not a simple mean.',
      '',
      'Return output in two parts separated by the exact line ---RUBRIC--- where the second part is ONLY valid JSON.',
      '',
      'Conversation transcript:',
      history.map((m) => `${m.speaker === 'ai' ? 'Interviewer' : 'Candidate'}: ${m.text}`).join('\n'),
    ].join('\n');

  let reportText = 'Evaluation unavailable.';
  let rubric = null;
    if (!process.env.GEMINI_API_KEY) {
      reportText = OFFLINE_FINAL_REPORT_TEXT;
    } else {
      const client = await getGenAI();
      if (!client) {
        session.finalReport = reportText;
        await session.save();
        return res.json({ finalReport: reportText, rubric, sessionId: session._id });
      }
      const { result, reason } = await runWithModel(client, (model) => model.generateContent({
        contents: [{ role: 'user', parts: [{ text: evaluationPrompt }] }],
        generationConfig: {
          temperature: 0.5,
          topP: 0.9,
          topK: 40,
          maxOutputTokens: 600,
          responseMimeType: 'text/plain',
        },
      }));
      if (!result) {
        console.warn(`[Gemini] No finalize model available (reason=${reason || 'unknown'}). Using offline final report.`);
        reportText = OFFLINE_FINAL_REPORT_TEXT;
      } else {
      const full = result?.response?.text?.() || '';
      if (full) {
        const split = full.split('\n---RUBRIC---\n');
        reportText = split[0]?.trim() || reportText;
        if (split[1]) {
          try {
            rubric = JSON.parse(split[1]);
          } catch {
            rubric = null;
          }
        }
      }
      }
    }

  session.finalReport = reportText;
    await session.save();
  return res.json({ finalReport: reportText, rubric, sessionId: session._id });
  } catch (err) {
    console.error('finalizeInterview error:', err);
    return res.status(500).json({ error: 'Failed to finalize interview', details: err.message });
  }
}

async function codeEvaluate(req, res) {
  try {
  const { userId, code } = req.validated || req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId required' });
    if (!code) return res.status(400).json({ error: 'code required' });

    const session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
    if (!session) return res.status(404).json({ error: 'No active session' });

    // Find most recent AI technical-evaluation prompt/question
    const reversed = [...session.conversationLog].reverse();
    const lastTechnicalQuestion = reversed.find(m => m.speaker === 'ai' && /technical/i.test(session.interviewState?.stage || '')); // fallback simple
    const questionText = lastTechnicalQuestion ? lastTechnicalQuestion.text : 'the current interview problem';

    // Offline fallback
    if (!process.env.GEMINI_API_KEY) {
      return res.json({ ok: true, evaluation: OFFLINE_CODE_EVAL_TEXT });
    }

    const client = await getGenAI();
    if (!client) {
      return res.json({ ok: true, evaluation: { summary: 'Offline test evaluation', overall: { score: 3, recommendation: 'Proceed' } } });
    }
    const evalPrompt = [
      'You are an expert interviewer evaluating a candidate solution. Produce a JSON object ONLY with keys:',
      'summary: short plain language summary of what the code does relative to the prompt,',
      'correctness: { score: 0-5, reasoning },',
      'completeness: { score: 0-5, reasoning },',
      'complexity: { time: string, space: string, notes: string },',
      'edgeCases: array of strings (missing / handled),',
      'bugsOrRisks: array of concise strings,',
      'improvements: array of actionable suggestions ordered by impact,',
      'overall: { score: 0-5, recommendation: string }',
      'Be strict but fair. Return ONLY valid JSON.',
      '',
      'Interview Question / Context:',
      questionText,
      '--- CODE START ---',
      code,
      '--- CODE END ---'
    ].join('\n');
    const { result, reason } = await runWithModel(client, (model) => model.generateContent({
      contents: [{ role: 'user', parts: [{ text: evalPrompt }] }],
      generationConfig: { temperature: 0.4, topP: 0.9, maxOutputTokens: 500 }
    }));
    if (!result) {
      console.warn(`[Gemini] No evaluation model available (reason=${reason || 'unknown'}). Returning offline evaluation.`);
      return res.json({ ok: true, evaluation: OFFLINE_CODE_EVAL_TEXT });
    }
    const raw = result?.response?.text?.() || '';
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { /* attempt to salvage */
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) { try { parsed = JSON.parse(jsonMatch[0]); } catch { /* ignore */ } }
    }
    if (!parsed) return res.status(500).json({ ok: false, error: 'Failed to parse evaluation', raw });
    // Optional: append structured evaluation to session log
    session.conversationLog.push({ speaker: 'ai', text: `[CODE_EVAL]\n${JSON.stringify(parsed)}` });
    await session.save();
    return res.json({ ok: true, evaluation: parsed });
  } catch (err) {
    console.error('codeEvaluate error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to evaluate code', details: err.message });
  }
}

module.exports = { handleConversation, finalizeInterview, codeEval, codeReview, codeEvaluate };
// Streamed conversation using fetch streaming (client) instead of EventSource
async function handleConversationStream(req, res) {
  try {
    const { userInput, conversationHistory: history, interviewState: state, userId } = req.validated || req.body || {};
    if (!userInput) {
      res.status(400).set('Content-Type', 'text/plain; charset=utf-8');
      return res.end('userInput is required');
    }
    const throttled = throttleUser(userId);
    if (throttled?.blocked) {
      res.status(429).set('Content-Type', 'text/plain; charset=utf-8');
      return res.end('Too many rapid requests. Please wait a moment.');
    }
  const prompt = constructDynamicPrompt(state || {}, history || [], userInput);

    // Prepare response headers for streaming
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');

    // Persist session preliminarily
    let session = null;
    if (userId) {
      session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
      if (!session) session = await InterviewSession.create({ userId, interviewState: state || { stage: 'behavioral' } });
      session.conversationLog.push({ speaker: 'user', text: userInput });
      session.interviewState = state || session.interviewState;
      await session.save();
    }

    // No API key fallback: stream a canned line and end
    if (!process.env.GEMINI_API_KEY) {
      const text = pickFallbackResponse(state, userInput);
      res.write(text);
      res.end();
      await persistAiMessage(session, text, state);
      return;
    }

    const requestPayload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.65,
        topP: 0.92,
        topK: 40,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        responseMimeType: 'text/plain',
      },
    };

    // A complete, validated response is more reliable for this public live app than
    // forwarding partial model chunks that can expose analysis or arrive malformed.
    try {
      const client = await getGenAI();
      const { result } = await runWithModel(client, (model) => model.generateContent(requestPayload));
      let text = result?.response?.text?.() || '';
      if (isStructuredInterviewResponse(text) || !text.trim()) {
        text = pickFallbackResponse(state, userInput);
      }
      if (!/[?]/.test(text)) {
        const followups = {
          behavioral: 'What specific decision did you make that most influenced the outcome?',
          'technical-question': 'Could you walk me through the edge case that worries you most?',
          'technical-evaluation': 'What trade-off would you reconsider if performance degraded in production?',
        };
        text = `${text.trim()}\n\n${followups[state?.stage] || 'What aspect deserves deeper examination?'}`;
      }
      res.write(text.trim());
      res.end();
      await persistAiMessage(session, text.trim(), state);
      return;
    } catch (streamResponseErr) {
      console.warn('[Gemini] Buffered stream response failed:', streamResponseErr?.message || streamResponseErr);
      const text = pickFallbackResponse(state, userInput);
      res.write(text);
      res.end();
      await persistAiMessage(session, text, state);
      return;
    }

    let fullText = '';
    let aggregatePromise = null;
    let aggregatedResponse = null;
    let activeModel = null;
    let lastFinishReason = null;
    let client = null;

    try {
      client = await getGenAI();
      if (!client) {
        const fallbackText = pickFallbackResponse(state, userInput);
        fullText = fallbackText;
      } else {
        const { result: streamBundle, reason } = await runWithModel(client, async (model) => ({
          model,
          streamResult: await model.generateContentStream(requestPayload),
        }));
        if (!streamBundle) {
          const fallbackText = pickFallbackResponse(state, userInput);
          console.warn(`[Gemini] No streaming model available (reason=${reason || 'unknown'}). Using fallback response.`);
          fullText = fallbackText;
        } else {
          const { streamResult, model: bundleModel } = streamBundle;
          activeModel = bundleModel;
          aggregatePromise = streamResult?.response
            ? streamResult.response
                .then((response) => {
                  aggregatedResponse = response;
                  return response;
                })
                .catch((err) => {
                  console.warn('[Gemini] Stream aggregate failed:', err?.message || err);
                  return null;
                })
            : null;
          if (!streamResult?.stream) {
            throw new Error('Missing stream iterator from Gemini response');
          }
          try {
            for await (const chunk of streamResult.stream) {
              const chunkText = chunk?.text?.() || '';
              if (chunkText) {
                fullText += chunkText;
              }
            }
          } catch (streamErr) {
            console.warn('[Gemini] Stream iteration error, attempting continuation/fallback:', streamErr?.message || streamErr);
          }
        }
      }
    } catch (modelErr) {
      console.error('Streaming generation error:', modelErr);
      if (activeModel) {
        try {
          const retry = await activeModel.generateContent(requestPayload);
          const retryText = retry?.response?.text?.() || '';
          if (retryText) {
            const remaining = retryText.slice(fullText.length);
            if (remaining) {
              fullText = retryText;
            }
          }
        } catch (retryErr) {
          console.error('Fallback non-streaming generation failed:', retryErr);
        }
      }
      if (!fullText) {
        const fallbackText = pickFallbackResponse(state, userInput);
        fullText = fallbackText;
      }
    }

    if (aggregatePromise) {
      try {
        const aggregated = aggregatedResponse || await aggregatePromise;
        const finalText = aggregated?.text?.() || '';
        if (finalText && finalText.length > fullText.length) {
          const remainder = finalText.slice(fullText.length);
          if (remainder) {
            fullText = finalText;
          }
        }
        lastFinishReason = aggregated?.candidates?.[0]?.finishReason || null;
        if (lastFinishReason && lastFinishReason !== 'STOP') {
          console.warn(`[Gemini] Stream finished with reason=${lastFinishReason}. Response length=${finalText.length}`);
        }
      } catch (aggErr) {
        console.warn('Failed to finalize aggregated Gemini response:', aggErr?.message || aggErr);
      }
    }

    // Continuation: if truncated at token limit, perform one continuation request BEFORE generic expansion
    if (lastFinishReason === 'MAX_TOKENS' && CONTINUATION_MAX_ATTEMPTS > 0) {
      try {
        const continuationInstruction = {
          role: 'user',
          parts: [{
            text: 'Continue the previous interviewer response seamlessly. Do NOT restart; finish any incomplete sentence and add any remaining probing question. Keep total additional length to 2-4 sentences and end with exactly one follow-up question.',
          }],
        };
        const continuationPayload = {
          ...requestPayload,
          contents: [...requestPayload.contents, continuationInstruction],
          generationConfig: { ...requestPayload.generationConfig, maxOutputTokens: Math.min(MAX_OUTPUT_TOKENS / 2, 450) },
        };
        const contClient = client || await getGenAI();
        if (contClient) {
          const { result: contResult } = await runWithModel(contClient, (model) => model.generateContent(continuationPayload));
          const contText = contResult?.response?.text?.() || '';
            if (contText) {
              const safeAppend = contText.startsWith(fullText) ? contText.slice(fullText.length) : contText;
              if (safeAppend.trim()) {
                fullText += safeAppend;
                console.info(`[Gemini] Continuation appended (+${countWords(safeAppend)} words)`);
              }
            }
        }
      } catch (contErr) {
        console.warn('[Gemini] Continuation attempt failed:', contErr?.message || contErr);
      }
    }

    // If Gemini truncated or response too short, retry with a non-streaming request to fill in the remainder
    if ((lastFinishReason && lastFinishReason !== 'STOP') || needsExpansion(fullText)) {
      try {
        const fallbackClient = client || (await getGenAI());
        if (fallbackClient) {
          let retryText = '';
          if (activeModel) {
            const retry = await activeModel.generateContent(requestPayload);
            retryText = retry?.response?.text?.() || '';
          } else {
            const { result: retryResult } = await runWithModel(fallbackClient, (model) => model.generateContent(requestPayload));
            retryText = retryResult?.response?.text?.() || '';
          }
          if (retryText && retryText.length > fullText.length) {
            const remainder = retryText.slice(fullText.length);
            if (remainder) {
              fullText = retryText;
            }
          }
        }
      } catch (retryErr) {
        console.warn('Secondary non-streaming attempt failed:', retryErr?.message || retryErr);
      }
    }

    if (needsExpansion(fullText)) {
      const { text: expanded, expanded: didExpand } = await expandResponseIfNeeded({
        client,
        activeModel,
        payload: requestPayload,
        currentText: fullText,
        state,
      });
      if (didExpand) {
        if (expanded.length > fullText.length) {
          const remainder = expanded.slice(fullText.length);
          if (remainder) {
            fullText = expanded;
          }
        } else if (expanded !== fullText) {
          fullText = expanded;
        }
      }
    }

    if (isStructuredInterviewResponse(fullText) && client) {
      try {
        const cleanResult = activeModel
          ? await activeModel.generateContent(requestPayload)
          : await runWithModel(client, (model) => model.generateContent(requestPayload));
        const cleanText = cleanResult?.response?.text?.()
          || cleanResult?.result?.response?.text?.()
          || '';
        if (cleanText && !isStructuredInterviewResponse(cleanText)) {
          fullText = cleanText;
        }
      } catch (cleanErr) {
        console.warn('[Gemini] Structured stream cleanup request failed:', cleanErr?.message || cleanErr);
      }
    }

    if (isStructuredInterviewResponse(fullText)) {
      const cleanFallback = state?.stage === 'technical-question'
        ? 'Could you walk me through your approach and the edge case that worries you most?'
        : state?.stage === 'technical-evaluation'
          ? 'Which trade-off would you reconsider if this solution were under production load?'
          : 'Could you walk me through a specific example, including the situation and your own actions?';
      fullText = cleanFallback;
    }

    // Post-process streaming text for single trailing question normalization
    try {
      let processed = fullText.trim();
      if (processed) {
        if (!/[?]/.test(processed)) {
          const followups = {
            behavioral: 'What specific decision did you make that most influenced the outcome?',
            'technical-question': 'Could you walk me through the edge case that worries you most?',
            'technical-evaluation': 'What trade-off would you reconsider if performance degraded in production?',
          };
          const fu = followups[state?.stage] || 'What aspect deserves deeper examination?';
          processed = `${processed}\n\n${fu}`;
        } else {
          const questMatches = [...processed.matchAll(/[^?\n]{0,300}\?+/g)].map(m => m[0]);
          if (questMatches.length > 1) {
            const lastQ = questMatches[questMatches.length - 1].replace(/\?{2,}$/,'?');
            const idx = processed.lastIndexOf(lastQ);
            if (idx !== -1) {
              processed = processed.slice(0, idx + lastQ.length);
            }
          } else {
            processed = processed.replace(/\?{2,}$/,'?');
          }
        }
      }
      fullText = processed;
    } catch (ppStreamErr) {
      console.warn('[PostProcess] stream reply normalization failed:', ppStreamErr?.message || ppStreamErr);
    }

    // Persist enriched interview phase/objective (stream path)
    try {
      if (session && state) {
        const enriched = updateInterviewState(state, history || []);
        session.interviewState = { ...session.interviewState, ...enriched };
        await session.save();
      }
    } catch (persistPhaseStreamErr) {
      console.warn('[Interview] Failed to persist enriched phase (stream):', persistPhaseStreamErr?.message || persistPhaseStreamErr);
    }

    console.info(`[Gemini] Stream completed (words=${countWords(fullText)}, reason=${lastFinishReason || 'STOP'})`);
    res.write(fullText);
    res.end();
    await persistAiMessage(session, fullText, state);
  } catch (err) {
    console.error('handleConversationStream fatal error:', err?.message || err);
    // Graceful fallback response if possible
    if (!res.headersSent) {
      try {
        const fallbackText = pickFallbackResponse({ stage: 'behavioral' });
        res.status(200).set('Content-Type', 'text/plain; charset=utf-8');
        res.end(fallbackText);
      } catch {
        res.status(500).set('Content-Type', 'text/plain; charset=utf-8');
        res.end('[error]');
      }
    } else {
      try { res.end(); } catch (_) { /* ignore */ }
    }
  }
}

module.exports.handleConversationStream = handleConversationStream;

// End the current active session for a user by marking it closed
async function endSession(req, res) {
  try {
    const { userId } = req.validated || req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
    if (!session) return res.status(404).json({ error: 'No active session to end' });

    session.finalReport = session.finalReport || 'Session ended by user.';
    await session.save();
    return res.json({ ok: true, sessionId: session._id });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to end session', details: err.message });
  }
}

module.exports.endSession = endSession;

// Session management endpoints
async function listSessions(req, res) {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
  const sessions = await InterviewSession.find({ userId }).sort({ createdAt: -1 }).select('_id title createdAt updatedAt interviewState finalReport');
    return res.json({ sessions });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to list sessions', details: e.message });
  }
}

async function getSession(req, res) {
  try {
    const { id } = req.params;
    const session = await InterviewSession.findById(id);
    if (!session) return res.status(404).json({ error: 'Not found' });
    return res.json({ session });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to get session', details: e.message });
  }
}

async function deleteSession(req, res) {
  try {
    const { id } = req.params;
    await InterviewSession.findByIdAndDelete(id);
    return res.json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to delete session', details: e.message });
  }
}

async function startSession(req, res) {
  try {
    const { userId, interviewState, title } = req.body || {};
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const session = await InterviewSession.create({ userId, title, interviewState: interviewState || { stage: 'behavioral' } });
    return res.json({ ok: true, sessionId: session._id });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to start session', details: e.message });
  }
}

module.exports.listSessions = listSessions;
module.exports.getSession = getSession;
module.exports.deleteSession = deleteSession;
module.exports.startSession = startSession;

async function renameSession(req, res) {
  try {
    const { id } = req.params;
    const { title } = req.body || {};
    if (!title) return res.status(400).json({ error: 'title is required' });
    const session = await InterviewSession.findByIdAndUpdate(id, { title }, { new: true });
    if (!session) return res.status(404).json({ error: 'Not found' });
    return res.json({ ok: true, session });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to rename session', details: e.message });
  }
}

module.exports.renameSession = renameSession;

// Active session state (exposes enriched interview state for frontend after streaming turns)
async function activeSession(req, res) {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const session = await InterviewSession.findOne({ userId, finalReport: { $exists: false } }).sort({ createdAt: -1 });
    if (!session) return res.status(404).json({ error: 'No active session' });
    return res.json({ ok: true, sessionId: session._id, interviewState: session.interviewState || {} });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to fetch active session', details: e.message });
  }
}

module.exports.activeSession = activeSession;
