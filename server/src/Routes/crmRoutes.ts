import { Router } from 'express';
import { CrmController } from '../Controllers/crmController';
import { PackageController } from '../Controllers/packageController';
import { authMiddleware } from '../Middlewares/authMiddleware';

const router = Router();

router.get('/business/:businessId/client/:clientId', authMiddleware, CrmController.getClientFile);
router.post('/notes', authMiddleware, CrmController.addClientNote);
router.delete('/notes/:id', authMiddleware, CrmController.deleteClientNote);
router.post('/forms', authMiddleware, CrmController.submitSignedForm);

// כרטיסיות טיפולים ומנויים ללקוחות
router.get('/packages/business/:businessId', PackageController.getBusinessPackages);
router.post('/packages/business', authMiddleware, PackageController.createServicePackage);
router.delete('/packages/business/:id', authMiddleware, PackageController.deleteServicePackage);
router.post('/packages/assign', authMiddleware, PackageController.assignClientPackage);
router.get('/packages/my', authMiddleware, PackageController.getMyActivePackages);

export default router;
