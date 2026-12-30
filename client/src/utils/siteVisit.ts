const VISITOR_KEY = 'sq_visitor_id';
const SESSION_VISIT_KEY = 'sq_visit_day';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DUPLICATE_WINDOW_MS = 1500;

let lastTrackedKey = '';
let lastTrackedAt = 0;

function createVisitorId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

function jerusalemToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** מנהל המערכת לא נמדד, כדי שכניסות ללוח הבקרה לא ייספרו כתנועת מבקרים. */
function isSuperAdminSession(): boolean {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return false;
    return JSON.parse(raw)?.role === 'SUPER_ADMIN';
  } catch {
    return false;
  }
}

/** מזהה אנונימי קבוע בדפדפן, לכל גולש כולל מי שלא נרשם. */
export function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY) || '';
    if (UUID_RE.test(existing)) return existing;
    const created = createVisitorId();
    localStorage.setItem(VISITOR_KEY, created);
    return created;
  } catch {
    return createVisitorId();
  }
}

/** ביקור חדש: טאב/דפדפן חדש, או יום חדש באותו טאב. */
function consumeNewVisitFlag(): boolean {
  const today = jerusalemToday();
  try {
    const existing = sessionStorage.getItem(SESSION_VISIT_KEY);
    if (existing === today) return false;
    sessionStorage.setItem(SESSION_VISIT_KEY, today);
    return true;
  } catch {
    return true;
  }
}

function currentPath(path?: string): string {
  const raw = path || window.location.pathname || '/';
  return raw.startsWith('/') ? raw.slice(0, 180) : '/';
}

/** דיווח כניסה או צפייה. לא נספר SUPER_ADMIN. */
export function trackSiteVisit(path?: string): void {
  if (isSuperAdminSession()) return;

  const pagePath = currentPath(path);
  const now = Date.now();
  let token = '';
  try {
    token = localStorage.getItem('token') || '';
  } catch {
    token = '';
  }
  const trackKey = `${pagePath}:${token ? 'auth' : 'anon'}`;
  if (trackKey === lastTrackedKey && now - lastTrackedAt < DUPLICATE_WINDOW_MS) return;
  lastTrackedKey = trackKey;
  lastTrackedAt = now;

  const visitorId = getOrCreateVisitorId();
  const isNewVisit = consumeNewVisitFlag();
  const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  fetch(`${base}/analytics/visit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ visitorId, path: pagePath, isNewVisit }),
    keepalive: true,
    credentials: 'omit',
  }).catch(() => undefined);
}
