import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { recordVisit } from '../Controllers/analyticsController';

const router = Router();

const visitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'יותר מדי דיווחי כניסה נשלחו מכתובת זו. נסה שוב מאוחר יותר.' },
});

router.post('/visit', visitLimiter, recordVisit);

export default router;
