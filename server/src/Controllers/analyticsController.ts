import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { recordDailyVisit } from '../Services/siteTraffic';
import { loadUserAccess } from '../Services/userAccessCache';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * מזהה קריאה של מנהל מערכת מחובר. טוקן חסר או לא תקין נשאר דיווח אנונימי.
 * התפקיד נבדק גם מול המסד, כדי שטוקן ישן אחרי העברת בעלות לא ידלג על ספירה של משתמש רגיל.
 */
async function isSuperAdminCaller(req: Request): Promise<boolean> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return false;
  const secret = process.env.JWT_SECRET;
  if (!secret) return false;

  try {
    const decoded = jwt.verify(header.slice('Bearer '.length).trim(), secret) as {
      role?: string;
      userId?: number;
      id?: number;
    };
    if (String(decoded.role || '') !== 'SUPER_ADMIN') return false;
    const userId = Number(decoded.userId || decoded.id);
    if (!Number.isInteger(userId) || userId <= 0) return false;
    const access = await loadUserAccess(userId);
    return access.exists && access.role === 'SUPER_ADMIN';
  } catch {
    return false;
  }
}

/**
 * POST /api/analytics/visit
 * דיווח כניסה אנונימי. בוטים ומנהל מערכת (SUPER_ADMIN) לא נספרים — לא כביקור ולא כצפייה בדף.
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

    await recordDailyVisit(visitorId, String(req.headers['user-agent'] || ''));
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};
