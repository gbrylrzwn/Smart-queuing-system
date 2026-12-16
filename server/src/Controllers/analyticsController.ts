import { Request, Response, NextFunction } from 'express';
import { recordDailyVisit } from '../Services/siteTraffic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/analytics/visit
 * דיווח כניסה אנונימי. בוטים מסוננים לפי User-Agent ולא נספרים.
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

    await recordDailyVisit(visitorId, String(req.headers['user-agent'] || ''));
    res.status(204).end();
  } catch (error) {
    next(error);
  }
};
