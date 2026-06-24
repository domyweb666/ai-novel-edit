import React, { useState, useCallback, useEffect, createContext, useContext } from 'react';
import { X, CheckCircle2, AlertTriangle, Info, XCircle } from 'lucide-react';

// ── Toast Context ──────────────────────────────────────────────────────

const ToastContext = createContext(null);

let _globalToast = null;

/** 全域 toast 函數，可在任何地方呼叫（不需 React context） */
export const toast = {
  success: (msg) => _globalToast?.('success', msg),
  error: (msg) => _globalToast?.('error', msg),
  info: (msg) => _globalToast?.('info', msg),
  warn: (msg) => _globalToast?.('warn', msg),
};

const ICON_MAP = {
  success: <CheckCircle2 size={16} className="text-emerald-500 shrink-0" />,
  error: <XCircle size={16} className="text-red-500 shrink-0" />,
  warn: <AlertTriangle size={16} className="text-amber-500 shrink-0" />,
  info: <Info size={16} className="text-blue-500 shrink-0" />,
};

const BG_MAP = {
  success: 'border-l-emerald-500',
  error: 'border-l-red-500',
  warn: 'border-l-amber-500',
  info: 'border-l-blue-500',
};

function ToastItem({ item, onRemove }) {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setExiting(true);
      setTimeout(() => onRemove(item.id), 200);
    }, 4000);
    return () => clearTimeout(t);
  }, [item.id, onRemove]);

  const handleClose = () => {
    setExiting(true);
    setTimeout(() => onRemove(item.id), 200);
  };

  return (
    <div
      className={`
        flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg shadow-lg border-l-[3px]
        bg-white dark:bg-stone-800 text-stone-800 dark:text-stone-100
        text-sm leading-snug max-w-[360px]
        transition-all duration-200 ease-out
        ${BG_MAP[item.type]}
        ${exiting ? 'opacity-0 translate-x-4' : 'opacity-100 translate-x-0'}
      `}
      style={{ animation: exiting ? 'none' : 'toast-in 0.25s ease-out' }}
    >
      {ICON_MAP[item.type]}
      <span className="flex-1 break-words">{item.msg}</span>
      <button
        onClick={handleClose}
        className="text-stone-400 hover:text-stone-600 dark:hover:text-stone-300 shrink-0 mt-0.5"
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const addToast = useCallback((type, msg) => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    setItems(prev => [...prev.slice(-4), { id, type, msg }]); // 最多堆疊 5 則
  }, []);

  const removeToast = useCallback((id) => {
    setItems(prev => prev.filter(t => t.id !== id));
  }, []);

  // 註冊全域 toast 函數
  useEffect(() => {
    _globalToast = addToast;
    return () => { _globalToast = null; };
  }, [addToast]);

  return (
    <ToastContext.Provider value={addToast}>
      {children}
      {items.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-auto">
          {items.map(item => (
            <ToastItem key={item.id} item={item} onRemove={removeToast} />
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
}

/** Hook 版（在 React 元件內使用） */
export function useToast() {
  return useContext(ToastContext);
}
