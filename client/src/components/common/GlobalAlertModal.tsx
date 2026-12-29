import React, { useEffect, useState } from 'react';

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export { showConfirm, useConfirm } from '../ConfirmDialog';
export type { ConfirmOptions } from '../ConfirmDialog';

export const showToast = (message?: unknown): void => {
  const text = message == null ? '' : String(message);
  if (!text.trim()) return;
  window.dispatchEvent(new CustomEvent('smartqueue-alert', { detail: text }));
};

export const GlobalAlertModal: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const handleAlert = (event: Event) => {
      const text = (event as CustomEvent<string>).detail || '';
      if (!text.trim()) return;

      const isError = /שגיאה|נכשל|לא ניתן|אין כרגע|חובה|אסור/.test(text);
      const isSuccess = /בהצלחה|אושר|בוטל|נשמר|הועתק|עודכן/.test(text);
      const id = Date.now() + Math.random();

      setToasts((prev) => [
        ...prev.slice(-2),
        { id, message: text, type: isError ? 'error' : isSuccess ? 'success' : 'info' },
      ]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    };

    window.addEventListener('smartqueue-alert', handleAlert);
    return () => {
      window.removeEventListener('smartqueue-alert', handleAlert);
    };
  }, []);

  const styleMap = {
    success: { icon: '✅', border: 'border-emerald-200 bg-white text-slate-800', bar: 'bg-emerald-500' },
    error: { icon: '⚠️', border: 'border-red-200 bg-white text-slate-800', bar: 'bg-red-500' },
    info: { icon: '✨', border: 'border-blue-200 bg-white text-slate-800', bar: 'bg-blue-600' },
  };

  return (
    <>
      {toasts.length > 0 && (
        <div
          dir="rtl"
          style={{ zIndex: 99999 }}
          className="fixed bottom-4 right-4 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
        >
          {toasts.map((toast) => {
            const st = styleMap[toast.type];
            return (
              <div
                key={toast.id}
                className={`pointer-events-auto relative overflow-hidden rounded-2xl border shadow-xl px-4 py-3.5 flex items-start gap-3 animate-toast-in ${st.border}`}
              >
                <span className={`absolute right-0 top-0 bottom-0 w-1.5 ${st.bar}`} />
                <span className="text-lg leading-none mt-0.5">{st.icon}</span>
                <p className="text-sm font-medium leading-snug flex-1 whitespace-pre-line">
                  {toast.message}
                </p>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-slate-400 hover:text-slate-600 text-sm font-bold px-1"
                  aria-label="סגור התראה"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
};
