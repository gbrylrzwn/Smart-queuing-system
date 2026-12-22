import { Router } from 'express';
import { SmartBiController } from '../Controllers/smartBiController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';

const router = Router();

router.post('/no-show/:appointmentId', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), SmartBiController.markNoShow);
router.post('/reset-reliability/:clientId', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), SmartBiController.resetClientReliability);
router.get('/gap-candidates', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), SmartBiController.getGapCandidates);
router.post('/send-flash-offer', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), SmartBiController.sendFlashOffer);

export default router;
