import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Link, Navigate } from 'react-router-dom';
import InterviewScreen from './components/InterviewScreen.jsx';
import VideoInterview from './components/VideoInterview.jsx';
import './index.css';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';

function UserBadge(){
  const { user, logout } = useAuth() || {};
  if(!user) return (
    <div className="flex gap-2 text-xs">
      <Link to="/login" className="px-2 py-1 rounded bg-white/5 border border-white/10 hover:bg-white/10">Login</Link>
      <Link to="/register" className="px-2 py-1 rounded bg-indigo-600 border border-indigo-500 hover:bg-indigo-500">Register</Link>
    </div>
  );
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="px-2 py-1 rounded bg-white/5 border border-white/10" title={user.email}>{user.name || user.email}</span>
      <button onClick={logout} className="px-2 py-1 rounded bg-white/5 border border-white/10 hover:bg-white/10">Logout</button>
    </div>
  );
}

function Shell(){
  const [mode, setMode] = useState('chat');
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-950 via-slate-950 to-black text-slate-100">
      <div className="absolute inset-0 pointer-events-none [background:radial-gradient(60rem_60rem_at_120%_-10%,rgba(99,102,241,0.15),transparent_60%),radial-gradient(50rem_50rem_at_-10%_110%,rgba(168,85,247,0.12),transparent_60%)]" />
      <header className="px-6 pt-8 pb-2">
        <div className="max-w-4xl mx-auto">
          <div className="backdrop-blur supports-[backdrop-filter]:bg-white/5 bg-white/0 border border-white/10 rounded-2xl shadow-2xl px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-6">
              <Link to="/" className="text-xl md:text-2xl font-semibold tracking-tight">AI Interviewer</Link>
              <nav className="flex gap-2 text-sm items-center">
                <button onClick={() => setMode('chat')} className={`px-3 py-1.5 rounded-lg border ${mode === 'chat' ? 'bg-indigo-600 border-indigo-500' : 'bg-white/5 border-white/10'}`}>Chat</button>
                <button onClick={() => setMode('video')} className={`px-3 py-1.5 rounded-lg border ${mode === 'video' ? 'bg-indigo-600 border-indigo-500' : 'bg-white/5 border-white/10'}`}>Video</button>
                <button onClick={() => setHelpOpen(true)} className="px-3 py-1.5 rounded-lg border bg-white/5 border-white/10">Help</button>
              </nav>
            </div>
            <UserBadge />
          </div>
        </div>
      </header>
      <main className="px-4 pb-10">
        <div className="max-w-4xl mx-auto">
          <div className="backdrop-blur supports-[backdrop-filter]:bg-white/5 bg-white/0 border border-white/10 rounded-2xl shadow-2xl p-4 md:p-6">
            {mode === 'chat' ? <InterviewScreen /> : <VideoInterview />}
          </div>
        </div>
      </main>
      {helpOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex">
          <div className="m-auto w-full max-w-2xl bg-slate-900 border border-white/10 rounded-2xl p-4 md:p-6">
            <div className="flex items-center mb-2">
              <div className="text-lg font-semibold">How to use</div>
              <button className="ml-auto px-3 py-1 rounded bg-white/10 border border-white/10" onClick={()=>setHelpOpen(false)}>Close</button>
            </div>
            <div className="space-y-3 text-sm text-slate-200">
              <p>Use Chat for text-based interviews or Video for a voice-first session with webcam preview and TTS.</p>
              <ul className="list-disc pl-6 space-y-1">
                <li>Pick Stage, Role, Experience, and Difficulty to shape the interviewer behavior.</li>
                <li>Toggle Streaming to see live tokens; enable Speak replies for TTS in Chat.</li>
                <li>In technical evaluation, paste code and choose a language: JavaScript (local), or Python/Java (Judge0).</li>
                <li>Finalize to generate a narrative summary and a JSON rubric.</li>
                <li>Sessions lets you resume, rename, or delete past interviews for your current user ID.</li>
              </ul>
              <p className="text-slate-400">Tip: Set JUDGE0_API_URL in .env to enable Python/Java execution.</p>
            </div>
          </div>
        </div>
      )}
      <footer className="px-6 pb-6 mt-4">
        <div className="max-w-4xl mx-auto text-xs flex flex-col md:flex-row gap-2 md:items-center justify-between text-slate-400">
          <div>
            Built by <span className="text-slate-200 font-medium">Siddesh Hulagur</span>
            { useAuth()?.user?.isOwner && <span className="ml-2 inline-block px-2 py-0.5 rounded bg-indigo-600/80 text-white">Owner</span> }
          </div>
          <div className="flex gap-3 items-center" />
        </div>
      </footer>
    </div>
  );
}

function App(){
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<ProtectedRoute />}> 
            <Route path="/" element={<Shell />} />
          </Route>
          <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
