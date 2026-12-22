import { Router } from 'express';
import { CrmController } from '../Controllers/crmController';
import { PackageController } from '../Controllers/packageController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';

const router = Router();

router.get('/business/:businessId/client/:clientId', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), CrmController.getClientFile);
router.post('/notes', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), CrmController.addClientNote);
router.delete('/notes/:id', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), CrmController.deleteClientNote);
router.post('/forms', authMiddleware, roleMiddleware(['CLIENT']), CrmController.submitSignedForm);

// כרטיסיות טיפולים ומנויים ללקוחות
router.get('/packages/business/:businessId', PackageController.getBusinessPackages);
router.post('/packages/business', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), PackageController.createServicePackage);
router.delete('/packages/business/:id', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), PackageController.deleteServicePackage);
router.post('/packages/assign', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), PackageController.assignClientPackage);
router.get('/packages/my', authMiddleware, roleMiddleware(['CLIENT']), PackageController.getMyActivePackages);

export default router;
