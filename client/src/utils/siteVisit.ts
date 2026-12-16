const VISITOR_KEY = 'sq_visitor_id';
const SESSION_KEY = 'sq_visit_sent';
const CONSENT_KEY = 'sq_cookie_consent';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CookieConsent = 'all' | 'essential';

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

export function readCookieConsent(): CookieConsent | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    if (value === 'all' || value === 'essential') return value;
    return null;
  } catch {
    return null;
  }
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

/** מזהה אנונימי קבוע בדפדפן. נוצר רק אחרי הסכמה למדידת תנועה. */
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

/** דיווח כניסה אחד לכל סשן. רץ רק כשההסכמה היא «אישור הכל», ולא עבור SUPER_ADMIN. */
export function trackSiteVisit(): void {
  if (isSuperAdminSession()) return;
  if (readCookieConsent() !== 'all') return;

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

export function setCookieConsent(value: CookieConsent): void {
  try {
    localStorage.setItem(CONSENT_KEY, value);
    if (value === 'essential') localStorage.removeItem(VISITOR_KEY);
  } catch {
    return;
  }
  if (value === 'all') trackSiteVisit();
}
