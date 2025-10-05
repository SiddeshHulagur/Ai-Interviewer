import React, { useEffect, useRef, useState } from 'react';
import CodeBlock from './CodeBlock.jsx';
import axios from 'axios';
import { FiSend, FiMic, FiMicOff } from 'react-icons/fi';
import { BsRobot, BsPerson } from 'react-icons/bs';
import { usePersistentUserId } from '../hooks/usePersistentUserId';
import { useAuth } from '../context/AuthContext.jsx';
import { withBase, getBaseUrl } from '../utils/apiClient.js';

const SpeechRecognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
import { useToast } from './ToastProvider.jsx';

const axiosClient = axios.create({
  baseURL: getBaseUrl() || '',
  withCredentials: true,
});

export default function InterviewScreen() {
  const { show } = useToast();
  const [messages, setMessages] = useState([
    { speaker: 'ai', text: 'Welcome. Let’s begin. Tell me about yourself.', timestamp: Date.now() },
  ]);
  const [userInput, setUserInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [interviewState, setInterviewState] = useState({ stage: 'behavioral', role: 'Software Engineer', experience: 'mid-level', difficulty: 'medium' });
  const [userId, setUserId] = usePersistentUserId('demo-user');
  const [finalReport, setFinalReport] = useState('');
  const [finalRubric, setFinalRubric] = useState(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [code, setCode] = useState('// Write JavaScript here.\nfunction add(a,b){ return a+b }\nconsole.log(add(2,3));');
  const [codeStdout, setCodeStdout] = useState('');
  const [codeStderr, setCodeStderr] = useState('');
  const [codeMeta, setCodeMeta] = useState('');
  const [codeLang, setCodeLang] = useState('javascript');
  const [codeRunning, setCodeRunning] = useState(false);
  const [codeReview, setCodeReview] = useState('');
  const [codeReviewLoading, setCodeReviewLoading] = useState(false);
  const [codeReviewError, setCodeReviewError] = useState('');
  const [codeEvalResult, setCodeEvalResult] = useState(null);
  const [codeEvaluating, setCodeEvaluating] = useState(false);
  const recogRef = useRef(null);
  const chatEndRef = useRef(null);
  const [isTyping, setIsTyping] = useState(false);
  const [useStreaming, setUseStreaming] = useState(true);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [renamingId, setRenamingId] = useState(null);
  const [renameTitle, setRenameTitle] = useState('');
  const { user } = useAuth() || {};

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (ttsEnabled) {
      const last = messages[messages.length - 1];
      if (last?.speaker === 'ai' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          const utter = new SpeechSynthesisUtterance(last.text);
          utter.lang = 'en-US';
          utter.rate = 1;
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(utter);
        } catch (e) {
          if (process?.env?.NODE_ENV !== 'production') {
            // eslint-disable-next-line no-console
            console.warn('TTS playback failed:', e);
          }
        }
      }
    }
  }, [messages, ttsEnabled]);

  async function handleSendMessage() {
    const text = userInput.trim();
    if (!text) return;

  const newMessages = [...messages, { speaker: 'user', text, timestamp: Date.now() }];
    setMessages(newMessages);
    setUserInput('');

    try {
      setIsTyping(true);
      if (useStreaming) {
        const aiId = Date.now() + 1;
        setMessages((prev) => [...prev, { speaker: 'ai', text: '', timestamp: aiId }]);
        const resp = await fetch(withBase('/api/interview/converse-stream'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            userInput: text,
            conversationHistory: newMessages,
            interviewState,
            userId: user?.id || userId,
          }),
        });
        if (!resp.ok || !resp.body) throw new Error('stream failed');
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let accum = '';
        let done = false;
        while (!done) {
          const { done: readerDone, value } = await reader.read();
          done = readerDone;
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
            accum += chunk;
            setMessages((prev) => prev.map((m) => (m.timestamp === aiId ? { ...m, text: accum } : m)));
        }
      } else {
  const resp = await axiosClient.post('/api/interview/converse', { userInput: text, conversationHistory: newMessages, interviewState, userId: user?.id || userId });
        const aiText = resp?.data?.text || 'No response received.';
        setMessages((prev) => [...prev, { speaker: 'ai', text: aiText, timestamp: Date.now() }]);
        if (resp?.data?.state) setInterviewState(resp.data.state);
      }
    } catch (err) {
      console.error(err);
  show('There was an error processing your message.', { type: 'error' });
      setMessages((prev) => [
        ...prev,
  { speaker: 'ai', text: 'There was an error processing your message.', timestamp: Date.now() },
      ]);
    } finally {
      setIsTyping(false);
    }
  }

  function toggleRecording() {
    if (!SpeechRecognition) {
      alert('Speech Recognition API not supported in this browser.');
      return;
    }

    if (!isRecording) {
      const recognition = new SpeechRecognition();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        setUserInput((prev) => (prev ? prev + ' ' : '') + transcript);
      };

      recognition.onend = () => {
        setIsRecording(false);
      };

      recognition.start();
      recogRef.current = recognition;
      setIsRecording(true);
    } else {
      recogRef.current?.stop();
      setIsRecording(false);
    }
  }

  async function handleFinalize() {
    try {
  const resp = await axiosClient.post('/api/interview/finalize', { userId: user?.id || userId });
  setFinalReport(resp?.data?.finalReport || 'No report available.');
  setFinalRubric(resp?.data?.rubric || null);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Finalize failed:', e);
      setFinalReport('Failed to generate final report.');
    }
  }

  async function loadSessions() {
    try {
  const resp = await axiosClient.get('/api/interview/sessions', { params: { userId: user?.id || userId } });
      setSessions(resp.data?.sessions || []);
    } catch (e) {
  // eslint-disable-next-line no-console
  console.error('Failed to load sessions:', e);
  show('Failed to load sessions', { type: 'error' });
    }
  }

  async function resumeSession(id) {
    try {
  const resp = await axiosClient.get(`/api/interview/sessions/${id}`);
      const session = resp.data?.session;
      if (!session) return;
      setMessages(session.conversationLog?.map((m) => ({ speaker: m.speaker, text: m.text, timestamp: new Date(m.timestamp).getTime() })) || []);
      setInterviewState(session.interviewState || interviewState);
      setFinalReport(session.finalReport || '');
      setSessionsOpen(false);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to resume session:', e);
  show('Failed to open session', { type: 'error' });
    }
  }

  async function deleteSessionById(id) {
    try {
  await axiosClient.delete(`/api/interview/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s._id !== id));
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to delete session:', e);
  show('Failed to delete session', { type: 'error' });
    }
  }

  async function renameSessionById(id) {
    try {
      if (!renameTitle.trim()) return;
  await axiosClient.patch(`/api/interview/sessions/${id}`, { title: renameTitle.trim() });
      setSessions((prev) => prev.map((s) => (s._id === id ? { ...s, title: renameTitle.trim() } : s)));
      setRenamingId(null);
      setRenameTitle('');
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('Failed to rename session:', e);
  show('Failed to rename session', { type: 'error' });
    }
  }

  async function handleEndSession() {
    try {
  await axiosClient.post('/api/interview/end-session', { userId: user?.id || userId });
    } catch {
      // ignore errors
    }
    setMessages([{ speaker: 'ai', text: 'New session started. Tell me about yourself.', timestamp: Date.now() }]);
    setFinalReport('');
    setFinalRubric(null);
  }

  async function runCode() {
    setCodeRunning(true);
    setCodeStdout('');
    setCodeStderr('');
    setCodeMeta('');
    try {
      const resp = await axiosClient.post('/api/interview/code-eval', {
        language: codeLang,
        code,
      });
      if (resp.data?.ok) {
        setCodeStdout(resp.data.stdout || '');
        setCodeStderr('');
        const tm = [];
        if (resp.data.time) tm.push(`time: ${resp.data.time}s`);
        if (resp.data.memory) tm.push(`mem: ${resp.data.memory}KB`);
        setCodeMeta(tm.join('  '));
      } else {
        setCodeStdout(resp.data.stdout || '');
        setCodeStderr(resp.data.error || 'Unknown error');
      }
    } catch (e) {
      setCodeStdout('');
      setCodeStderr(e.message);
    } finally {
      setCodeRunning(false);
    }
  }

  async function reviewCode() {
    setCodeReview('');
    setCodeReviewError('');
    setCodeReviewLoading(true);
    try {
  const resp = await axiosClient.post('/api/interview/code-review', { language: codeLang, code, context: 'technical-evaluation' });
      if (resp.data?.review) setCodeReview(resp.data.review);
      else throw new Error(resp.data?.error || 'No review produced');
    } catch (e) {
      setCodeReviewError(e.message || 'Failed to generate review');
    } finally {
      setCodeReviewLoading(false);
    }
  }

  async function evaluateCode() {
    setCodeEvalResult(null);
    setCodeEvaluating(true);
    try {
  const resp = await axiosClient.post('/api/interview/code-evaluate', { userId: user?.id || userId, language: codeLang, code });
      if (resp.data?.evaluation) setCodeEvalResult(resp.data.evaluation);
      else throw new Error(resp.data?.error || 'No evaluation');
    } catch (e) {
      setCodeEvalResult({ error: e.message || 'Evaluation failed' });
    } finally { setCodeEvaluating(false); }
  }

  return (
    <div className="flex flex-col h-[75vh]">
      <div className="flex-1 overflow-y-auto space-y-4 p-2 pr-1 custom-scroll">
        {messages.map((m, idx) => (
          <div key={`${m.timestamp}-${idx}`} className={`flex ${m.speaker === 'ai' ? 'justify-start' : 'justify-end'}`}>
            <div className="flex items-start gap-3 max-w-[85%]">
              {m.speaker === 'ai' && (
                <div className="shrink-0 w-9 h-9 rounded-full bg-indigo-600/80 flex items-center justify-center text-white shadow-md">
                  <BsRobot />
                </div>
              )}
              <div className={`${m.speaker === 'ai' ? 'bg-white/10 border border-white/10' : 'bg-indigo-600 text-white'} rounded-2xl px-4 py-3 shadow-md leading-relaxed`}> 
                {(m.text?.trim?.() || '').startsWith('```') ? (
                  (() => {
                    const txt = m.text.trim();
                    const firstLineEnd = txt.indexOf('\n');
                    const fence = txt.slice(0, firstLineEnd);
                    const lang = fence.replace(/```/, '').trim() || 'javascript';
                    const body = txt.slice(firstLineEnd + 1).replace(/\n```\s*$/, '');
                    return <CodeBlock language={lang} code={body} />;
                  })()
                ) : (
                  <div className="whitespace-pre-wrap">{m.text}</div>
                )}
                {!!m.timestamp && (
                  <div className="mt-1 text-[10px] opacity-70">
                    {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}
              </div>
              {m.speaker === 'user' && (
                <div className="shrink-0 w-9 h-9 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-indigo-300 shadow-md">
                  <BsPerson />
                </div>
              )}
            </div>
          </div>
        ))}

        {isTyping && (
          <div className="flex justify-start">
            <div className="flex items-center gap-2 bg-white/10 border border-white/10 rounded-2xl px-4 py-2 text-slate-200">
              <span className="inline-flex gap-1">
                <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce [animation-delay:-.2s]"></span>
                <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce"></span>
                <span className="w-2 h-2 bg-slate-300 rounded-full animate-bounce [animation-delay:.2s]"></span>
              </span>
              <span className="text-sm">Thinking…</span>
            </div>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      <div className="mt-2 p-2 md:p-3 rounded-xl bg-white/5 border border-white/10 backdrop-blur">
        <div className="flex flex-wrap gap-2 items-center mb-2 text-xs text-slate-300">
          <input
            className="bg-black/30 border border-white/10 rounded px-2 py-1 outline-none disabled:opacity-60"
            placeholder="User ID"
            value={user?.id || userId}
            onChange={(e) => { if(!user) setUserId(e.target.value); }}
            disabled={!!user}
          />
          <select
            className="bg-black/30 border border-white/10 rounded px-2 py-1 outline-none"
            value={interviewState.stage}
            onChange={(e) => setInterviewState({ ...interviewState, stage: e.target.value })}
          >
            <option value="behavioral">Behavioral</option>
            <option value="technical-question">Technical Question</option>
            <option value="technical-evaluation">Technical Evaluation</option>
          </select>
          <select
            className="bg-black/30 border border-white/10 rounded px-2 py-1 outline-none"
            value={interviewState.role}
            onChange={(e) => setInterviewState({ ...interviewState, role: e.target.value })}
          >
            <option>Software Engineer</option>
            <option>Frontend Engineer</option>
            <option>Backend Engineer</option>
            <option>Full-Stack Engineer</option>
            <option>Data Engineer</option>
          </select>
          <select
            className="bg-black/30 border border-white/10 rounded px-2 py-1 outline-none"
            value={interviewState.experience}
            onChange={(e) => setInterviewState({ ...interviewState, experience: e.target.value })}
          >
            <option>junior</option>
            <option>mid-level</option>
            <option>senior</option>
          </select>
          <select
            className="bg-black/30 border border-white/10 rounded px-2 py-1 outline-none"
            value={interviewState.difficulty}
            onChange={(e) => setInterviewState({ ...interviewState, difficulty: e.target.value })}
          >
            <option value="easy">easy</option>
            <option value="medium">medium</option>
            <option value="hard">hard</option>
          </select>
          <button
            className="ml-auto px-3 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-500"
            onClick={handleFinalize}
            title="Finalize Evaluation"
          >
            Finalize
          </button>
          <button
            className="px-3 py-1 rounded bg-white/10 border border-white/10 text-slate-200 hover:bg-white/20"
            onClick={handleEndSession}
            title="End Session"
          >
            New Session
          </button>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="ttsToggle" className="hidden md:flex items-center gap-2 mr-2 text-xs text-slate-300 select-none">
            <input id="ttsToggle" type="checkbox" className="accent-indigo-600" checked={ttsEnabled} onChange={(e) => setTtsEnabled(e.target.checked)} />
            <span>Speak replies</span>
          </label>
          <label htmlFor="streamToggle" className="hidden md:flex items-center gap-2 mr-2 text-xs text-slate-300 select-none">
            <input id="streamToggle" type="checkbox" className="accent-indigo-600" checked={useStreaming} onChange={(e) => setUseStreaming(e.target.checked)} />
            <span>Streaming</span>
          </label>
          <button className="hidden md:inline-flex px-2 py-1 rounded bg-white/10 border border-white/10 text-slate-200 hover:bg-white/20" onClick={() => { setSessionsOpen(true); loadSessions(); }}>
            Sessions
          </button>
          <div className="flex-1 flex items-center gap-2 bg-black/30 border border-white/10 rounded-lg px-2">
            <textarea
              rows={1}
              className="flex-1 resize-none bg-transparent outline-none text-slate-100 placeholder:text-slate-400 py-2"
              placeholder="Share your answer… (Shift+Enter for new line)"
              value={userInput}
              onChange={(e) => setUserInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
            />
            <button
              className={`p-2 rounded-md ${isRecording ? 'bg-red-600/80 text-white' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`}
              title={isRecording ? 'Stop recording' : 'Start recording'}
              onClick={toggleRecording}
            >
              {isRecording ? <FiMicOff /> : <FiMic />}
            </button>
            <button
              className="p-2 rounded-md bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
              onClick={handleSendMessage}
              disabled={!userInput.trim()}
              title="Send"
            >
              <FiSend />
            </button>
          </div>
        </div>
      </div>

      {interviewState.stage === 'technical-evaluation' && (
        <div className="mt-3 grid md:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-sm font-semibold text-indigo-300 mb-2">Code Runner (JavaScript)</div>
            <textarea
              className="w-full h-40 md:h-56 rounded-lg bg-black/40 border border-white/10 p-2 text-slate-100 font-mono text-sm"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <div className="mt-2 flex justify-end">
              <select className="mr-auto bg-black/30 border border-white/10 rounded px-2 py-1 text-slate-200" value={codeLang} onChange={(e)=>setCodeLang(e.target.value)}>
                <option value="javascript">JavaScript (local)</option>
                <option value="python">Python (Judge0)</option>
                <option value="java">Java (Judge0)</option>
              </select>
              <button
                className="px-3 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50"
                onClick={runCode}
                disabled={codeRunning}
              >
                {codeRunning ? 'Running…' : 'Run Code'}
              </button>
              <button
                className="ml-2 px-3 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                onClick={reviewCode}
                disabled={codeReviewLoading || !code.trim()}
                title="AI code review"
              >
                {codeReviewLoading ? 'Reviewing…' : 'Review Code'}
              </button>
              <button
                className="ml-2 px-3 py-1 rounded bg-amber-600 text-white hover:bg-amber-500 disabled:opacity-50"
                onClick={evaluateCode}
                disabled={codeEvaluating || !code.trim()}
                title="Evaluate solution"
              >
                {codeEvaluating ? 'Evaluating…' : 'Evaluate'}
              </button>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-sm font-semibold text-emerald-300 mb-2">Output</div>
            {codeMeta && <div className="mb-1 text-xs text-slate-300">{codeMeta}</div>}
            <pre className="w-full h-32 md:h-40 rounded-lg bg-black/40 border border-white/10 p-2 text-slate-100 overflow-auto text-sm whitespace-pre-wrap">{codeStdout || '(no output)'}</pre>
            {codeStderr && (
              <div className="mt-2">
                <div className="text-sm font-semibold text-rose-300 mb-1">Error</div>
                <pre className="w-full h-24 md:h-28 rounded-lg bg-black/40 border border-rose-500/40 p-2 text-rose-200 overflow-auto text-sm whitespace-pre-wrap">{codeStderr}</pre>
              </div>
            )}
            {(codeReview || codeReviewError) && (
              <div className="mt-3">
                <div className="text-sm font-semibold text-indigo-300 mb-1">AI Code Review</div>
                {codeReviewError && <div className="text-xs text-rose-400 mb-1">{codeReviewError}</div>}
                <div className="prose prose-invert max-w-none text-slate-100 text-sm whitespace-pre-wrap leading-relaxed border border-white/10 bg-black/30 rounded p-2">
                  {codeReview || 'No review.'}
                </div>
              </div>
            )}
            {codeEvalResult && (
              <div className="mt-3">
                <div className="text-sm font-semibold text-amber-300 mb-1">Solution Evaluation</div>
                <pre className="w-full max-h-60 overflow-auto text-xs bg-black/40 border border-amber-500/40 rounded p-2 whitespace-pre-wrap">{JSON.stringify(codeEvalResult, null, 2)}</pre>
              </div>
            )}
          </div>
        </div>
      )}

      {finalReport && (
        <div className="mt-3 p-3 rounded-xl bg-emerald-600/10 border border-emerald-500/30 text-slate-100">
          <div className="flex items-center justify-between mb-1">
            <div className="text-sm font-semibold text-emerald-300">Final Evaluation</div>
            <button
              className="text-xs px-2 py-0.5 rounded bg-emerald-600/70 hover:bg-emerald-600 text-white"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(finalReport);
                } catch {
                  // ignore clipboard errors
                }
              }}
            >
              Copy
            </button>
          </div>
          <div className="whitespace-pre-wrap text-sm">{finalReport}</div>
          <div className="mt-2 flex gap-2">
            <button
              className="text-xs px-2 py-1 rounded bg-white/10 border border-white/10"
              onClick={() => {
                const w = window.open('', '_blank');
                if (!w) return;
                const d = w.document;
                const head = d.createElement('head');
                const title = d.createElement('title');
                title.textContent = 'Interview Report';
                const style = d.createElement('style');
                style.textContent = 'body{font-family:ui-sans-serif,system-ui,Segoe UI,Roboto;white-space:pre-wrap;padding:16px;} pre{background:#0b1220;color:#e6e6e6;padding:12px;border-radius:8px;border:1px solid #2a3345;}';
                head.appendChild(title);
                head.appendChild(style);
                d.documentElement.appendChild(head);
                const body = d.createElement('body');
                const h2 = d.createElement('h2');
                h2.textContent = 'Final Evaluation';
                const div = d.createElement('div');
                div.textContent = finalReport;
                body.appendChild(h2);
                body.appendChild(div);
                if (finalRubric) {
                  const h3 = d.createElement('h3');
                  h3.textContent = 'Rubric';
                  const pre = d.createElement('pre');
                  pre.textContent = JSON.stringify(finalRubric, null, 2);
                  body.appendChild(h3);
                  body.appendChild(pre);
                }
                d.documentElement.appendChild(body);
                w.focus();
                w.print();
              }}
            >
              Export PDF
            </button>
          </div>
          {finalRubric && (
            <div className="mt-2 text-xs text-slate-200 grid grid-cols-2 md:grid-cols-4 gap-2">
              {Object.entries(finalRubric).map(([k,v]) => (
                <div key={k} className="bg-white/5 border border-white/10 rounded p-2">
                  <div className="uppercase tracking-wide text-slate-400">{k}</div>
                  <div className="font-semibold text-slate-100">{typeof v === 'number' ? `${v}/5` : String(v)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sessionsOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex">
          <div className="ml-auto w-full max-w-md h-full bg-slate-900 border-l border-white/10 p-3 flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <div className="text-sm font-semibold">Sessions ({sessions.length})</div>
              <button className="ml-auto px-2 py-1 rounded bg-white/10 border border-white/10" onClick={() => setSessionsOpen(false)}>Close</button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {sessions.map((s) => (
                <div key={s._id} className="rounded-lg bg-white/5 border border-white/10 p-2">
                  {renamingId === s._id ? (
                    <div className="flex items-center gap-2">
                      <input className="flex-1 px-2 py-1 bg-black/30 border border-white/10 rounded" value={renameTitle} onChange={(e)=>setRenameTitle(e.target.value)} placeholder="Session title" />
                      <button className="px-2 py-1 rounded bg-emerald-600 text-white" onClick={() => renameSessionById(s._id)}>Save</button>
                      <button className="px-2 py-1 rounded bg-white/10 border border-white/10" onClick={() => { setRenamingId(null); setRenameTitle(''); }}>Cancel</button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <div className="text-slate-100 text-sm font-medium">{s.title || 'Untitled session'}</div>
                        <div className="text-xs text-slate-400">{new Date(s.createdAt).toLocaleString()}</div>
                        {s.finalReport && <div className="text-xs text-emerald-300 mt-1">Finalized</div>}
                      </div>
                      <button className="px-2 py-1 rounded bg-indigo-600 text-white" onClick={() => resumeSession(s._id)}>Open</button>
                      <button className="px-2 py-1 rounded bg-white/10 border border-white/10" onClick={() => { setRenamingId(s._id); setRenameTitle(s.title || ''); }}>Rename</button>
                      <button className="px-2 py-1 rounded bg-rose-600 text-white" onClick={() => deleteSessionById(s._id)}>Delete</button>
                    </div>
                  )}
                </div>
              ))}
              {!sessions.length && (
                <div className="text-sm text-slate-300">No sessions yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

  {/* toasts rendered globally via ToastProvider */}
      <div className="mt-3 text-[10px] text-center text-slate-500">
        Built by <span className="text-slate-300">Siddesh Hulagur</span>
        {useAuth()?.user?.isOwner && (
          <span className="ml-1 inline-block px-1.5 py-0.5 rounded bg-indigo-600/70 text-white">Owner</span>
        )}
      </div>
    </div>
  );
}
