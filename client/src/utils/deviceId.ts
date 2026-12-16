const DEVICE_KEY = 'sq_device_id';

const createDeviceId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
};

/** מזהה דפדפן יציב לקישור מכשיר. לא נמחק ביציאה מהחשבון. */
export function getOrCreateDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY) || '';
    if (/^[A-Za-z0-9_-]{16,80}$/.test(existing)) return existing;
    const created = createDeviceId();
    localStorage.setItem(DEVICE_KEY, created);
    return created;
  } catch {
    return createDeviceId();
  }
}
