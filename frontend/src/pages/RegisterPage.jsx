import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function RegisterPage(){
  const { register, loading, error } = useAuth() || {};
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError('');
    if(!email || !password) return;
    if(password !== confirmPassword){
      setLocalError('Passwords do not match');
      return;
    }
    const ok = await register(email, name || email.split('@')[0], password);
    if(ok){
      navigate('/', { replace: true });
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-950 to-black text-slate-100">
      <div className="w-full max-w-md backdrop-blur supports-[backdrop-filter]:bg-white/5 bg-white/0 border border-white/10 rounded-2xl shadow-2xl p-6">
        <h1 className="text-xl font-semibold mb-1">Create account</h1>
  <p className="text-sm text-slate-300 mb-4">Email, password and optional display name.</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium mb-1">Email</label>
            <input id="reg-email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="you@example.com" />
          </div>
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium mb-1">Name (optional)</label>
            <input id="reg-name" type="text" value={name} onChange={e=>setName(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Ada" />
          </div>
          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium mb-1">Password</label>
            <input id="reg-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="••••••" />
          </div>
          <div>
            <label htmlFor="reg-password2" className="block text-xs font-medium mb-1">Confirm Password</label>
            <input id="reg-password2" type="password" required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} className="w-full px-3 py-2 rounded bg-white/5 border border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="••••••" />
          </div>
          {(error || localError) && <div className="text-rose-400 text-xs">{localError || error}</div>}
          <button type="submit" disabled={loading} className="w-full py-2 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 font-medium">{loading? 'Creating...' : 'Register'}</button>
        </form>
        <div className="mt-4 text-xs text-slate-400">Already have an account? <Link to="/login" className="text-indigo-400 hover:underline">Login</Link>.</div>
      </div>
    </div>
  );
}
