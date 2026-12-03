import { Router } from 'express';
import { QueueAddonController } from '../Controllers/queueAddonController';

const router = Router();

router.get('/waiting-room/:businessId', QueueAddonController.getWaitingRoom);
router.get('/kiosk/:businessId', QueueAddonController.getKiosk);
router.post('/kiosk/:businessId/ticket', QueueAddonController.issueKioskTicket);

export default router;
