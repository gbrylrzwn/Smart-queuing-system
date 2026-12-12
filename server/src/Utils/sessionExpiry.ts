import type { SignOptions } from 'jsonwebtoken';

/** תוקף JWT לפי רגישות התפקיד: מנהל מערכת קצר, צוות העסק ליום עבודה, לקוח ליממה. */
export function sessionExpiresIn(role: string | null | undefined): SignOptions['expiresIn'] {
  if (role === 'SUPER_ADMIN') return '4h';
  if (role === 'BUSINESS_OWNER' || role === 'STAFF') return '12h';
  return '24h';
}
