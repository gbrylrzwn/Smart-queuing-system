import { Router } from 'express';
import { QueueAddonController } from '../Controllers/queueAddonController';
import {
  authLimiter,
  bookingLimiter,
  displayUnlockLimiter,
  kioskOtpLimiter,
} from '../Middlewares/rateLimiters';

const router = Router();

router.post('/display-login', displayUnlockLimiter, QueueAddonController.loginDisplay);
router.post('/display-unlock/:businessId', displayUnlockLimiter, QueueAddonController.unlockDisplay);
router.get('/waiting-room/:businessId', QueueAddonController.getWaitingRoom);
router.get('/kiosk/:businessId', QueueAddonController.getKiosk);
router.post('/kiosk/:businessId/otp', kioskOtpLimiter, QueueAddonController.sendKioskOtp);
router.post('/kiosk/:businessId/verify', authLimiter, QueueAddonController.verifyKioskOtp);
router.post('/kiosk/:businessId/walk-in', bookingLimiter, QueueAddonController.bookKioskWalkIn);

export default router;
