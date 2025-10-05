import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { apiFetch } from '../utils/apiClient.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Safe JSON helper to avoid 'Unexpected end of JSON input'
  const safeJson = async (res) => {
    try {
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return {};
      const text = await res.text();
      if (!text) return {};
      return JSON.parse(text);
    } catch {
      return {};
    }
  };

  const fetchMe = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
  const res = await apiFetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await safeJson(res);
        setUser(data.user || null);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchMe(); }, [fetchMe]);

  const login = useCallback(async (email, password) => {
    try {
      setError(null);
  const res = await apiFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email, password }) });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Login failed');
      setUser(data.user || null);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }, []);

  const register = useCallback(async (email, name, password) => {
    try {
      setError(null);
  const res = await apiFetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email, name, password }) });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      await login(email, password);
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    }
  }, [login]);

  const logout = useCallback(async () => {
    try {
  await apiFetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch (e) {
      if (process.env.NODE_ENV !== 'production') {
        // eslint-disable-next-line no-console
        console.warn('Logout request failed (ignored):', e);
      }
    }
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, error, login, register, logout, refresh: fetchMe }), [user, loading, error, login, register, logout, fetchMe]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

AuthProvider.propTypes = {
  children: PropTypes.node,
};

export function useAuth() { return useContext(AuthContext); }
