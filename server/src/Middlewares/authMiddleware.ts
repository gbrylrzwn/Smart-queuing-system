// server/src/Middlewares/authMiddleware.ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { loadUserAccess, BLOCKED_ACCOUNT_RESPONSE } from '../Services/userAccessCache';
import { enforceSuperAdminSessionDevice, normalizeDeviceId } from '../Services/adminDeviceGuard';
import { readAuthCookie } from '../Utils/authSession';

interface DecodedToken {
  userId?: number;
  id?: number;
  staffId?: number;
  role?: string;
}

/**
 * Middleware לאימות תוקף טוקן ה-JWT וחסימת משתמשים לא מחוברים
 */
export const authMiddleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const token = bearerToken || readAuthCookie(req) || '';

    if (!token) {
       res.status(401).json({ error: 'Access denied. No token provided.' });
       return;
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      res.status(500).json({ error: 'Server configuration error.' });
      return;
    }

    const decoded = jwt.verify(token, jwtSecret) as DecodedToken;
    const role = String(decoded.role || '');
    const userId = Number(decoded.userId || decoded.id);
    const staffId = Number(decoded.staffId);
    const resolvedUserId = Number.isFinite(userId) && userId > 0 ? userId : 0;
    const resolvedStaffId = Number.isFinite(staffId) && staffId > 0 ? staffId : 0;

    if (!role || (!resolvedUserId && !(role === 'STAFF' && resolvedStaffId))) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }

    if (resolvedUserId) {
      const access = await loadUserAccess(resolvedUserId);
      if (!access.exists) {
        res.status(401).json({ error: 'Invalid or expired token.' });
        return;
      }
      if (access.isBlocked) {
        res.status(403).json(BLOCKED_ACCOUNT_RESPONSE);
        return;
      }
      // אחרי העברת בעלות הטוקן הישן עדיין נושא SUPER_ADMIN. בודקים מול מסד הנתונים כדי לנתק את הסשן.
      if (role === 'SUPER_ADMIN' && access.role !== 'SUPER_ADMIN') {
        res.status(401).json({ error: 'ההתחברות למנהל המערכת אינה בתוקף. יש להתחבר מחדש.' });
        return;
      }
      if (role === 'SUPER_ADMIN') {
        const deviceGate = await enforceSuperAdminSessionDevice({
          deviceId: normalizeDeviceId(req.headers['x-device-id']),
          userAgent: String(req.headers['user-agent'] || ''),
          userId: resolvedUserId,
        });
        if (!deviceGate.ok) {
          res.status(403).json(deviceGate.body);
          return;
        }
      }
    }

    // הנגשת המזהה תחת שני המפתחות (id ו-userId) במקביל לסנכרון מלא.
    // טוקן STAFF יכול לשאת staffId לצד userId — שומרים את שניהם לזרימת יומן Google.
    (req as any).user = {
      id: resolvedUserId,
      userId: resolvedUserId,
      ...(resolvedStaffId ? { staffId: resolvedStaffId } : {}),
      role,
    };

    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ error: 'Invalid or expired token.' });
      return;
    }
    console.error('authMiddleware failed:', error);
    res.status(500).json({ error: 'שגיאה זמנית באימות החיבור.' });
  }
};
