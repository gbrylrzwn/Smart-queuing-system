import prisma from '../Config/db';
import { NotificationService } from './notificationService';
import { notifySuperAdmins } from './adminNotificationService';
import { SmsService } from './smsService';
import {
  activateBusinessPaidCycle,
  buildPaymentReceipt,
  purchasedSmsQuantity,
  selectionFromPayment,
} from './subscriptionCycle';
import { emailDigitalReceipt, issueDigitalReceipt, serializeReceipt } from './digitalReceiptService';

const INVENTORY_LOCK = 81001;

export async function inspectSmsInventory(requestedQty: number) {
  const qty = Math.max(0, Math.floor(Number(requestedQty) || 0));
  const available = await SmsService.getManualSmsPool();
  return {
    requestedQty: qty,
    availableQty: available,
    sufficient: qty <= 0 || available >= qty,
  };
}

export async function createSmsDemandAlert(business: { id: number; name: string; ownerId: number }, requestedQty: number, availableQty: number) {
  const since = new Date(Date.now() - 10 * 60 * 1000);
  const recent = await prisma.smsDemandAlert.findFirst({
    where: {
      businessId: business.id,
      requestedQty,
      resolved: false,
      createdAt: { gte: since },
    },
  });
  if (!recent) {
    await prisma.smsDemandAlert.create({
      data: {
        businessId: business.id,
        businessName: business.name,
        requestedQty,
        availableQty,
      },
    });
  }

  const title = 'התראת ביקוש למלאי SMS';
  const message = `העסק "${business.name}" ביקש לרכוש ${requestedQty} הודעות SMS, אך במאגר המרכזי נותרו ${availableQty}. יש לעדכן את מלאי ה-SMS בפורטל התשתיות.`;
  await notifySuperAdmins({
    title,
    message,
    type: 'SMS_DEMAND',
    link: '/admin?tab=links',
    skipExternal: false,
  });
}

export async function assertSmsInventoryOrAlert(
  business: { id: number; name: string; ownerId: number },
  requestedQty: number,
) {
  const inspection = await inspectSmsInventory(requestedQty);
  if (inspection.sufficient) return inspection;
  await createSmsDemandAlert(business, inspection.requestedQty, inspection.availableQty);
  const error: any = new Error('אין כרגע מספיק הודעות SMS במלאי המרכזי. הבקשה נעצרה ונשלחה התראת ביקוש למנהל המערכת.');
  error.statusCode = 409;
  error.inventory = inspection;
  throw error;
}

async function deductPlatformSmsPool(tx: any, quantity: number) {
  if (quantity <= 0) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${INVENTORY_LOCK})`;
  const rows = await tx.$queryRaw<Array<{ platformSmsPool: number | null }>>`
    SELECT "platformSmsPool" FROM "SystemSettings" WHERE id = 1 FOR UPDATE
  `;
  if (!rows[0]) {
    await tx.systemSettings.create({ data: { id: 1, supportPhone: '972500000000', platformSmsPool: 0 } });
  }
  const pool = Math.max(0, Math.floor(Number(rows[0]?.platformSmsPool ?? 0)));
  if (pool < quantity) {
    const error: any = new Error('אין מספיק מלאי SMS להשלמת הרכישה.');
    error.statusCode = 409;
    throw error;
  }
  await tx.systemSettings.update({
    where: { id: 1 },
    data: { platformSmsPool: pool - quantity },
  });
}

export async function settleSuccessfulPayment(
  paymentId: number,
  options: { gatewayVerified?: boolean; gatewayTransactionId?: string | null; forceRenewal?: boolean } = {},
) {
  const settled = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${paymentId})`;
    const payment = await tx.platformPayment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new Error('התקבול לא נמצא.');

    if (options.gatewayTransactionId) {
      const duplicate = await tx.platformPayment.findFirst({
        where: {
          gatewayTransactionId: options.gatewayTransactionId,
          id: { not: payment.id },
        },
      });
      if (duplicate) {
        const error: any = new Error('מזהה העסקה כבר שויך לתשלום אחר.');
        error.statusCode = 409;
        throw error;
      }
    }

    if (payment.status === 'PAID') {
      const receipt = await issueDigitalReceipt(payment.id, tx);
      const business = await tx.business.findUnique({ where: { id: payment.businessId } });
      return { payment, business, receipt, alreadySettled: true };
    }

    const businessBefore = await tx.business.findUnique({ where: { id: payment.businessId } });
    const selection = selectionFromPayment(payment, businessBefore);
    const smsQty = payment.smsQuantity || purchasedSmsQuantity(selection);
    await deductPlatformSmsPool(tx, smsQty);

    const business = await activateBusinessPaidCycle(
      payment.businessId,
      selection,
      Boolean(options.forceRenewal) || !selection,
      tx,
    );
    const receipt = await issueDigitalReceipt(payment.id, tx);
    const updated = await tx.platformPayment.update({
      where: { id: payment.id },
      data: {
        status: 'PAID',
        receiptNumber: receipt.receiptNumber,
        gatewayVerified: options.gatewayVerified ?? payment.gatewayVerified,
        gatewayTransactionId: options.gatewayTransactionId || payment.gatewayTransactionId,
        smsQuantity: smsQty,
      },
    });
    return { payment: updated, business, receipt, alreadySettled: false };
  });

  if (!settled.alreadySettled) {
    await emailDigitalReceipt(settled.receipt);
    const owner = await prisma.business.findUnique({
      where: { id: settled.payment.businessId },
      select: { ownerId: true, name: true },
    });
    if (owner?.ownerId) {
      await NotificationService.notifyUser({
        userId: owner.ownerId,
        title: 'התשלום אושר והקבלה הופקה',
        message: `התשלום עבור ${owner.name} אושר. קבלה דיגיטלית ${settled.receipt.receiptNumber} זמינה לצפייה ולהורדה.`,
        type: 'INFO',
        skipExternal: true,
      });
    }

    const amountLabel = `₪${Number(settled.payment.amount || 0).toLocaleString('he-IL')}`;
    const businessName = owner?.name || settled.business?.name || 'עסק';
    await notifySuperAdmins({
      title: 'עסקה נסלקה בהצלחה',
      message: `העסק "${businessName}" השלים תשלום בסך ${amountLabel}.`,
      type: 'PAYMENT',
      link: '/admin/billing',
      skipExternal: true,
      dedupeMinutes: 2,
    });
  }

  return {
    payment: settled.payment,
    business: settled.business,
    receipt: serializeReceipt(settled.receipt, settled.business),
    legacyReceipt: buildPaymentReceipt(settled.payment, settled.business),
  };
}

export async function listBusinessReceipts(businessId: number) {
  const receipts = await prisma.digitalReceipt.findMany({
    where: { businessId },
    orderBy: { issuedAt: 'desc' },
    take: 100,
  });
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { subscriptionPaidUntil: true },
  });
  return receipts.map((receipt) => serializeReceipt(receipt, business));
}
