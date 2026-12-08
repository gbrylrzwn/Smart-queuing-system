import { Router } from 'express';
import { StaffAuthController } from '../Controllers/staffAuthController';
import { authMiddleware } from '../Middlewares/authMiddleware';

const router = Router();

// ניהול גישת עובדים ע"י בעל העסק
router.post('/provision/:staffId', authMiddleware, StaffAuthController.provisionStaffAccount);
router.delete('/revoke/:staffId', authMiddleware, StaffAuthController.revokeStaffAccount);

// אזור אישי מאובטח לאיש הצוות
router.get('/my-dashboard', authMiddleware, StaffAuthController.getMyStaffDashboard);
router.get('/my-history', authMiddleware, StaffAuthController.getMyHistory);
router.delete('/my-history/trash', authMiddleware, StaffAuthController.emptyMyHistoryTrash);
router.post('/my-history/:appointmentId/restore', authMiddleware, StaffAuthController.restoreMyHistoryRow);
router.delete('/my-history/:appointmentId', authMiddleware, StaffAuthController.hideMyHistoryRow);
router.delete('/my-account', authMiddleware, StaffAuthController.deleteMyStaffAccount);
router.put('/my-schedule', authMiddleware, StaffAuthController.updateMySchedule);
router.patch('/appointments/:appointmentId/status', authMiddleware, StaffAuthController.updateMyAppointmentStatus);
router.patch('/appointments/:appointmentId/unpaid', authMiddleware, StaffAuthController.setMyAppointmentUnpaid);

export default router;
