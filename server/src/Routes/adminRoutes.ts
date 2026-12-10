import { Router } from 'express';
import { AdminController } from '../Controllers/adminController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';

const router = Router();

router.get('/overview', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getSystemOverview);
router.put('/businesses/:id/subscription', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateBusinessSubscription);
router.put('/businesses/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateBusinessDetails);
router.get('/businesses/:id/packages', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getBusinessPackages);
router.put('/packages/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updatePackageStatus);
router.put('/support/read', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.markSupportRead);
router.get('/support/unread-count', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getSupportUnreadCount);
router.get('/support/threads', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.listSupportThreads);
router.get('/support/conversations', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.listSupportConversations);
router.get('/support/businesses/:businessId', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getSupportBusinessConversation);
router.post('/support/businesses/:businessId/reply', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.replyToSupportBusiness);
router.post('/support/businesses/:businessId/suggest-reply', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.suggestSupportReply);
router.put('/support/businesses/:businessId/status', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateSupportBusinessStatus);
router.delete('/support/businesses/:businessId', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.deleteSupportBusiness);
router.delete('/support/alerts/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.deleteSupportAlert);
router.get('/activity', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getActivityHistory);
router.delete('/activity', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.clearActivityHistory);
router.delete('/activity/trash', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.purgeActivityTrash);
router.post('/activity/:id/restore', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.restoreActivityEntry);
router.delete('/activity/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.deleteActivityEntry);
router.get('/sms-provider-alert', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getSmsProviderAlert);
router.get('/sms-provider-balance', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getSmsProviderBalance);
router.put('/sms-manual-pool', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateManualSmsPool);
router.post('/sms-provider-alert/reset', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.resetSmsProviderAlert);
router.post('/support/businesses/:businessId/approve-sms-quota', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.approveSmsQuotaRequest);
router.post('/support/threads/:id/reply', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.replyToSupportThread);
router.put('/support/threads/:id/status', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateSupportThreadStatus);
router.put('/support/threads/:id/read', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.markSupportThreadRead);
router.get('/financial-report', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getFinancialReport);
router.get('/expenses', authMiddleware, roleMiddleware(['SUPER_ADMIN', 'ADMIN']), AdminController.listExpenses);
router.post('/expenses', authMiddleware, roleMiddleware(['SUPER_ADMIN', 'ADMIN']), AdminController.createExpense);
router.put('/expenses/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN', 'ADMIN']), AdminController.updateExpense);
router.delete('/expenses/:id', authMiddleware, roleMiddleware(['SUPER_ADMIN', 'ADMIN']), AdminController.deleteExpense);
router.get('/settings', AdminController.getSystemSettings);

router.put('/settings', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updateSystemSettings);
router.get('/billing', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.getBillingHistory);
router.post('/billing', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.createPlatformPayment);
router.put('/billing/:id/status', authMiddleware, roleMiddleware(['SUPER_ADMIN']), AdminController.updatePaymentStatus);

export default router;
