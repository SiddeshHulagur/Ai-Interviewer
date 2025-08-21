import { useEffect, useState } from 'react';

const KEY = 'aiInt_userId';

export function usePersistentUserId(defaultId) {
  const [userId, setUserId] = useState(() => {
    try {
      const stored = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
      if (stored && stored.trim()) return stored;
    } catch {}
    return defaultId || `u_${Math.random().toString(36).slice(2, 10)}`;
  });

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(KEY, userId);
    } catch {}
  }, [userId]);

  return [userId, setUserId];
}
