import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiChevronDown } from 'react-icons/fi';
import CodeBlock from "./CodeBlock.jsx";
import { usePersistentUserId } from "../hooks/usePersistentUserId";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "./ToastProvider.jsx";
import { withBase } from '../utils/apiClient.js';

// Simple feature detection for Web Speech APIs
function getSpeechRecognition() {
  const w = window;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function speak(text, { rate = 1, pitch = 1, voice = null } = {}) {
  try {
    if (!("speechSynthesis" in window)) return null;
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.pitch = pitch;
    if (voice) utter.voice = voice;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utter);
    return utter;
  } catch {
    return null;
  }
}

export default function VideoInterview() {
  const { show } = useToast();
  const videoRef = useRef(null);
  const recognitionRef = useRef(null);
  const abortControllerRef = useRef(null);
  const recorderRef = useRef(null);

  const [hasMic, setHasMic] = useState(false);
  const [hasCam, setHasCam] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [messages, setMessages] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [derivedPhase, setDerivedPhase] = useState('');
  const [derivedObjective, setDerivedObjective] = useState('');
  const [userId, setUserId] = usePersistentUserId("demo-user");
  const [interviewState, setInterviewState] = useState({
    stage: "behavioral",
    role: "Software Engineer",
    experience: "mid-level",
    difficulty: "medium",
  });
  const [recording, setRecording] = useState(false);
  const [recordedUrl, setRecordedUrl] = useState("");
  const [recordedSize, setRecordedSize] = useState(0);
  const [finalizing, setFinalizing] = useState(false);
  const [finalReport, setFinalReport] = useState("");
  const [finalRubric, setFinalRubric] = useState(null);
  // Code runner state (parity with Chat mode)
  const [code, setCode] = useState(
    '// Write code here.\nfunction greet(name){ return `Hello, ${name}` }\nconsole.log(greet("world"));',
  );
  const [codeLang, setCodeLang] = useState("javascript");
  const [codeStdout, setCodeStdout] = useState("");
  const [codeStderr, setCodeStderr] = useState("");
  const [codeMeta, setCodeMeta] = useState("");
  const [codeRunning, setCodeRunning] = useState(false);
  const [codeReview, setCodeReview] = useState("");
  const [codeReviewLoading, setCodeReviewLoading] = useState(false);
  const [codeReviewError, setCodeReviewError] = useState("");
  const [codeEvalResult, setCodeEvalResult] = useState(null);
  const [codeEvaluating, setCodeEvaluating] = useState(false);
  // Feature toggles (parity with Chat screen)
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [useStreaming, setUseStreaming] = useState(true);

  // Session management (borrowed from Chat screen for parity)
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [renamingId, setRenamingId] = useState(null);
  const [renameTitle, setRenameTitle] = useState("");
  const { user } = useAuth() || {};

  const srAvailable = useMemo(() => Boolean(getSpeechRecognition()), []);
  const ttsAvailable = useMemo(() => "speechSynthesis" in window, []);

  // Setup camera/mic
  useEffect(() => {
    let active = true;
  const vidElInitial = videoRef.current; // capture for cleanup
  async function init() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        if (!active) return;
        const hasVideo = stream.getVideoTracks().length > 0;
        const hasAudio = stream.getAudioTracks().length > 0;
        setHasCam(hasVideo);
        setHasMic(hasAudio);
        if (videoRef.current) videoRef.current.srcObject = stream;
      } catch (e) {
        // Permissions denied or device missing
        console.warn("Camera/Mic unavailable:", e?.message || e);
        show("Camera/Mic unavailable or permission denied", { type: "error" });
        setHasCam(false);
        setHasMic(false);
      }
    }
    init();
    return () => {
      active = false;
  const stream = vidElInitial?.srcObject;
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
  if (vidElInitial) {
        vidElInitial.srcObject = null;
      }
      const rec = recognitionRef.current;
      if (rec && typeof rec.stop === 'function') {
        // Attempt to stop recognition; ignore failures
        rec.stop();
      }
      if (abortControllerRef.current) abortControllerRef.current.abort();
      try {
        recorderRef.current?.stop();
      } catch (e) {
        if (process.env.NODE_ENV !== 'production') {
          console.debug('recorder stop ignore', e);
        }
      }
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    };
  }, [show]);

  // Removed separate newSession (random userId) for clarity; use single reset path below.

  async function endSession() {
    try {
      await fetch(withBase("/api/interview/end-session"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ userId }),
      });
  } catch (e) { if (process.env.NODE_ENV !== 'production') console.debug('endSession ignore', e); }
    setMessages([]);
    setFinalReport("");
    setFinalRubric(null);
  }

  async function loadSessions() {
    try {
      const res = await fetch(
        withBase(`/api/interview/sessions?userId=${encodeURIComponent(userId)}`),
        { credentials: 'include' }
      );
      const data = await res.json();
      setSessions(data.sessions || []);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn("Failed to load sessions", e);
      show("Failed to load sessions", { type: "error" });
    }
  }

  async function resumeSession(id) {
    try {
  const res = await fetch(withBase(`/api/interview/sessions/${id}`), { credentials: 'include' });
      const data = await res.json();
      const session = data.session;
      if (!session) return;
      setMessages(
        (session.conversationLog || []).map((m) => ({
          id: crypto.randomUUID(),
          speaker: m.speaker,
          text: m.text,
          timestamp: new Date(m.timestamp).getTime(),
        })),
      );
      setInterviewState(session.interviewState || interviewState);
      setFinalReport(session.finalReport || "");
      setFinalRubric(null);
      setSessionsOpen(false);
    } catch (e) {
      console.warn("Failed to resume session", e);
      show("Failed to open session", { type: "error" });
    }
  }

  async function deleteSessionById(id) {
    try {
  await fetch(withBase(`/api/interview/sessions/${id}`), { method: "DELETE", credentials: 'include' });
      setSessions((prev) => prev.filter((s) => s._id !== id));
    } catch (e) {
      console.warn("Failed to delete session", e);
      show("Failed to delete session", { type: "error" });
    }
  }

  async function renameSessionById(id) {
    if (!renameTitle.trim()) return;
    try {
      await fetch(withBase(`/api/interview/sessions/${id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ title: renameTitle.trim() }),
      });
      setSessions((prev) =>
        prev.map((s) =>
          s._id === id ? { ...s, title: renameTitle.trim() } : s,
        ),
      );
      setRenamingId(null);
      setRenameTitle("");
    } catch (e) {
      console.warn("Failed to rename session", e);
      show("Failed to rename session", { type: "error" });
    }
  }

  function toggleMic() {
    const stream = videoRef.current?.srcObject;
    if (!stream) return;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !t.enabled;
    });
    setMicMuted((prev) => !prev);
  }

  function startRecording() {
    if (recording || !hasCam) return;
    const stream = videoRef.current?.srcObject;
    if (!stream) return;
    try {
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : "video/webm;codecs=vp8,opus";
      const rec = new MediaRecorder(stream, {
        mimeType: mime,
        bitsPerSecond: 1_200_000,
      });
      const chunks = [];
      rec.ondataavailable = (e) => {
        if (e?.data?.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType });
        const url = URL.createObjectURL(blob);
        setRecordedUrl((old) => {
          if (old) {
            URL.revokeObjectURL(old);
          }
          return url;
        });
        setRecordedSize(blob.size);
      };
  rec.start(500);
      recorderRef.current = rec;
      setRecording(true);
    } catch (e) {
      console.error("Failed to start recording:", e);
      show("Failed to start recording", { type: "error" });
    }
  }

  function stopRecording() {
  try { recorderRef.current?.stop(); } catch (e) { if (process.env.NODE_ENV !== 'production') console.debug('recorder stop ignore', e); }
    setRecording(false);
  }

  function resetRecording() {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedUrl("");
    setRecordedSize(0);
  }

  function beginListening() {
    if (!srAvailable || isListening) return;
    const SR = getSpeechRecognition();
    const rec = new SR();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => setIsListening(true);
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    rec.onresult = (evt) => {
      let interim = "";
      let finalText = "";
      for (let i = evt.resultIndex; i < evt.results.length; i++) {
        const res = evt.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      setTranscript(interim || finalText);
      if (finalText.trim()) {
        sendToAI(finalText.trim());
        setTranscript("");
      }
    };
    recognitionRef.current = rec;
  try { rec.start(); } catch (e) { if (process.env.NODE_ENV !== 'production') console.debug('recognition start ignore', e); }
  }

  function stopListening() {
  try { recognitionRef.current?.stop(); } catch (e) { if (process.env.NODE_ENV !== 'production') console.debug('recognition stop ignore', e); }
  }

  function buildPayload(text){
    const effectiveUserId = user?.id || userId;
    return {
      userInput: text,
      conversationHistory: messages.map(m=>({speaker:m.speaker,text:m.text})),
      interviewState,
      userId: effectiveUserId,
    };
  }
  function pushUserMessage(text){
    const userMsg={id:crypto.randomUUID(),speaker:'user',text,timestamp:Date.now()};
    setMessages(prev=>[...prev,userMsg]);
  }
  function ttsSpeak(aiText){
    if (!(ttsAvailable && ttsEnabled && aiText)) return;
    setIsSpeaking(true);
    const utter = speak(aiText,{rate:1,pitch:1});
    if (utter) utter.onend=()=>setIsSpeaking(false); else setIsSpeaking(false);
  }
  async function nonStreamingRequest(payload){
    setStreaming(true);
    try {
  const res=await fetch(withBase('/api/interview/converse'),{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify(payload)});
      const data=await res.json();
      if(!res.ok){
        if(res.status===429) {
          show(data?.error||'Rate limited',{type:'error'});
          return;
        }
        throw new Error(data?.error||'Request failed');
      }
      const aiText=data.text||'No response.';
      setMessages(prev=>[...prev,{id:crypto.randomUUID(),speaker:'ai',text:aiText,timestamp:Date.now()}]);
      // Pull enriched interview state (phase/objective) from active session (if userId present)
      fetchActiveState();
      ttsSpeak(aiText);
    } catch(e){
      console.warn('Conversation error',e);
      show('Error getting response',{type:'error'});
    } finally { setStreaming(false); }
  }
  async function streamingRequest(payload){
    setStreaming(true);
    let aiText='';
    const controller=new AbortController();
    abortControllerRef.current=controller;
    try {
  const res=await fetch(withBase('/api/interview/converse-stream'),{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify(payload),signal:controller.signal});
      if(!res.ok||!res.body) {
        if(res.status===429){
          show('Too many rapid requests. Slow down.',{type:'error'});
          setStreaming(false);
          return;
        }
        throw new Error('Stream failed');
      }
      const reader=res.body.getReader();
      const decoder=new TextDecoder('utf-8');
      let aiMsgId=null; let done=false;
      while(!done){
        const {value,done:rd}=await reader.read(); done=rd; if(done) break;
        const chunk=decoder.decode(value,{stream:true}); aiText+=chunk;
        setMessages(prev=>{const copy=[...prev]; if(!aiMsgId){aiMsgId=crypto.randomUUID(); copy.push({id:aiMsgId,speaker:'ai',text:chunk,timestamp:Date.now()});} else {const idx=copy.findIndex(m=>m.id===aiMsgId); if(idx!==-1) copy[idx]={...copy[idx],text:copy[idx].text+chunk};} return copy;});
      }
    } catch(e){
      console.error('Streaming error:',e); aiText=aiText||'[Error receiving response]'; show('Streaming error: failed to receive response',{type:'error'});
    } finally { setStreaming(false); }
    // After stream completion fetch latest derived state
    fetchActiveState();
    ttsSpeak(aiText);
  }
  async function sendToAI(text){
    pushUserMessage(text);
    const payload=buildPayload(text);
    if(useStreaming) return streamingRequest(payload);
    return nonStreamingRequest(payload);
  }

  async function fetchActiveState(){
    try {
      const effectiveUserId = user?.id || userId;
      if(!effectiveUserId) return;
      const res = await fetch(withBase(`/api/interview/active?userId=${encodeURIComponent(effectiveUserId)}`),{credentials:'include'});
      if(!res.ok) return; // Silent ignore
      const data = await res.json();
      if(data?.interviewState){
        setDerivedPhase(data.interviewState.phase||'');
        setDerivedObjective(data.interviewState.objective||'');
      }
    } catch(e){ /* ignore */ }
  }

  async function finalizeInterview() {
    setFinalizing(true);
    setFinalReport("");
    setFinalRubric(null);
    try {
      const res = await fetch(withBase("/api/interview/finalize"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ userId: user?.id || userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Failed to finalize");
      setFinalReport(data.finalReport || "");
      setFinalRubric(data.rubric || null);
      show("Final evaluation generated", { type: "success", duration: 2000 });
    } catch (e) {
      setFinalReport(`Error: ${e.message}`);
      setFinalRubric(null);
      show(`Failed to finalize: ${e.message}`, { type: "error" });
    } finally {
      setFinalizing(false);
    }
  }

  async function runCode() {
    setCodeRunning(true);
    setCodeStdout("");
    setCodeStderr("");
    setCodeMeta("");
    try {
      const res = await fetch(withBase("/api/interview/code-eval"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: 'include',
        body: JSON.stringify({ language: codeLang, code }),
      });
      const data = await res.json();
      if (data?.ok) {
        setCodeStdout(data.stdout || "");
        const timings = [];
        if (data.time) timings.push(`time: ${data.time}s`);
        if (data.memory) timings.push(`mem: ${data.memory}KB`);
        setCodeMeta(timings.join("  "));
        setCodeStderr("");
      } else {
        setCodeStdout(data.stdout || "");
        setCodeStderr(data.error || "Unknown error");
      }
    } catch (e) {
      setCodeStdout("");
      setCodeStderr(e.message);
    } finally {
      setCodeRunning(false);
    }
  }

  async function reviewCode() {
    setCodeReview("");
    setCodeReviewError("");
    setCodeReviewLoading(true);
    try {
      const res = await fetch(withBase('/api/interview/code-review'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ language: codeLang, code, context: 'technical-evaluation' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to review');
      if (data.review) setCodeReview(data.review);
      else throw new Error('No review produced');
    } catch (e) {
      setCodeReviewError(e.message || 'Review failed');
    } finally {
      setCodeReviewLoading(false);
    }
  }
  async function evaluateCode(){
    setCodeEvalResult(null);
    setCodeEvaluating(true);
    try {
  const res = await fetch(withBase('/api/interview/code-evaluate'),{method:'POST',headers:{'Content-Type':'application/json'},credentials:'include',body:JSON.stringify({ userId: user?.id || userId, language: codeLang, code })});
      const data = await res.json();
      if(!res.ok) throw new Error(data?.error||'Failed');
      if(data.evaluation) setCodeEvalResult(data.evaluation); else throw new Error('No evaluation');
    } catch(e){
      setCodeEvalResult({ error: e.message });
    } finally { setCodeEvaluating(false); }
  }

  let micStatus = "";
  if (!srAvailable) micStatus = "Speech recognition not supported";
  else if (hasMic) micStatus = "Mic ready";
  else micStatus = "Mic permission needed";

  return (
    <div className="space-y-4">
      {/* Top: Video panes */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="relative aspect-video rounded-xl overflow-hidden bg-black/40 border border-white/10">
          {/* User video */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={micMuted}
            className="w-full h-full object-cover"
          >
            <track kind="captions" />
          </video>
          {!hasCam && (
            <div className="absolute inset-0 flex items-center justify-center text-slate-300 text-sm">
              Camera permission needed
            </div>
          )}
          <div className="absolute left-3 top-3 text-xs px-2 py-1 rounded bg-white/10">
            You
          </div>
        </div>

        <div className="relative aspect-video rounded-xl overflow-hidden bg-gradient-to-br from-indigo-900/60 to-purple-900/40 border border-white/10 flex items-center justify-center">
          {/* AI avatar */}
          <div className="relative">
            <div
              className={`w-28 h-28 rounded-full bg-white/10 border border-white/20 flex items-center justify-center ${isSpeaking ? "animate-pulse" : ""}`}
            >
              <span className="text-slate-200">AI</span>
            </div>
            {isSpeaking && (
              <div className="absolute -inset-2 rounded-full border border-indigo-400/40 animate-ping" />
            )}
          </div>
          <div className="absolute left-3 top-3 text-xs px-2 py-1 rounded bg-white/10">
            Interviewer
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={beginListening}
          disabled={!srAvailable || isListening}
          className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50"
        >
          {isListening ? "Listening…" : "Start Talking"}
        </button>
        <button
          onClick={stopListening}
          className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600"
        >
          Stop
        </button>
        <button
          onClick={toggleMic}
          className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600"
        >
          {micMuted ? "Unmute Mic" : "Mute Mic"}
        </button>
        <div className="mx-2 h-6 w-px bg-white/10" />
        {!recording ? (
          <button
            onClick={startRecording}
            disabled={!hasCam}
            className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50"
          >
            Start Recording
          </button>
        ) : (
          <button
            onClick={stopRecording}
            className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500"
          >
            Stop Recording
          </button>
        )}
        {recordedUrl && (
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <a
              href={recordedUrl}
              download={`interview-${new Date().toISOString().replace(/[:.]/g, "-")}.webm`}
              className="px-2 py-1 rounded bg-white/10 border border-white/10"
            >
              Download ({Math.round(recordedSize / 1024)} KB)
            </a>
            <button
              onClick={resetRecording}
              className="px-2 py-1 rounded bg-white/5 border border-white/10"
            >
              Reset
            </button>
          </div>
        )}
        <div className="text-xs text-slate-300 ml-auto">{micStatus}</div>
      </div>

      {/* Transcript typing indicator */}
      {transcript && (
        <div className="text-sm text-slate-300">You: {transcript}</div>
      )}

      {/* Conversation feed */}
      <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex ${m.speaker === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`${m.speaker === "user" ? "bg-indigo-600" : "bg-white/10"} px-3 py-2 rounded-2xl max-w-[85%] whitespace-pre-wrap leading-relaxed`}
            >
              {(m.text?.trim?.() || "").startsWith("```")
                ? (() => {
                    const txt = m.text.trim();
                    const firstLineEnd = txt.indexOf("\n");
                    const fence = txt.slice(0, firstLineEnd);
                    const lang =
                      fence.replace(/```/, "").trim() || "javascript";
                    const body = txt
                      .slice(firstLineEnd + 1)
                      .replace(/\n```\s*$/, "");
                    return <CodeBlock language={lang} code={body} />;
                  })()
                : m.text}
            </div>
          </div>
        ))}
        {streaming && (
          <div className="text-xs text-slate-400" aria-live="polite">
            AI is typing…
          </div>
        )}
      </div>

      {/* Manual prompt input */}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = e.currentTarget.elements.usertext.value.trim();
          if (text) {
            sendToAI(text);
            e.currentTarget.reset();
          }
        }}
      >
        <label htmlFor="usertext" className="sr-only">
          Message
        </label>
        <input
          id="usertext"
          name="usertext"
          type="text"
          placeholder="Type a message…"
          className="flex-1 px-3 py-2 rounded-lg bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          disabled={streaming}
        />
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50"
          disabled={streaming}
        >
          {streaming ? 'Waiting…' : 'Send'}
        </button>
      </form>
      <div className="flex items-center gap-4 text-xs text-slate-300">
        <label className="inline-flex items-center gap-1 select-none">
          <input
            type="checkbox"
            className="accent-indigo-600"
            checked={ttsEnabled}
            onChange={(e) => setTtsEnabled(e.target.checked)}
          />
          <span>Speak replies</span>
        </label>
        <label className="inline-flex items-center gap-1 select-none">
          <input
            type="checkbox"
            className="accent-indigo-600"
            checked={useStreaming}
            onChange={(e) => setUseStreaming(e.target.checked)}
          />
          <span>Streaming</span>
        </label>
        <button
          type="button"
          onClick={() => {
            setSessionsOpen(true);
            loadSessions();
          }}
          className="ml-auto px-2 py-1 rounded bg-white/5 border border-white/10 hover:bg-white/10"
        >
          Sessions
        </button>
  {/* Removed duplicate New Session button; single control kept near user ID section below */}
      </div>

      {/* Interview context */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <div>
          <label htmlFor="stage" className="block text-slate-300 mb-1">Stage</label>
          <div className="relative">
            <select
              id="stage"
              value={interviewState.stage}
              onChange={(e) => setInterviewState((s) => ({ ...s, stage: e.target.value }))}
              className="w-full pr-8 px-2 py-2 bg-black/40 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
            >
              <option value="behavioral">Behavioral</option>
              <option value="technical-question">Technical Q&amp;A</option>
              <option value="technical-evaluation">Technical Evaluation</option>
            </select>
            <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
        <div>
          <label className="block text-slate-300 mb-1">Derived Phase</label>
          <div className="px-2 py-2 rounded-lg bg-black/40 border border-white/10 text-xs min-h-[40px] flex items-center">
            {derivedPhase || '—'}
          </div>
        </div>
        <div className="col-span-2 md:col-span-1">
          <label className="block text-slate-300 mb-1">Phase Objective</label>
            <div className="px-2 py-2 rounded-lg bg-black/40 border border-white/10 text-[11px] leading-snug max-h-16 overflow-y-auto">
              {derivedObjective || '—'}
            </div>
        </div>
        <div>
          <label htmlFor="role" className="block text-slate-300 mb-1">Role</label>
          <div className="relative">
            <select
              id="role"
              value={interviewState.role}
              onChange={(e) => setInterviewState((s) => ({ ...s, role: e.target.value }))}
              className="w-full pr-8 px-2 py-2 bg-black/40 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
            >
              <option>Software Engineer</option>
              <option>Frontend Engineer</option>
              <option>Backend Engineer</option>
              <option>Full-Stack Engineer</option>
              <option>Data Engineer</option>
            </select>
            <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
        <div>
          <label htmlFor="experience" className="block text-slate-300 mb-1">Experience</label>
          <div className="relative">
            <select
              id="experience"
              value={interviewState.experience}
              onChange={(e) => setInterviewState((s) => ({ ...s, experience: e.target.value }))}
              className="w-full pr-8 px-2 py-2 bg-black/40 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
            >
              <option>junior</option>
              <option>mid-level</option>
              <option>senior</option>
            </select>
            <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
        <div>
          <label htmlFor="difficulty" className="block text-slate-300 mb-1">Difficulty</label>
          <div className="relative">
            <select
              id="difficulty"
              value={interviewState.difficulty}
              onChange={(e) => setInterviewState((s) => ({ ...s, difficulty: e.target.value }))}
              className="w-full pr-8 px-2 py-2 bg-black/40 border border-white/10 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
            <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={finalizeInterview}
          disabled={finalizing}
          className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50"
        >
          {finalizing ? "Finalizing…" : "Finalize Interview"}
        </button>
        {derivedPhase && (
          <div className="text-xs px-2 py-1 rounded bg-white/5 border border-white/10 text-slate-300">
            Phase: {derivedPhase}
          </div>
        )}
        {finalReport && (
          <button
            onClick={() => {
              navigator.clipboard?.writeText(finalReport).catch(() => {});
            }}
            className="px-3 py-2 rounded-lg bg-white/5 border border-white/10"
          >
            Copy Report
          </button>
        )}
        <div className="ml-auto flex items-center gap-2 text-xs text-slate-300">
          <label htmlFor="vidUser" className="sr-only">
            User ID
          </label>
          <input
            id="vidUser"
            value={user?.id || userId}
            onChange={(e) => { if(!user) setUserId(e.target.value); }}
            disabled={!!user}
            className="px-2 py-1 rounded bg-white/5 border border-white/10 disabled:opacity-60"
            placeholder="User ID"
          />
          <button
            onClick={endSession}
            className="px-2 py-1 rounded bg-white/5 border border-white/10"
          >
            New Session
          </button>
        </div>
      </div>

      {(finalReport || finalRubric) && (
        <div className="space-y-3 p-3 rounded-xl bg-white/5 border border-white/10">
          {finalReport && (
            <div>
              <h3 className="text-sm font-semibold mb-1">Final Evaluation</h3>
              <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                {finalReport}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  className="text-xs px-2 py-1 rounded bg-white/10 border border-white/10"
                  onClick={() => {
                    const w = window.open("", "_blank");
                    if (!w) return;
                    const d = w.document;
                    const head = d.createElement("head");
                    const title = d.createElement("title");
                    title.textContent = "Interview Report";
                    const style = d.createElement("style");
                    style.textContent =
                      "body{font-family:ui-sans-serif,system-ui,Segoe UI,Roboto;white-space:pre-wrap;padding:16px;} pre{background:#0b1220;color:#e6e6e6;padding:12px;border-radius:8px;border:1px solid #2a3345;}";
                    head.appendChild(title);
                    head.appendChild(style);
                    d.documentElement.appendChild(head);
                    const body = d.createElement("body");
                    const h2 = d.createElement("h2");
                    h2.textContent = "Final Evaluation";
                    const div = d.createElement("div");
                    div.textContent = finalReport;
                    body.appendChild(h2);
                    body.appendChild(div);
                    if (finalRubric) {
                      const h3 = d.createElement("h3");
                      h3.textContent = "Rubric";
                      const pre = d.createElement("pre");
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
            </div>
          )}
          {finalRubric && (
            <div>
              <h3 className="text-sm font-semibold mb-2">Rubric</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                {Object.entries(finalRubric).map(([k, v]) => (
                  <div key={k} className="px-2 py-2 rounded-lg bg-white/10">
                    <div className="text-xs text-slate-300">{k}</div>
                    <div className="font-semibold">
                      {typeof v === "object" ? JSON.stringify(v) : String(v)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Code runner appears only during technical evaluation stage */}
      {interviewState.stage === "technical-evaluation" && (
        <div className="mt-6 grid md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-sm font-semibold text-indigo-300">
                Code Runner
              </h3>
              <div className="relative ml-auto">
                <select
                  value={codeLang}
                  onChange={(e) => setCodeLang(e.target.value)}
                  className="bg-black/40 border border-white/10 rounded pr-7 pl-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 appearance-none"
                >
                  <option value="javascript">JavaScript (local)</option>
                  <option value="python">Python (Judge0)</option>
                  <option value="java">Java (Judge0)</option>
                </select>
                <FiChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" />
              </div>
            </div>
            <textarea
              className="w-full h-48 md:h-60 rounded-lg bg-black/40 border border-white/10 p-2 text-slate-100 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            <div className="mt-3 flex justify-end">
              <button
                onClick={runCode}
                disabled={codeRunning}
                className="px-4 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-sm font-medium"
              >
                {codeRunning ? "Running…" : "Run Code"}
              </button>
              <button
                onClick={reviewCode}
                disabled={codeReviewLoading || !code.trim()}
                className="ml-2 px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-medium"
              >
                {codeReviewLoading ? 'Reviewing…' : 'Review Code'}
              </button>
              <button
                onClick={evaluateCode}
                disabled={codeEvaluating || !code.trim()}
                className="ml-2 px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-sm font-medium"
              >
                {codeEvaluating ? 'Evaluating…' : 'Evaluate'}
              </button>
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white/5 border border-white/10">
            <h3 className="text-sm font-semibold text-emerald-300 mb-2">
              Output
            </h3>
            {codeMeta && (
              <div className="mb-1 text-[11px] text-slate-300">{codeMeta}</div>
            )}
            <pre className="w-full h-32 md:h-40 rounded-lg bg-black/40 border border-white/10 p-2 text-slate-100 overflow-auto text-xs whitespace-pre-wrap">
              {codeStdout || "(no output)"}
            </pre>
            {codeStderr && (
              <div className="mt-3">
                <h4 className="text-sm font-semibold text-rose-300 mb-1">
                  Error
                </h4>
                <pre className="w-full h-24 md:h-28 rounded-lg bg-black/40 border border-rose-500/40 p-2 text-rose-200 overflow-auto text-xs whitespace-pre-wrap">
                  {codeStderr}
                </pre>
              </div>
            )}
            {(codeReview || codeReviewError) && (
              <div className="mt-4">
                <h4 className="text-sm font-semibold text-indigo-300 mb-1">AI Code Review</h4>
                {codeReviewError && <div className="text-[11px] text-rose-400 mb-1">{codeReviewError}</div>}
                <div className="prose prose-invert max-w-none text-slate-100 text-xs whitespace-pre-wrap leading-relaxed border border-white/10 bg-black/30 rounded p-2">
                  {codeReview || 'No review.'}
                </div>
              </div>
            )}
            {codeEvalResult && (
              <div className="mt-4">
                <h4 className="text-sm font-semibold text-amber-300 mb-1">Solution Evaluation</h4>
                <pre className="w-full max-h-48 overflow-auto text-[11px] bg-black/40 border border-amber-500/40 rounded p-2 whitespace-pre-wrap">{JSON.stringify(codeEvalResult,null,2)}</pre>
              </div>
            )}
          </div>
        </div>
      )}

      {sessionsOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex">
          <div className="ml-auto w-full max-w-md h-full bg-slate-900 border-l border-white/10 p-3 flex flex-col">
            <div className="flex items-center gap-2 mb-2">
              <div className="text-sm font-semibold">
                Sessions ({sessions.length})
              </div>
              <button
                className="ml-auto px-2 py-1 rounded bg-white/10 border border-white/10"
                onClick={() => setSessionsOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {sessions.map((s) => (
                <div
                  key={s._id}
                  className="rounded-lg bg-white/5 border border-white/10 p-2"
                >
                  {renamingId === s._id ? (
                    <div className="flex items-center gap-2">
                      <input
                        className="flex-1 px-2 py-1 bg-black/30 border border-white/10 rounded"
                        value={renameTitle}
                        onChange={(e) => setRenameTitle(e.target.value)}
                        placeholder="Session title"
                      />
                      <button
                        className="px-2 py-1 rounded bg-emerald-600 text-white"
                        onClick={() => renameSessionById(s._id)}
                      >
                        Save
                      </button>
                      <button
                        className="px-2 py-1 rounded bg-white/10 border border-white/10"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameTitle("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <div className="text-slate-100 text-sm font-medium">
                          {s.title || "Untitled session"}
                        </div>
                        <div className="text-xs text-slate-400">
                          {new Date(s.createdAt).toLocaleString()}
                        </div>
                        {s.finalReport && (
                          <div className="text-xs text-emerald-300 mt-1">
                            Finalized
                          </div>
                        )}
                      </div>
                      <button
                        className="px-2 py-1 rounded bg-indigo-600 text-white"
                        onClick={() => resumeSession(s._id)}
                      >
                        Open
                      </button>
                      <button
                        className="px-2 py-1 rounded bg-white/10 border border-white/10"
                        onClick={() => {
                          setRenamingId(s._id);
                          setRenameTitle(s.title || "");
                        }}
                      >
                        Rename
                      </button>
                      <button
                        className="px-2 py-1 rounded bg-rose-600 text-white"
                        onClick={() => deleteSessionById(s._id)}
                      >
                        Delete
                      </button>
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
    </div>
  );
}
