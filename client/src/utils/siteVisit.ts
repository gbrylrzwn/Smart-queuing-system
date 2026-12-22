const VISITOR_KEY = 'sq_visitor_id';
const SESSION_KEY = 'sq_visit_sent';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

/** דיווח כניסה אחד לכל סשן, בלי באנר עוגיות ובלי תלות בהסכמה. לא נספר SUPER_ADMIN. */
export function trackSiteVisit(): void {
  if (isSuperAdminSession()) return;

  try {
    if (sessionStorage.getItem(SESSION_KEY) === '1') return;
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    return;
  }

  const visitorId = getOrCreateVisitorId();
  const path = window.location.pathname.startsWith('/') ? window.location.pathname.slice(0, 180) : '/';
  const base = (process.env.REACT_APP_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = localStorage.getItem('token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // בלי טוקן הדיווח נשאר אנונימי והשרת סופר אותו כרגיל
  }

  fetch(`${base}/analytics/visit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ visitorId, path }),
    keepalive: true,
    credentials: 'omit',
  }).catch(() => undefined);
}
