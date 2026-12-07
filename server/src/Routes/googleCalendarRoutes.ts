import { Router, Request, Response, NextFunction } from 'express';
import { GoogleCalendarController } from '../Controllers/googleCalendarController';
import { authMiddleware } from '../Middlewares/authMiddleware';

const router = Router();

const allowCalendarConnect = (req: Request, res: Response, next: NextFunction): void => {
  const user = (req as any).user || {};
  const role = String(user.role || '');
  const staffId = Number(user.staffId);
  if (role === 'BUSINESS_OWNER' || role === 'STAFF' || (Number.isFinite(staffId) && staffId > 0)) {
    next();
    return;
  }
  res.status(403).json({ error: 'Access denied. You do not have permission to access this resource.' });
};

router.get('/auth-url', authMiddleware, allowCalendarConnect, GoogleCalendarController.getAuthUrl);
router.get('/callback', GoogleCalendarController.handleCallback);

export default router;
