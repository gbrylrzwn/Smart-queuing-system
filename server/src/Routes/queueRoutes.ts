import { Router } from 'express';
import { QueueAddonController } from '../Controllers/queueAddonController';

const router = Router();

router.post('/display-login', QueueAddonController.loginDisplay);
router.post('/display-unlock/:businessId', QueueAddonController.unlockDisplay);
router.get('/waiting-room/:businessId', QueueAddonController.getWaitingRoom);
router.get('/kiosk/:businessId', QueueAddonController.getKiosk);
router.post('/kiosk/:businessId/otp', QueueAddonController.sendKioskOtp);
router.post('/kiosk/:businessId/verify', QueueAddonController.verifyKioskOtp);
router.post('/kiosk/:businessId/walk-in', QueueAddonController.bookKioskWalkIn);

export default router;
