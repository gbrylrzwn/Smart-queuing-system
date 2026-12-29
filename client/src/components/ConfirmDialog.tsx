import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
}

interface ConfirmState {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  isDanger: boolean;
}

const defaultState: ConfirmState = {
  isOpen: false,
  title: '',
  message: '',
  confirmText: 'אישור',
  cancelText: 'ביטול',
  isDanger: false,
};

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null);

const normalizeOptions = (options: ConfirmOptions): ConfirmState => ({
  isOpen: true,
  title: options.title || 'אישור פעולה',
  message: options.message,
  confirmText: options.confirmText || 'אישור',
  cancelText: options.cancelText || 'ביטול',
  isDanger: options.isDanger ?? false,
});

export const showConfirm = (options: ConfirmOptions): Promise<boolean> => {
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent('smartqueue-confirm', {
        detail: {
          ...normalizeOptions(options),
          resolve,
        },
      })
    );
  });
};

export const useConfirm = () => {
  const confirm = useContext(ConfirmContext);
  return confirm || showConfirm;
};

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  isDanger: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  isDanger,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smartqueue-confirm-title"
      aria-describedby="smartqueue-confirm-message"
      style={{ zIndex: 99999 }}
      className="fixed inset-0 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="bg-white rounded-3xl shadow-xl border border-gray-100 max-w-md w-full p-7 text-right"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className={`w-12 h-12 mb-4 rounded-2xl border flex items-center justify-center text-xl font-black ${
            isDanger ? 'bg-red-50 text-red-600 border-red-200' : 'bg-blue-50 text-blue-600 border-blue-200'
          }`}
        >
          {isDanger ? '!' : '?'}
        </div>
        <h3 id="smartqueue-confirm-title" className="text-lg font-extrabold text-gray-900 mb-2">
          {title}
        </h3>
        <p id="smartqueue-confirm-message" className="text-sm text-gray-600 leading-relaxed mb-6 whitespace-pre-line">
          {message}
        </p>
        <div className="flex flex-wrap items-center justify-start gap-3">
          <button
            type="button"
            onClick={onConfirm}
            className={`min-w-[96px] py-2.5 px-4 rounded-xl text-white font-bold text-sm shadow-md transition-colors ${
              isDanger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            {confirmText}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-w-[96px] py-2.5 px-4 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-sm transition-colors"
          >
            {cancelText}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ConfirmProvider: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [confirmState, setConfirmState] = useState<ConfirmState>(defaultState);
  const resolveRef = useRef<((value: boolean) => void) | undefined>(undefined);

  const closeWithChoice = useCallback((choice: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = undefined;
    setConfirmState(defaultState);
    if (resolve) resolve(choice);
  }, []);

  const openConfirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      if (resolveRef.current) resolveRef.current(false);
      resolveRef.current = resolve;
      setConfirmState(normalizeOptions(options));
    });
  }, []);

  useEffect(() => {
    const handleConfirm = (event: Event) => {
      const detail = (event as CustomEvent<ConfirmState & { resolve?: (value: boolean) => void }>).detail;
      if (resolveRef.current) resolveRef.current(false);
      resolveRef.current = detail.resolve;
      setConfirmState({
        isOpen: true,
        title: detail.title,
        message: detail.message,
        confirmText: detail.confirmText,
        cancelText: detail.cancelText,
        isDanger: detail.isDanger,
      });
    };

    window.addEventListener('smartqueue-confirm', handleConfirm);
    return () => window.removeEventListener('smartqueue-confirm', handleConfirm);
  }, []);

  const value = useMemo(() => openConfirm, [openConfirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <ConfirmDialog
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmText={confirmState.confirmText}
        cancelText={confirmState.cancelText}
        isDanger={confirmState.isDanger}
        onConfirm={() => closeWithChoice(true)}
        onCancel={() => closeWithChoice(false)}
      />
    </ConfirmContext.Provider>
  );
};

export default ConfirmDialog;
