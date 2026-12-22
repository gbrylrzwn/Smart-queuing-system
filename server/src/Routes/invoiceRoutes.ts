import { Router } from 'express';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';
import { InvoiceController } from '../Controllers/invoiceController';

const router = Router();

router.get('/my', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), InvoiceController.getMyInvoices);
router.post('/create', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), InvoiceController.createInvoice);
router.post('/gateway-notify', InvoiceController.gatewayNotify);
router.post('/:id/payment-link', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), InvoiceController.createPaymentLink);
router.post('/:id/sandbox-confirm', authMiddleware, roleMiddleware(['BUSINESS_OWNER']), InvoiceController.confirmSandboxPayment);

export default router;
