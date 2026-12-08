import React, { useState, useRef, useEffect } from 'react';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';
import { showConfirm, showToast } from './GlobalAlertModal';

interface ChatMessage {
  sender: 'USER' | 'ASSISTANT';
  text: string;
  offerCopy?: boolean;
  imagePreview?: string;
}

interface AttachedImage {
  mimeType: string;
  data: string;
  preview: string;
}

interface SavedThread {
  id: number | null;
  localKey: string;
  title: string;
  customTitle?: boolean;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: any) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

interface SmartQueueAssistantProps {
  isOpen?: boolean;
  onClose?: () => void;
}

const BUSINESS_OWNER_QUESTIONS = [
  'נסח הודעת מבצע בוואטסאפ ללקוחות',
  'מה מצב התורים וההכנסות שלי?',
  'איך למלא שעות פנויות ביומן?',
  'נסח הודעת עדכון שעות פעילות לחג',
];

const ADMIN_QUESTIONS = [
  'מה סיכום העסקים והמנויים במערכת?',
  'אילו עסקים בתקופת ניסיון כרגע?',
  'הצג סיכום פעילות יומי בפלטפורמה',
];

const CLIENT_QUESTIONS = [
  'איך קובעים תור בעסק?',
  'אילו עסקים ושירותים זמינים?',
  'מה התורים הקרובים שלי?',
  'איך מבטלים תור או נרשמים לרשימת המתנה?',
];

const CLIENT_DAILY_LIMIT_TEXT = 'הגעת למכסת 10 ההודעות היומית של עוזר קביעת התורים. אפשר להמשיך לשאול שוב מחר.';

const storageKey = (userId: number) => `smartqueue-ai-conversations:${userId}`;

const stripMessages = (messages: ChatMessage[]) =>
  messages
    .filter((message) => message.text)
    .slice(-40)
    .map((message) => ({ sender: message.sender, text: message.text }));

const threadTitle = (messages: ChatMessage[], current?: string) => {
  const firstUser = messages.find((message) => message.sender === 'USER')?.text || '';
  const compact = firstUser.replace(/\s+/g, ' ').replace('[תמונה מצורפת]', '').trim().slice(0, 48);
  if (compact) return compact;
  return current && current !== 'שיחה חדשה' ? current : 'שיחה חדשה';
};

const formatThreadDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const makeDraft = (welcome: string): SavedThread => ({
  id: null,
  localKey: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  title: 'שיחה חדשה',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  messages: [{ sender: 'ASSISTANT', text: welcome }],
});

const mapServerThread = (item: any): SavedThread => {
  const messages = Array.isArray(item.messages)
    ? item.messages
        .filter((message: any) => message?.sender === 'USER' || message?.sender === 'ASSISTANT')
        .slice(-40)
        .map((message: any) => ({ sender: message.sender, text: String(message.text || '') }))
    : [];
  const title = String(item.title || 'שיחה חדשה');
  const autoTitle = threadTitle(messages, 'שיחה חדשה');
  return {
    id: Number(item.id),
    localKey: `srv-${item.id}`,
    title,
    customTitle: Boolean(item.customTitle) || (title !== autoTitle && title !== 'שיחה חדשה'),
    createdAt: String(item.createdAt || new Date().toISOString()),
    updatedAt: String(item.updatedAt || item.createdAt || new Date().toISOString()),
    messages,
  };
};

const readLocalThreads = (userId: number): SavedThread[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item: any, index: number) => ({
        id: Number(item.id) > 0 ? Number(item.id) : null,
        localKey: String(item.localKey || `local-${index}`),
        title: String(item.title || 'שיחה חדשה').slice(0, 80),
        customTitle: Boolean(item.customTitle),
        createdAt: String(item.createdAt || new Date().toISOString()),
        updatedAt: String(item.updatedAt || new Date().toISOString()),
        messages: Array.isArray(item.messages)
          ? item.messages
              .filter((message: any) => message?.sender === 'USER' || message?.sender === 'ASSISTANT')
              .slice(-40)
              .map((message: any) => ({ sender: message.sender, text: String(message.text || '') }))
          : [],
      }))
      .filter((item: SavedThread) => item.messages.length > 0);
  } catch {
    return [];
  }
};

const writeLocalThreads = (userId: number, items: SavedThread[]) => {
  localStorage.setItem(
    storageKey(userId),
    JSON.stringify(
      items
        .filter((thread) => thread.messages.some((message) => message.sender === 'USER'))
        .map((thread) => ({
          localKey: thread.localKey,
          id: thread.id,
          title: thread.title,
          customTitle: Boolean(thread.customTitle),
          createdAt: thread.createdAt,
          updatedAt: thread.updatedAt,
          messages: stripMessages(thread.messages),
        }))
    )
  );
};

const compressImageFile = (file: File): Promise<AttachedImage> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const maxWidth = 1024;
      const scale = image.width > maxWidth ? maxWidth / image.width : 1;
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) {
        URL.revokeObjectURL(url);
        reject(new Error('canvas'));
        return;
      }
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      const preview = canvas.toDataURL('image/jpeg', 0.78);
      URL.revokeObjectURL(url);
      const data = preview.includes(',') ? preview.split(',')[1] : '';
      if (!data) {
        reject(new Error('empty'));
        return;
      }
      resolve({ mimeType: 'image/jpeg', data, preview });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('load'));
    };
    image.src = url;
  });

type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const AI_SESSION_KEY = 'smartqueue-ai-session';
const AI_OPEN_EVENT = 'smartqueue-ai-open';
const AI_LAUNCHER_HIDDEN_KEY = 'smartqueue-ai-launcher-hidden';

const readLauncherHidden = () => {
  try {
    return localStorage.getItem(AI_LAUNCHER_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
};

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

const readAiSession = (): AiSession => {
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

const writeAiSession = (patch: Partial<AiSession>) => {
  try {
    const next = { ...readAiSession(), ...patch };
    sessionStorage.setItem(AI_SESSION_KEY, JSON.stringify(next));
  } catch {
    // מצב החלון נשאר בזיכרון הרכיב גם אם האחסון חסום
  }
};

export function openSmartQueueAssistant() {
  writeAiSession({ open: true, minimized: false });
  window.dispatchEvent(new CustomEvent(AI_OPEN_EVENT));
}

const clampAiSize = (width: number, height: number) => {
  const viewportW = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const viewportH = typeof window === 'undefined' ? 800 : window.innerHeight;
  const maxW = Math.max(320, Math.floor(viewportW * 0.95));
  const maxH = Math.max(280, Math.floor(viewportH * 0.88));
  return {
    width: Math.min(maxW, Math.max(320, Math.round(width))),
    height: Math.min(maxH, Math.max(280, Math.round(height))),
  };
};

const readSavedAiSize = () => {
  const session = readAiSession();
  if (session.width >= 320 && session.height >= 280) {
    return clampAiSize(session.width, session.height);
  }
  return null;
};

const viewportBox = () => {
  if (typeof window === 'undefined') return { width: 1280, height: 800 };
  return {
    width: document.documentElement.clientWidth || window.innerWidth,
    height: document.documentElement.clientHeight || window.innerHeight,
  };
};

const clampAiPosition = (x: number, y: number, width: number, height: number) => {
  const viewport = viewportBox();
  const maxX = Math.max(0, viewport.width - Math.max(0, Math.round(width)));
  const maxY = Math.max(0, viewport.height - Math.max(0, Math.round(height)));
  const nx = Number.isFinite(x) ? x : 12;
  const ny = Number.isFinite(y) ? y : maxY;
  return {
    x: Math.min(maxX, Math.max(0, Math.round(nx))),
    y: Math.min(maxY, Math.max(0, Math.round(ny))),
  };
};

const defaultAiPosition = (width: number, height: number) => {
  const viewport = viewportBox();
  return clampAiPosition(12, viewport.height - height - 12, width, height);
};

const readSavedAiPosition = (width: number, height: number) => {
  const session = readAiSession();
  if (session.x >= 0 && session.y >= 0) return clampAiPosition(session.x, session.y, width, height);
  return defaultAiPosition(width, height);
};

const readAssistantStream = async (
  response: Response,
  onDelta: (delta: string) => void,
): Promise<{ answer: string; offerCopy: boolean; limitReached: boolean; dailyRemaining: number | null }> => {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('no-body');
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let offerCopy = false;
  let finalAnswer = '';
  let limitReached = false;
  let dailyRemaining: number | null = null;
  const consume = (block: string) => {
    const line = block.split('\n').find((item) => item.trim().startsWith('data:'));
    if (!line) return;
    const payload = line.trim().slice(5).trim();
    if (!payload) return;
    let event: any;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (typeof event.delta === 'string' && event.delta) {
      accumulated += event.delta;
      onDelta(event.delta);
    }
    if (event.done) {
      offerCopy = Boolean(event.offerCopy);
      if (typeof event.answer === 'string') finalAnswer = event.answer;
      limitReached = Boolean(event.limitReached);
      if (typeof event.dailyRemaining === 'number') dailyRemaining = event.dailyRemaining;
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';
    for (const chunk of chunks) consume(chunk);
  }
  if (buffer.trim()) consume(buffer);
  return {
    answer: finalAnswer || accumulated || 'לא התקבלה תשובה כרגע.',
    offerCopy,
    limitReached,
    dailyRemaining,
  };
};

const isConversationHistoryDenial = (status?: number, message?: string) =>
  status === 403 && String(message || '').includes('היסטוריית השיחות');

export const SmartQueueAssistant: React.FC<SmartQueueAssistantProps> = ({ onClose }) => {
  const { user, loading: authLoading } = useAuth();
  const role = String(user?.role || '').trim().toUpperCase();
  const isClient = role === 'CLIENT';
  const isAdmin = role === 'SUPER_ADMIN' || role === 'ADMIN';
  const fullMode = !isClient && (role === 'BUSINESS_OWNER' || isAdmin);
  const canUseAssistant = fullMode || isClient;

  const quickQuestions = isClient ? CLIENT_QUESTIONS : isAdmin ? ADMIN_QUESTIONS : BUSINESS_OWNER_QUESTIONS;
  const welcomeMessage = isClient
    ? 'שלום! אני עוזר קביעת התורים. אפשר לשאול אותי על עסקים, שירותים, תורים קרובים, ביטול תור ורשימת המתנה.'
    : isAdmin
      ? 'שלום מנהל המערכת! אפשר לשאול אותי על נתוני הפלטפורמה, עסקים רשומים, מנויים ותפעול המערכת.'
      : 'שלום! אני היועץ העסקי החכם שלך. אפשר לבקש ממני לנסח הודעות שיווק בוואטסאפ, לנתח את היומן וההכנסות שלך או לקבל רעיונות להגדלת התפוסה.';

  const [isOpen, setIsOpen] = useState<boolean>(() => readAiSession().open);
  const [launcherHidden, setLauncherHidden] = useState<boolean>(readLauncherHidden);
  const [question, setQuestion] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [minimized, setMinimized] = useState<boolean>(() => readAiSession().minimized);
  const [expanded, setExpanded] = useState<boolean>(true);
  const [windowSize, setWindowSize] = useState(() => readSavedAiSize() || clampAiSize(760, 640));
  const [windowPos, setWindowPos] = useState(() => {
    const size = readSavedAiSize() || clampAiSize(760, 640);
    const session = readAiSession();
    return readSavedAiPosition(size.width, session.minimized ? 52 : size.height);
  });
  const [dailyLimitReached, setDailyLimitReached] = useState(false);
  const [dailyRemaining, setDailyRemaining] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([{ sender: 'ASSISTANT', text: welcomeMessage }]);
  const [threads, setThreads] = useState<SavedThread[]>([]);
  const [activeKey, setActiveKey] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [editingKey, setEditingKey] = useState('');
  const [editingTitle, setEditingTitle] = useState('');
  const recognitionRef = useRef<SpeechRec | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const threadsRef = useRef<SavedThread[]>([]);
  const activeKeyRef = useRef('');
  const remoteRef = useRef(fullMode && !isClient);
  const remoteUserRef = useRef<number>(user?.id ?? 0);
  if (isClient || (user?.id ?? 0) !== remoteUserRef.current) {
    remoteUserRef.current = user?.id ?? 0;
    remoteRef.current = fullMode && !isClient;
  }
  const dirtyRef = useRef(false);
  const streamingRef = useRef(false);
  const windowSizeRef = useRef(windowSize);
  const windowPosRef = useRef(windowPos);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragEndRef = useRef<(() => void) | null>(null);
  const prevBoxRef = useRef({ height: 0, minimized });
  const sizeAppliedForUser = useRef<number | null>(null);

  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  useEffect(() => {
    activeKeyRef.current = activeKey;
  }, [activeKey]);

  useEffect(() => {
    windowSizeRef.current = windowSize;
    windowPosRef.current = windowPos;
    if (!user?.id || sizeAppliedForUser.current !== user.id) return;
    writeAiSession({
      width: windowSize.width,
      height: windowSize.height,
      x: windowPos.x,
      y: windowPos.y,
    });
  }, [windowSize, windowPos, user?.id]);

  useEffect(() => () => {
    dragEndRef.current?.();
  }, []);

  useEffect(() => {
    writeAiSession({ open: isOpen, minimized });
  }, [isOpen, minimized]);

  useEffect(() => {
    if (!activeKey) return;
    const thread = threads.find((item) => item.localKey === activeKey);
    writeAiSession({ activeId: thread?.id ? String(thread.id) : activeKey });
  }, [activeKey, threads]);

  useEffect(() => {
    const onOpen = () => {
      setIsOpen(true);
      setMinimized(false);
    };
    window.addEventListener(AI_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(AI_OPEN_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!user?.id || !canUseAssistant || sizeAppliedForUser.current === user.id) return;
    sizeAppliedForUser.current = user.id;
    const saved = readSavedAiSize();
    const nextSize = saved || clampAiSize(isClient ? 400 : 760, isClient ? 560 : 640);
    setWindowSize(nextSize);
    setWindowPos((current) => clampAiPosition(
      current.x,
      current.y,
      nextSize.width,
      readAiSession().minimized ? 52 : nextSize.height,
    ));
  }, [user?.id, canUseAssistant, isClient]);

  useEffect(() => {
    const onResize = () => {
      const nextSize = clampAiSize(windowSizeRef.current.width, windowSizeRef.current.height);
      const panel = panelRef.current;
      const width = panel?.offsetWidth || nextSize.width;
      const height = panel?.offsetHeight || nextSize.height;
      const nextPos = clampAiPosition(windowPosRef.current.x, windowPosRef.current.y, width, height);
      windowSizeRef.current = nextSize;
      windowPosRef.current = nextPos;
      setWindowSize(nextSize);
      setWindowPos(nextPos);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const prev = prevBoxRef.current;
      let y = windowPosRef.current.y;
      if (prev.height > 0 && prev.minimized !== minimized) {
        const viewportH = viewportBox().height;
        const bottomGap = viewportH - (y + prev.height);
        if (bottomGap <= 20) y += prev.height - height;
      }
      const next = clampAiPosition(windowPosRef.current.x, y, width, height);
      prevBoxRef.current = { height, minimized };
      if (next.x !== windowPosRef.current.x || next.y !== windowPosRef.current.y) {
        windowPosRef.current = next;
        setWindowPos(next);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [minimized, windowSize.width, windowSize.height, isOpen]);

  useEffect(() => {
    setHistoryReady(false);
    setDailyLimitReached(false);
    setDailyRemaining(null);
    setThreads([]);
    setActiveKey('');
    setMessages([{ sender: 'ASSISTANT', text: welcomeMessage }]);
    setAttachedImage(null);
    dirtyRef.current = false;
  }, [user?.id, welcomeMessage]);

  useEffect(() => {
    if (!canUseAssistant || !user?.id || !isOpen || historyReady) return;
    let cancelled = false;
    const welcome = welcomeMessage;
    const sessionActiveId = readAiSession().activeId;
    if (isClient || !fullMode) {
      remoteRef.current = false;
      const kept = threadsRef.current.find((thread) => thread.localKey === activeKeyRef.current);
      if (!kept || !kept.messages.some((message) => message.sender === 'USER')) {
        const draft = kept?.messages.length ? kept : makeDraft(welcome);
        setThreads([draft]);
        setActiveKey(draft.localKey);
        setMessages(draft.messages.length ? draft.messages : [{ sender: 'ASSISTANT', text: welcome }]);
      }
      setHistoryReady(true);
      return;
    }
    const applyLoaded = (loaded: SavedThread[]) => {
      if (dirtyRef.current) return;
      if (loaded.length === 0) {
        const draft = makeDraft(welcome);
        setThreads([draft]);
        setActiveKey(draft.localKey);
        setMessages(draft.messages);
        return;
      }
      const match = sessionActiveId
        ? loaded.find((thread) => String(thread.id || '') === sessionActiveId || thread.localKey === sessionActiveId)
        : undefined;
      const chosen = match || loaded[0];
      setThreads(loaded);
      setActiveKey(chosen.localKey);
      setMessages(chosen.messages.length ? chosen.messages : [{ sender: 'ASSISTANT', text: welcome }]);
    };

    (async () => {
      try {
        const res = await axiosClient.get('/ai/conversations');
        if (cancelled) return;
        remoteRef.current = true;
        applyLoaded((res.data?.conversations || []).map(mapServerThread));
      } catch (err: any) {
        if (cancelled || isClient) return;
        if (err?.response?.status === 403 || isConversationHistoryDenial(err?.response?.status, err?.response?.data?.error)) {
          remoteRef.current = false;
          return;
        }
        remoteRef.current = false;
        applyLoaded(readLocalThreads(user.id));
      } finally {
        if (!cancelled) setHistoryReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [canUseAssistant, fullMode, isClient, user?.id, isOpen, historyReady, welcomeMessage]);

  useEffect(() => {
    if (!user?.id || !historyReady || !fullMode) return;
    writeLocalThreads(user.id, threads);
  }, [threads, user?.id, historyReady, fullMode]);

  useEffect(() => {
    if (!minimized && isOpen) {
      bottomRef.current?.scrollIntoView({ behavior: streamingRef.current ? 'auto' : 'smooth' });
    }
  }, [messages, loading, minimized, isOpen]);

  useEffect(() => () => {
    window.speechSynthesis?.cancel();
    recognitionRef.current?.stop();
  }, []);

  const closeAssistant = () => {
    setIsOpen(false);
    onClose?.();
  };

  const hideLauncher = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setLauncherHidden(true);
    try {
      localStorage.setItem(AI_LAUNCHER_HIDDEN_KEY, '1');
    } catch {
      // ההסתרה נשארת במצב הרכיב גם אם האחסון חסום
    }
  };

  if (authLoading || !canUseAssistant) return null;

  if (!isOpen) {
    if (launcherHidden) return null;
    const launcherLabel = isClient ? 'עוזר קביעת תורים' : isAdmin ? 'עוזר מנהל המערכת' : 'היועץ העסקי החכם';
    return (
      <div dir="rtl" className="fixed bottom-4 left-4 z-[9999] h-12 ps-3.5 pe-1.5 rounded-full bg-gradient-to-r from-blue-600 to-indigo-700 text-white shadow-2xl flex items-center gap-1">
        <button
          type="button"
          title={launcherLabel}
          aria-label={launcherLabel}
          onClick={() => {
            setIsOpen(true);
            setMinimized(false);
          }}
          className="h-12 flex items-center gap-2 cursor-pointer"
        >
          <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0" aria-hidden="true">
            <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
          </span>
          <span className="text-xs font-black whitespace-nowrap">{isClient ? 'עוזר קביעת תורים' : 'עוזר חכם'}</span>
        </button>
        <button
          type="button"
          title="הסתר מהמסך"
          aria-label="הסתר מהמסך"
          onClick={hideLauncher}
          className="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
        >
          <span aria-hidden="true" className="text-sm font-black leading-none">✕</span>
        </button>
      </div>
    );
  }

  const stopSpeaking = () => {
    window.speechSynthesis?.cancel();
    setSpeakingIndex(null);
  };

  const speakReply = (text: string, index: number) => {
    if (!window.speechSynthesis) {
      showToast('הדפדפן לא תומך בהקראה קולית.');
      return;
    }
    if (speakingIndex === index) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'he-IL';
    const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith('he'));
    if (voice) utterance.voice = voice;
    utterance.onend = () => setSpeakingIndex(null);
    utterance.onerror = () => setSpeakingIndex(null);
    setSpeakingIndex(index);
    window.speechSynthesis.speak(utterance);
  };

  const toggleDictation = () => {
    const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      showToast('הדפדפן לא תומך בהכתבה קולית. נסו Chrome.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const recognition: SpeechRec = new SpeechRecognitionCtor();
    recognition.lang = 'he-IL';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onresult = (event: any) => {
      const transcript = Array.from(event.results || [])
        .map((result: any) => result[0]?.transcript || '')
        .join(' ')
        .trim();
      if (transcript) setQuestion(transcript.slice(0, 350));
    };
    recognition.onerror = () => {
      setListening(false);
      showToast('לא הצלחנו לקלוט דיבור. נסו שוב.');
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const onPickImage = async (file?: File | null) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      showToast('אפשר לצרף JPG, PNG, WEBP או GIF.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('התמונה גדולה מדי. אפשר לצרף עד 8MB לפני הכיווץ.');
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      if (Math.ceil((compressed.data.length * 3) / 4) > 4 * 1024 * 1024) {
        showToast('גם אחרי הכיווץ התמונה גדולה מדי.');
        return;
      }
      setAttachedImage(compressed);
    } catch {
      showToast('לא הצלחנו לכווץ את התמונה.');
    }
  };

  const persistThread = async (thread: SavedThread): Promise<SavedThread> => {
    if (isClient || !fullMode || !remoteRef.current) {
      remoteRef.current = false;
      return thread;
    }
    const body = { title: thread.title, messages: stripMessages(thread.messages) };
    try {
      if (thread.id) {
        await axiosClient.put(`/ai/conversations/${thread.id}`, body);
        return thread;
      }
      const res = await axiosClient.post('/ai/conversations', body);
      const id = Number(res.data?.conversation?.id);
      if (!id) return thread;
      return {
        ...thread,
        id,
        localKey: `srv-${id}`,
        title: String(res.data?.conversation?.title || thread.title),
      };
    } catch (err: any) {
      const denied = String(err?.response?.data?.error || '');
      if (isConversationHistoryDenial(err?.response?.status, denied) || isClient) {
        remoteRef.current = false;
        return thread;
      }
      if (err?.response?.status === 403) throw err;
      remoteRef.current = false;
      return thread;
    }
  };

  const storeThread = (previousKey: string, saved: SavedThread, nextMessages: ChatMessage[]) => {
    const nextThread = { ...saved, messages: nextMessages };
    setThreads((prev) => {
      const exists = prev.some((thread) => thread.localKey === previousKey);
      return exists
        ? prev.map((thread) => (thread.localKey === previousKey ? nextThread : thread))
        : [nextThread, ...prev];
    });
    if (saved.localKey !== previousKey) setActiveKey(saved.localKey);
  };

  const applyQuota = (limitReached: boolean, remaining: number | null) => {
    if (typeof remaining === 'number') {
      setDailyRemaining(remaining);
      if (remaining <= 0) setDailyLimitReached(true);
    }
    if (limitReached) setDailyLimitReached(true);
  };

  const sendQuestion = async (textToAsk: string, imageFile?: AttachedImage | null) => {
    const clean = textToAsk.trim();
    const attachment = fullMode ? imageFile || null : null;
    if ((!clean && !attachment) || loading) return;
    if (isClient && dailyLimitReached) {
      showToast(CLIENT_DAILY_LIMIT_TEXT);
      return;
    }

    const display = clean || 'מה מופיע בתמונה?';
    const historyText = attachment ? `${display}\n[תמונה מצורפת]` : display;
    const updatedHistory = [...messages, { sender: 'USER' as const, text: historyText, imagePreview: attachment?.preview }];
    setMessages([...updatedHistory, { sender: 'ASSISTANT', text: '' }]);
    setQuestion('');
    setAttachedImage(null);
    setLoading(true);
    setMinimized(false);
    setDrawerOpen(false);
    dirtyRef.current = true;
    streamingRef.current = true;
    stopSpeaking();

    const payload = {
      question: display === 'מה מופיע בתמונה?' && !clean ? '' : display,
      image: attachment ? { mimeType: attachment.mimeType, data: attachment.data } : undefined,
      history: updatedHistory.slice(-6).map((message) => ({ sender: message.sender, text: message.text })),
      currentPath: window.location.pathname,
      stream: true,
    };
    const appendDelta = (delta: string) => {
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.sender === 'ASSISTANT') {
          next[next.length - 1] = { ...last, text: `${last.text}${delta}` };
        }
        return next;
      });
    };
    let assistantMessage: ChatMessage = {
      sender: 'ASSISTANT',
      text: 'לא הצלחתי להתחבר כרגע. נסה לשאול שוב בעוד רגע.',
    };
    let historyDenied = false;
    const connectionError = 'לא הצלחתי להתחבר כרגע. נסה לשאול שוב בעוד רגע.';
    try {
      const token = localStorage.getItem('token');
      const base = String(axiosClient.defaults.baseURL || '').replace(/\/$/, '');
      const response = await fetch(`${base}/ai/assistant`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const contentType = response.headers.get('content-type') || '';
      if (response.status === 403) {
        let serverError = '';
        let deniedAnswer = '';
        try {
          const denied = await response.json();
          serverError = String(denied?.error || '');
          deniedAnswer = String(denied?.answer || '');
        } catch {
          serverError = '';
        }
        if (isClient && isConversationHistoryDenial(403, serverError)) {
          historyDenied = true;
          throw new Error('history-denied');
        }
        if (isClient && deniedAnswer) {
          assistantMessage = { sender: 'ASSISTANT', text: deniedAnswer };
        } else {
          assistantMessage = {
            sender: 'ASSISTANT',
            text: serverError || (isClient
              ? 'עוזר קביעת התורים זמין ללקוחות מחוברים בלבד.'
              : 'אין הרשאה להשתמש בעוזר החכם.'),
          };
        }
      } else if (!response.ok) {
        throw new Error('stream-http');
      } else if (contentType.includes('text/event-stream') && response.body) {
        const result = await readAssistantStream(response, appendDelta);
        applyQuota(result.limitReached, result.dailyRemaining);
        assistantMessage = {
          sender: 'ASSISTANT',
          text: result.answer || 'לא התקבלה תשובה כרגע.',
          offerCopy: result.offerCopy,
        };
      } else {
        const data = await response.json();
        applyQuota(Boolean(data?.limitReached), typeof data?.dailyRemaining === 'number' ? data.dailyRemaining : null);
        assistantMessage = {
          sender: 'ASSISTANT',
          text: data?.answer || 'לא התקבלה תשובה כרגע.',
          offerCopy: Boolean(data?.offerCopy),
        };
      }
    } catch (err: any) {
      try {
        const res = await axiosClient.post('/ai/assistant', {
          question: payload.question,
          image: payload.image,
          history: payload.history,
          currentPath: payload.currentPath,
        });
        applyQuota(Boolean(res.data?.limitReached), typeof res.data?.dailyRemaining === 'number' ? res.data.dailyRemaining : null);
        assistantMessage = {
          sender: 'ASSISTANT',
          text: res.data?.answer || 'לא התקבלה תשובה כרגע.',
          offerCopy: Boolean(res.data?.offerCopy),
        };
      } catch (fallbackErr: any) {
        const deniedText = String(fallbackErr?.response?.data?.error || '');
        const deniedStatus = Number(fallbackErr?.response?.status || err?.response?.status || 0);
        const fallbackAnswer = String(fallbackErr?.response?.data?.answer || '');
        if (isClient && isConversationHistoryDenial(deniedStatus, deniedText)) {
          historyDenied = true;
          if (fallbackAnswer) assistantMessage = { sender: 'ASSISTANT', text: fallbackAnswer };
        } else if (deniedStatus === 403) {
          assistantMessage = {
            sender: 'ASSISTANT',
            text: deniedText || (isClient
              ? 'עוזר קביעת התורים זמין ללקוחות מחוברים בלבד.'
              : 'אין הרשאה להשתמש בעוזר החכם.'),
          };
        }
      }
    } finally {
      streamingRef.current = false;
      setLoading(false);
    }

    if (isClient && historyDenied && assistantMessage.text === connectionError) {
      assistantMessage = { sender: 'ASSISTANT', text: '' };
    }
    const nextMessages = [...updatedHistory, assistantMessage].filter((message, index, list) =>
      !(isClient && historyDenied && index === list.length - 1 && message.sender === 'ASSISTANT' && !message.text)
    );
    setMessages(nextMessages);
    const current = threadsRef.current.find((thread) => thread.localKey === activeKeyRef.current) || makeDraft(welcomeMessage);
    const updated: SavedThread = {
      ...current,
      title: current.customTitle ? current.title : threadTitle(nextMessages, current.title),
      customTitle: Boolean(current.customTitle),
      updatedAt: new Date().toISOString(),
      messages: nextMessages.map((message) => ({ sender: message.sender, text: message.text, offerCopy: message.offerCopy })),
    };
    if (isClient || !fullMode) {
      remoteRef.current = false;
      storeThread(current.localKey, updated, nextMessages);
      return;
    }
    try {
      const saved = await persistThread(updated);
      storeThread(current.localKey, { ...saved, messages: nextMessages }, nextMessages);
    } catch {
      showToast('לא הצלחנו לשמור את השיחה.');
    }
  };

  const startNewChat = () => {
    const current = threadsRef.current.find((thread) => thread.localKey === activeKeyRef.current);
    if (current && !current.messages.some((message) => message.sender === 'USER')) {
      setDrawerOpen(false);
      setMessages(current.messages.length ? current.messages : [{ sender: 'ASSISTANT', text: welcomeMessage }]);
      return;
    }
    const draft = makeDraft(welcomeMessage);
    setThreads((prev) => [draft, ...prev]);
    setActiveKey(draft.localKey);
    setMessages(draft.messages);
    setQuestion('');
    setAttachedImage(null);
    setDrawerOpen(false);
    stopSpeaking();
  };

  const openThread = (thread: SavedThread) => {
    setActiveKey(thread.localKey);
    setMessages(thread.messages.length ? thread.messages : [{ sender: 'ASSISTANT', text: welcomeMessage }]);
    setDrawerOpen(false);
    setQuestion('');
    setAttachedImage(null);
    stopSpeaking();
  };

  const removeThread = async (thread: SavedThread) => {
    const ok = await showConfirm({
      title: 'מחיקת שיחה',
      message: `למחוק את השיחה "${thread.title}"?`,
      confirmText: 'כן, מחק לצמיתות',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      if (!isClient && fullMode && remoteRef.current && thread.id) await axiosClient.delete(`/ai/conversations/${thread.id}`);
    } catch (err: any) {
      if (isClient || isConversationHistoryDenial(err?.response?.status, err?.response?.data?.error)) {
        remoteRef.current = false;
      } else if (err?.response?.status !== 404) {
        showToast(err.response?.data?.error || 'מחיקת השיחה נכשלה. השיחה נשארה שמורה.');
        return;
      }
    }
    const remaining = threadsRef.current.filter((item) => item.localKey !== thread.localKey && item.id !== thread.id);
    if (user?.id) writeLocalThreads(user.id, remaining);
    if (remaining.length === 0) {
      const draft = makeDraft(welcomeMessage);
      setThreads([draft]);
      setActiveKey(draft.localKey);
      setMessages(draft.messages);
      return;
    }
    setThreads(remaining);
    if (activeKeyRef.current === thread.localKey) {
      setActiveKey(remaining[0].localKey);
      setMessages(remaining[0].messages);
    }
  };

  const removeAllThreads = async () => {
    const ok = await showConfirm({
      title: 'מחיקת כל השיחות',
      message: 'למחוק את כל שיחות העוזר החכם? הפעולה אינה ניתנת לשחזור.',
      confirmText: 'כן, מחק לצמיתות',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      if (!isClient && fullMode && remoteRef.current) await axiosClient.delete('/ai/conversations');
    } catch (err: any) {
      if (isClient || isConversationHistoryDenial(err?.response?.status, err?.response?.data?.error)) {
        remoteRef.current = false;
      } else if (err?.response?.status !== 404) {
        showToast(err.response?.data?.error || 'מחיקת השיחות נכשלה. הן נשארו שמורות.');
        return;
      }
    }
    if (user?.id) localStorage.removeItem(storageKey(user.id));
    const draft = makeDraft(welcomeMessage);
    setThreads([draft]);
    setActiveKey(draft.localKey);
    setMessages(draft.messages);
    setDrawerOpen(false);
    stopSpeaking();
  };

  const saveThreadTitle = async (thread: SavedThread) => {
    const title = editingTitle.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!title) {
      showToast('יש להזין שם לשיחה.');
      return;
    }
    const updated: SavedThread = { ...thread, title, customTitle: true, updatedAt: new Date().toISOString() };
    try {
      if (!isClient && fullMode && remoteRef.current && thread.id) {
        await axiosClient.put(`/ai/conversations/${thread.id}`, { titleOnly: true, title });
      }
    } catch (err: any) {
      if (isClient || isConversationHistoryDenial(err?.response?.status, err?.response?.data?.error)) {
        remoteRef.current = false;
      } else {
        showToast(err.response?.data?.error || 'עריכת שם השיחה נכשלה.');
        return;
      }
    }
    setThreads((prev) => prev.map((item) => (item.localKey === thread.localKey ? updated : item)));
    if (user?.id) {
      const next = threadsRef.current.map((item) => (item.localKey === thread.localKey ? updated : item));
      writeLocalThreads(user.id, next);
    }
    setEditingKey('');
    setEditingTitle('');
  };

  const clearCurrent = async () => {
    const fresh: ChatMessage[] = [{ sender: 'ASSISTANT', text: 'השיחה נוקתה. במה אוכל לעזור לך עכשיו?' }];
    setMessages(fresh);
    stopSpeaking();
    const current = threadsRef.current.find((thread) => thread.localKey === activeKeyRef.current);
    if (!current) return;
    const updated: SavedThread = { ...current, title: 'שיחה חדשה', messages: fresh, updatedAt: new Date().toISOString() };
    try {
      const saved = await persistThread(updated);
      storeThread(current.localKey, saved, fresh);
    } catch {
      storeThread(current.localKey, updated, fresh);
    }
  };

  const beginResize = (edge: ResizeEdge) => (event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startSize = windowSizeRef.current;
    const startPos = windowPosRef.current;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      let width = startSize.width;
      let height = startSize.height;
      let x = startPos.x;
      let y = startPos.y;
      if (edge.includes('e')) width = startSize.width + dx;
      if (edge.includes('w')) {
        width = startSize.width - dx;
        x = startPos.x + dx;
      }
      if (edge.includes('s')) height = startSize.height + dy;
      if (edge.includes('n')) {
        height = startSize.height - dy;
        y = startPos.y + dy;
      }
      const rawWidth = width;
      const rawHeight = height;
      const nextSize = clampAiSize(width, height);
      if (edge.includes('w')) x += rawWidth - nextSize.width;
      if (edge.includes('n')) y += rawHeight - nextSize.height;
      const nextPos = clampAiPosition(x, y, nextSize.width, nextSize.height);
      windowSizeRef.current = nextSize;
      windowPosRef.current = nextPos;
      setWindowSize(nextSize);
      setWindowPos(nextPos);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const beginDrag = (event: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, label')) return;
    if (dragEndRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const startClientX = event.clientX;
    const startClientY = event.clientY;
    const origin = windowPosRef.current;
    const panel = panelRef.current;
    const width = panel?.offsetWidth || windowSizeRef.current.width;
    const height = panel?.offsetHeight || (minimized ? 52 : windowSizeRef.current.height);
    const move = (ev: PointerEvent | MouseEvent) => {
      const next = clampAiPosition(
        origin.x + (ev.clientX - startClientX),
        origin.y + (ev.clientY - startClientY),
        width,
        height,
      );
      windowPosRef.current = next;
      setWindowPos(next);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      dragEndRef.current = null;
    };
    dragEndRef.current = end;
    if ('pointerId' in event) {
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    } else {
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', end);
    }
  };

  const resizeHandles: { edge: ResizeEdge; className: string }[] = [
    { edge: 'n', className: 'top-0 left-3 right-3 h-2 cursor-ns-resize' },
    { edge: 's', className: 'bottom-0 left-3 right-3 h-2 cursor-ns-resize' },
    { edge: 'e', className: 'right-0 top-3 bottom-3 w-2 cursor-ew-resize' },
    { edge: 'w', className: 'left-0 top-3 bottom-3 w-2 cursor-ew-resize' },
    { edge: 'ne', className: 'top-0 right-0 h-4 w-4 cursor-nesw-resize border-t-2 border-r-2 border-slate-300 rounded-tr-xl' },
    { edge: 'nw', className: 'top-0 left-0 h-4 w-4 cursor-nwse-resize border-t-2 border-l-2 border-slate-300 rounded-tl-xl' },
    { edge: 'se', className: 'bottom-0 right-0 h-4 w-4 cursor-nwse-resize border-b-2 border-r-2 border-slate-300 rounded-br-xl' },
    { edge: 'sw', className: 'bottom-0 left-0 h-4 w-4 cursor-nesw-resize border-b-2 border-l-2 border-slate-300 rounded-bl-xl' },
  ];

  const showTyping = loading && messages[messages.length - 1]?.sender === 'ASSISTANT' && !messages[messages.length - 1]?.text;

  return (
    <div
      ref={panelRef}
      className="fixed z-[9999] max-w-[95vw] max-h-[88vh] pointer-events-auto"
      style={minimized
        ? { width: windowSize.width, left: windowPos.x, top: windowPos.y }
        : { width: windowSize.width, height: windowSize.height, left: windowPos.x, top: windowPos.y }}
      dir="rtl"
    >
      <div className={`relative bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col ${minimized ? '' : 'h-full min-h-0'}`}>
        <div
          className="bg-gradient-to-r from-blue-600 to-indigo-700 text-white px-3.5 py-2.5 flex items-center justify-between cursor-move select-none touch-none"
          title="גרור להזזת החלון"
          onPointerDown={beginDrag}
          onMouseDown={beginDrag}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black truncate">{isClient ? 'עוזר קביעת תורים' : isAdmin ? 'עוזר מנהל המערכת' : 'היועץ העסקי החכם'}</p>
              <p className="text-[10px] text-blue-100">{isClient ? 'קביעת תורים וגילוי עסקים' : 'מחובר לנתונים של התפקיד שלך בלבד'}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!minimized && (
              <>
                {fullMode && (
                  <>
                    <button
                      type="button"
                      title="שיחות שמורות"
                      onClick={() => setDrawerOpen((prev) => !prev)}
                      className="px-2 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold cursor-pointer"
                    >
                      שיחות
                    </button>
                    <button
                      type="button"
                      title="שיחה חדשה"
                      onClick={startNewChat}
                      className="px-2 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold cursor-pointer"
                    >
                      שיחה חדשה +
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="נקה שיחה"
                  onClick={clearCurrent}
                  className="px-2 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold cursor-pointer"
                >
                  נקה
                </button>
                {fullMode && (
                  <button
                    type="button"
                    title={expanded ? 'הקטן חלונית' : 'הגדל חלונית'}
                    onClick={() => {
                      const nextExpanded = !expanded;
                      setExpanded(nextExpanded);
                      setWindowSize(clampAiSize(nextExpanded ? 860 : 560, nextExpanded ? 720 : 480));
                    }}
                    className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center justify-center cursor-pointer"
                  >
                    {expanded ? '⤡' : '⤢'}
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              title={minimized ? 'הרחב חלונית' : 'מזער חלונית'}
              onClick={() => setMinimized((prev) => !prev)}
              className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-black flex items-center justify-center cursor-pointer"
            >
              {minimized ? '+' : '−'}
            </button>
            <button
              type="button"
              title="סגור"
              onClick={closeAssistant}
              className="w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {!minimized && (
          <>
            <div className="relative flex-1 min-h-0 p-3 overflow-y-auto space-y-2.5 bg-slate-50/70">
              {messages.map((msg, idx) => (
                <div key={`${activeKey}-${idx}`} className={`flex ${msg.sender === 'USER' ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[88%] px-3 py-2 rounded-2xl leading-relaxed whitespace-pre-line ${
                      fullMode && expanded ? 'text-sm' : 'text-xs'
                    } ${
                      msg.sender === 'USER'
                        ? 'bg-blue-600 text-white font-semibold rounded-tr-sm'
                        : 'bg-white text-slate-800 border border-slate-200 shadow-xs rounded-tl-sm'
                    }`}
                  >
                    {msg.imagePreview && (
                      <img src={msg.imagePreview} alt="תמונה שנשלחה" className="mb-2 max-h-36 rounded-xl object-cover" />
                    )}
                    {msg.text}
                    {msg.sender === 'ASSISTANT' && (
                      <div className="mt-1.5 pt-1 border-t border-slate-100 flex justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => speakReply(msg.text, idx)}
                          className="text-[10px] font-bold text-slate-400 hover:text-blue-600 cursor-pointer"
                        >
                          {speakingIndex === idx ? 'הפסק הקראה' : 'הקרא'}
                        </button>
                        {msg.offerCopy && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(msg.text);
                              showToast('התשובה הועתקה ללוח!');
                            }}
                            className="text-[10px] font-bold text-slate-400 hover:text-blue-600 cursor-pointer"
                          >
                            📋 העתק טקסט
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {showTyping && (
                <div className="flex justify-end" aria-label="מכין תשובה">
                  <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-3 py-2.5 flex items-center gap-1 shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '0ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '150ms' }} />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: '300ms' }} />
                  </div>
                </div>
              )}
              <div ref={bottomRef} />

              {fullMode && drawerOpen && (
                <div className="absolute inset-0 z-10 bg-white flex flex-col">
                  <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                    <p className="text-sm font-black text-slate-900">שיחות שמורות</p>
                    <button type="button" onClick={startNewChat} className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-black cursor-pointer">
                      שיחה חדשה +
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto">
                    {threads.length === 0 ? (
                      <p className="p-4 text-xs text-slate-400">אין שיחות שמורות עדיין.</p>
                    ) : threads.map((thread) => (
                      <div key={thread.localKey} className={`flex items-center gap-2 px-3 py-2.5 border-b border-slate-50 ${thread.localKey === activeKey ? 'bg-blue-50' : ''}`}>
                        {editingKey === thread.localKey ? (
                          <form
                            className="flex-1 min-w-0 flex items-center gap-1"
                            onSubmit={(event) => {
                              event.preventDefault();
                              saveThreadTitle(thread);
                            }}
                          >
                            <input
                              value={editingTitle}
                              onChange={(event) => setEditingTitle(event.target.value)}
                              maxLength={80}
                              className="flex-1 min-w-0 px-2 py-1 border border-slate-200 rounded-lg text-xs font-bold"
                              aria-label="עריכת שם שיחה"
                            />
                            <button type="submit" className="text-[10px] font-black text-blue-700 cursor-pointer shrink-0">שמירה</button>
                          </form>
                        ) : (
                          <button type="button" onClick={() => openThread(thread)} className="flex-1 min-w-0 text-right cursor-pointer">
                            <p className="text-xs font-black text-slate-900 truncate">{thread.title}</p>
                            <p className="text-[10px] font-bold text-slate-400 mt-0.5">{formatThreadDate(thread.updatedAt || thread.createdAt)}</p>
                          </button>
                        )}
                        <button
                          type="button"
                          title="עריכת שם שיחה"
                          onClick={() => {
                            setEditingKey(thread.localKey);
                            setEditingTitle(thread.title);
                          }}
                          className="text-[10px] font-black text-slate-600 cursor-pointer shrink-0"
                        >
                          עריכת שם שיחה
                        </button>
                        <button type="button" onClick={() => removeThread(thread)} className="text-[10px] font-black text-red-600 cursor-pointer shrink-0">
                          מחק
                        </button>
                      </div>
                    ))}
                  </div>
                  <button type="button" onClick={removeAllThreads} className="m-3 px-3 py-2 rounded-xl bg-red-50 text-red-700 border border-red-100 text-[11px] font-black cursor-pointer">
                    מחיקת כל השיחות
                  </button>
                </div>
              )}
            </div>

            <div className="px-2.5 py-1.5 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
              {quickQuestions.map((qText) => (
                <button
                  key={qText}
                  type="button"
                  onClick={() => sendQuestion(qText)}
                  disabled={isClient && dailyLimitReached}
                  className="px-2.5 py-1 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 rounded-full text-[10px] font-bold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
                >
                  {qText}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion(question, attachedImage);
              }}
              className="p-2 bg-white border-t border-slate-100 space-y-1.5"
            >
              {isClient && dailyRemaining !== null && (
                <p className="px-1 text-[10px] font-bold text-slate-500">
                  {dailyRemaining > 0 ? `נותרו ${dailyRemaining} הודעות להיום` : 'המכסה היומית נוצלה. אפשר להמשיך מחר.'}
                </p>
              )}
              {fullMode && attachedImage && (
                <div className="flex items-center gap-2 px-1">
                  <img src={attachedImage.preview} alt="תצוגה מקדימה" className="h-10 w-10 rounded-lg object-cover border border-slate-200" />
                  <span className="text-[10px] font-bold text-slate-500">תמונה כווצה ומוכנה לשליחה</span>
                  <button type="button" onClick={() => setAttachedImage(null)} className="text-[10px] font-black text-red-600 cursor-pointer">הסר</button>
                </div>
              )}
              <div className="flex items-center gap-1.5">
                {fullMode && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      className="hidden"
                      onChange={(event) => {
                        onPickImage(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      title="צרף תמונה"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-black cursor-pointer"
                    >
                      🖼️
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title={listening ? 'עצור הכתבה' : 'הכתבה קולית'}
                  onClick={toggleDictation}
                  className={`w-8 h-8 rounded-xl text-sm font-black cursor-pointer ${listening ? 'bg-red-600 text-white' : 'bg-slate-100 hover:bg-slate-200 text-slate-700'}`}
                >
                  🎤
                </button>
                <input
                  type="text"
                  maxLength={350}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder={isClient ? 'שאלה על עסק, שירות או קביעת תור...' : isAdmin ? 'שאלה, הכתבה או תמונה למנהל המערכת...' : 'בקש ניסוח הודעה, ניתוח יומן או עזרה...'}
                  className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={(!question.trim() && !(fullMode && attachedImage)) || loading || (isClient && dailyLimitReached)}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl transition-colors cursor-pointer"
                >
                  שלח
                </button>
              </div>
            </form>
          </>
        )}
      </div>
      {!minimized && resizeHandles.map((handle) => (
        <div
          key={handle.edge}
          role="separator"
          aria-label="שינוי גודל החלון"
          title="גרור לשינוי גודל"
          onPointerDown={beginResize(handle.edge)}
          className={`absolute z-20 ${handle.className}`}
        />
      ))}
    </div>
  );
};
