import { Router } from 'express';
import { ReceiptController } from '../Controllers/receiptController';
import { authMiddleware } from '../Middlewares/authMiddleware';

const router = Router();

const optionalAuth = (req: any, res: any, next: any) => {
  if (String(req.query?.token || '').trim()) return next();
  if (!req.headers.authorization && !req.headers.cookie) return next();
  return authMiddleware(req, res, next);
};

router.get('/:receiptNumber', optionalAuth, ReceiptController.getReceipt);
router.get('/:receiptNumber/download', optionalAuth, ReceiptController.downloadReceipt);
router.post('/:receiptNumber/resend-email', authMiddleware, ReceiptController.resendEmail);

export default router;
