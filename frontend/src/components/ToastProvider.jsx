import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';

const ToastContext = createContext({ show: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const show = useCallback((message, { type = 'info', duration = 3000 } = {}) => {
    const id = ++idRef.current;
    setToasts((prev) => [...prev, { id, message, type, duration }]);
  }, []);

  const remove = useCallback((id) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 space-y-2">
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={remove} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

ToastProvider.propTypes = {
  children: PropTypes.node,
};

function ToastItem({ toast, onRemove }) {
  useEffect(() => {
    if (!toast.duration || toast.duration <= 0) return undefined;
    const handle = setTimeout(() => onRemove(toast.id), toast.duration);
    return () => clearTimeout(handle);
  }, [toast.id, toast.duration, onRemove]);

  let tone = 'bg-black/80 text-white border-white/10';
  if (toast.type === 'error') tone = 'bg-rose-600 text-white border-rose-400/50';
  else if (toast.type === 'success') tone = 'bg-emerald-600 text-white border-emerald-400/50';
  const cls = `min-w-[220px] max-w-sm px-3 py-2 rounded shadow-lg border ${tone}`;

  return (
    <output aria-live="polite" className={cls}>
      <div className="flex items-start gap-2">
        <div className="flex-1 text-sm">{toast.message}</div>
        <button
          aria-label="Dismiss"
          className="text-xs opacity-80 hover:opacity-100"
          onClick={() => onRemove(toast.id)}
        >
          ✕
        </button>
      </div>
    </output>
  );
}

ToastItem.propTypes = {
  toast: PropTypes.shape({
    id: PropTypes.number.isRequired,
    message: PropTypes.string.isRequired,
    type: PropTypes.oneOf(['info', 'success', 'error']),
    duration: PropTypes.number,
  }).isRequired,
  onRemove: PropTypes.func.isRequired,
};
