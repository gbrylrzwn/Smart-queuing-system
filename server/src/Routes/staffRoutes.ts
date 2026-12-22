import { Router } from 'express';
import { StaffAuthController } from '../Controllers/staffAuthController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';

const router = Router();

// ניהול גישת עובדים ע"י בעל העסק
router.post('/provision/:staffId', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), StaffAuthController.provisionStaffAccount);
router.delete('/revoke/:staffId', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), StaffAuthController.revokeStaffAccount);

// אזור אישי מאובטח לאיש הצוות
router.get('/my-dashboard', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.getMyStaffDashboard);
router.get('/my-history', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.getMyHistory);
router.delete('/my-history/trash', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.emptyMyHistoryTrash);
router.post('/my-history/:appointmentId/restore', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.restoreMyHistoryRow);
router.delete('/my-history/:appointmentId', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.hideMyHistoryRow);
router.delete('/my-account', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.deleteMyStaffAccount);
router.put('/my-schedule', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.updateMySchedule);
router.patch('/appointments/:appointmentId/status', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.updateMyAppointmentStatus);
router.patch('/appointments/:appointmentId/unpaid', authMiddleware, roleMiddleware(['STAFF']), StaffAuthController.setMyAppointmentUnpaid);

export default router;
