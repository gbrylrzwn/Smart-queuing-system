import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { extractApproxLocation, recordDailyVisit } from '../Services/siteTraffic';
import { loadUserAccess } from '../Services/userAccessCache';
import { readAuthCookie } from '../Utils/authSession';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * מזהה קריאה של מנהל מערכת מחובר. טוקן חסר או לא תקין נשאר דיווח אנונימי.
 * התפקיד נבדק גם מול המסד, כדי שטוקן ישן אחרי העברת בעלות לא ידלג על ספירה של משתמש רגיל.
 */
function readCallerToken(req: Request): string {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice('Bearer '.length).trim();
  return readAuthCookie(req) || '';
}

async function decodeCaller(req: Request): Promise<{ userId: number; role: string } | null> {
  const token = readCallerToken(req);
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;

  try {
    const decoded = jwt.verify(token, secret) as {
      role?: string;
      userId?: number;
      id?: number;
    };
    const userId = Number(decoded.userId || decoded.id);
    if (!Number.isInteger(userId) || userId <= 0) return null;
    const access = await loadUserAccess(userId);
    if (!access.exists) return null;
    return { userId, role: String(access.role || decoded.role || '') };
  } catch {
    return null;
  }
}

async function isSuperAdminCaller(req: Request): Promise<boolean> {
  const caller = await decodeCaller(req);
  return Boolean(caller && caller.role === 'SUPER_ADMIN');
}

/**
 * POST /api/analytics/visit
 * דיווח כניסה או צפייה אנונימיים. בוטים ומנהל מערכת (SUPER_ADMIN) לא נספרים.
 */
export const recordVisit = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const visitorId = String(req.body?.visitorId || '').trim();
    const path = String(req.body?.path || '').trim();
    if (!UUID_RE.test(visitorId)) {
      res.status(400).json({ error: 'מזהה מבקר לא תקין.' });
      return;
    }
    if (!path.startsWith('/') || path.startsWith('//') || path.length > 200) {
      res.status(400).json({ error: 'נתיב דף לא תקין.' });
      return;
    }

    if (await isSuperAdminCaller(req)) {
      res.status(204).end();
      return;
    }

    const isNewVisit = req.body?.isNewVisit !== false;
    const caller = await decodeCaller(req);
    await recordDailyVisit(visitorId, String(req.headers['user-agent'] || ''), isNewVisit, {
      userId: caller && caller.role !== 'SUPER_ADMIN' ? caller.userId : null,
      location: extractApproxLocation(req.headers),
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};
