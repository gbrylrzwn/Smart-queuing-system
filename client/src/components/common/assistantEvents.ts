const AI_SESSION_KEY = 'smartqueue-ai-session';
export const AI_OPEN_EVENT = 'smartqueue-ai-open';

type AiSession = {
  open: boolean;
  minimized: boolean;
  activeId: string;
  width: number;
  height: number;
  x: number;
  y: number;
};

const emptyAiSession = (): AiSession => ({
  open: false,
  minimized: false,
  activeId: '',
  width: 0,
  height: 0,
  x: -1,
  y: -1,
});

export const readAiSession = (): AiSession => {
  try {
    const raw = JSON.parse(sessionStorage.getItem(AI_SESSION_KEY) || '');
    const x = Number(raw?.x);
    const y = Number(raw?.y);
    return {
      open: Boolean(raw?.open),
      minimized: Boolean(raw?.minimized),
      activeId: String(raw?.activeId || ''),
      width: Number(raw?.width) || 0,
      height: Number(raw?.height) || 0,
      x: Number.isFinite(x) ? x : -1,
      y: Number.isFinite(y) ? y : -1,
    };
  } catch {
    return emptyAiSession();
  }
};

const writeStoredSession = (patch: Partial<AiSession>) => {
  try {
    const next = { ...readAiSession(), ...patch };
    sessionStorage.setItem(AI_SESSION_KEY, JSON.stringify(next));
  } catch {
    // מצב החלון נשאר בזיכרון הרכיב גם אם האחסון חסום
  }
};

export const writeAiSession = writeStoredSession;

export function openSmartQueueAssistant() {
  writeStoredSession({ open: true, minimized: false });
  window.dispatchEvent(new CustomEvent(AI_OPEN_EVENT));
}
