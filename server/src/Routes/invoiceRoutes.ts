import { Router } from 'express';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { InvoiceController } from '../Controllers/invoiceController';

const router = Router();

router.get('/my', authMiddleware, InvoiceController.getMyInvoices);
router.post('/create', authMiddleware, InvoiceController.createInvoice);
router.post('/gateway-notify', InvoiceController.gatewayNotify);
router.post('/:id/payment-link', authMiddleware, InvoiceController.createPaymentLink);
router.post('/:id/sandbox-confirm', authMiddleware, InvoiceController.confirmSandboxPayment);

export default router;
