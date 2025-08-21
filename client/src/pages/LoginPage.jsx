import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage(){
  const { login, loading, error } = useAuth() || {};
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if(!email || !password) return;
    const ok = await login(email, password);
    if(!ok) return;
    navigate(from, { replace: true });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-950 to-black text-slate-100">
      <div className="w-full max-w-md backdrop-blur supports-[backdrop-filter]:bg-white/5 bg-white/0 border border-white/10 rounded-2xl shadow-2xl p-6">
        <h1 className="text-xl font-semibold mb-1">Login</h1>
        <p className="text-sm text-slate-300 mb-4">Enter credentials to continue.</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium mb-1">Email</label>
            <input id="login-email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="you@example.com" />
          </div>
          <div>
            <label htmlFor="login-password" className="block text-xs font-medium mb-1">Password</label>
            <input id="login-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="••••••" />
          </div>
          {error && <div className="text-rose-400 text-xs">{error}</div>}
          <button type="submit" disabled={loading} className="w-full py-2 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 font-medium">{loading? 'Processing...' : 'Continue'}</button>
        </form>
        <div className="mt-4 text-xs text-slate-400">Need an account? <Link to="/register" className="text-indigo-400 hover:underline">Register</Link>.</div>
      </div>
    </div>
  );
}
