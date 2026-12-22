import { clearApiCache } from '../api/requestCache';

const LOCAL_SESSION_KEYS = new Set([
  'token',
  'user',
  'favoriteBusinessIds',
  'recentBusinesses',
  'recentBusinessIds',
]);

const isLocalSessionKey = (key: string): boolean =>
  LOCAL_SESSION_KEYS.has(key) || key.startsWith('smartqueue-ai-conversations:');

/**
 * מוחק טוקן, פרטי משתמש ומטמון מקומי.
 * sessionStorage מתנקה במלואו, חוץ מהודעת authFlash שמוצגת במסך ההתחברות הבא.
 */
export function clearClientStorage(): void {
  const authFlash = sessionStorage.getItem('authFlash');

  const localKeys: string[] = [];
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key) localKeys.push(key);
  }
  for (const key of localKeys) {
    if (isLocalSessionKey(key)) localStorage.removeItem(key);
  }

  sessionStorage.clear();
  clearApiCache();
  if (authFlash) sessionStorage.setItem('authFlash', authFlash);
}
