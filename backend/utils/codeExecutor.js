const vm = require('vm');

function judge0LanguageId(language, version) {
  const lang = (language || '').toLowerCase();
  // Minimal mapping; adjust IDs if your Judge0 instance uses different versions
  // Common Judge0 CE IDs: 71 Python (3.8), 62 Java (11.0.5), 63 JavaScript (Node.js)
  if (lang.startsWith('python')) return 71;
  if (lang.startsWith('java')) return 62;
  if (lang.startsWith('javascript') || lang === 'node' || lang === 'js') return 63;
  return null;
}

async function executeViaJudge0({ language, version, code, stdin = '' }) {
  const baseUrl = process.env.JUDGE0_API_URL;
  if (!baseUrl) {
    return { ok: false, error: 'JUDGE0_API_URL not set' };
  }
  const language_id = judge0LanguageId(language, version);
  if (!language_id) {
    return { ok: false, error: `Unsupported Judge0 language: ${language}` };
  }
  const url = `${baseUrl.replace(/\/$/, '')}/submissions?base64_encoded=false&wait=true`;
  const payload = { source_code: code, stdin, language_id };
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.JUDGE0_RAPIDAPI_KEY) {
    headers['X-RapidAPI-Key'] = process.env.JUDGE0_RAPIDAPI_KEY;
    if (process.env.JUDGE0_RAPIDAPI_HOST) headers['X-RapidAPI-Host'] = process.env.JUDGE0_RAPIDAPI_HOST;
  }
  try {
    const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
    if (!resp.ok) {
      const text = await resp.text();
      return { ok: false, error: `Judge0 error: ${resp.status} ${text}` };
    }
    const data = await resp.json();
    const stdout = data.stdout || '';
    const stderr = data.stderr || '';
    const compile_output = data.compile_output || '';
    const message = data.message || '';
    const time = data.time;
    const memory = data.memory;
    const combinedError = [compile_output, stderr, message].filter(Boolean).join('\n');
    if (combinedError) {
      return { ok: false, error: combinedError, stdout, time, memory };
    }
    return { ok: true, stdout, result: null, time, memory };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Executes JavaScript safely using Node's VM as a lightweight fallback.
function executeJavaScriptInVm(code, { stdin = '', timeoutMs = 1500 } = {}) {
  const logs = [];
  const sandbox = {
    console: {
      log: (...args) => logs.push(args.join(' ')),
      error: (...args) => logs.push(args.join(' ')),
      warn: (...args) => logs.push(args.join(' ')),
    },
    // Provide a minimal stdin-like value if user wants to parse it
    stdin,
    // Prevent access to global process, require, etc.
    process: undefined,
    require: undefined,
    module: undefined,
    Buffer: undefined,
    setTimeout,
    setInterval,
    clearTimeout,
    clearInterval,
  };

  try {
    const script = new vm.Script(code, { timeout: timeoutMs });
    const context = vm.createContext(sandbox, { name: 'ai-interviewer-sandbox' });
    const result = script.runInContext(context, { timeout: timeoutMs });
    return { ok: true, stdout: logs.join('\n'), result: typeof result === 'undefined' ? null : result };
  } catch (err) {
    return { ok: false, error: err.message, stdout: logs.join('\n') };
  }
}

// Placeholder for future CodeSandbox integration.
async function executeInCodeSandbox({ language, version, code, stdin }) {
  if (!process.env.CODESANDBOX_API_KEY) {
    return { ok: false, error: 'CODESANDBOX_API_KEY not set' };
  }
  // NOTE: Full CodeSandbox execution API integration is non-trivial and requires workspace/sandbox setup.
  // This is a scaffold to be filled once the specific API surface and flow are confirmed.
  return { ok: false, error: 'CodeSandbox execution not yet integrated' };
}

// Entry point used by controllers. Supports a safe JS path today, and stubs for others.
async function executeCode({ language = 'javascript', code, stdin = '', version }) {
  if (!code || typeof code !== 'string') {
    return { ok: false, error: 'No code provided' };
  }

  const lang = (language || '').toLowerCase();
  if (lang === 'javascript' || lang === 'node' || lang === 'js') {
    return executeJavaScriptInVm(code, { stdin });
  }

  // Try Judge0 first for Python/Java
  if (lang.startsWith('python') || lang.startsWith('java')) {
    const judge = await executeViaJudge0({ language: lang, version, code, stdin });
    if (judge.ok) return judge;
    // Fallback to sandbox stub
    const sandboxAttempt = await executeInCodeSandbox({ language: lang, version, code, stdin });
    if (!sandboxAttempt.ok) {
      return {
        ok: false,
        error: judge.error || sandboxAttempt.error || 'Unsupported language',
        note: 'Enable Judge0 by setting JUDGE0_API_URL to execute Python/Java.'
      };
    }
    return sandboxAttempt;
  }

  return { ok: false, error: `Unsupported language: ${language}` };
}

module.exports = { executeCode };
