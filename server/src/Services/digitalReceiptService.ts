import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../Config/db';
import { NotificationService } from './notificationService';

type DbClient = Prisma.TransactionClient | typeof prisma;

const clientBase = () => String(process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

const formatIls = (value: number) => {
  const amount = Math.abs(Number(value) || 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `₪${amount}`;
};

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const receiptViewUrl = (receiptNumber: string, viewToken: string) =>
  `${clientBase()}/receipt/${encodeURIComponent(receiptNumber)}?token=${encodeURIComponent(viewToken)}`;

export const whatsappReceiptUrl = (phone: string | null | undefined, receipt: { receiptNumber: string; amount: number; viewToken: string; businessName?: string }) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `972${digits.slice(1)}` : digits.startsWith('972') ? digits : digits;
  const link = receiptViewUrl(receipt.receiptNumber, receipt.viewToken);
  const text = `קבלה דיגיטלית ${receipt.receiptNumber} עבור ${receipt.businessName || 'SmartQueue'} על סך ${formatIls(receipt.amount)}. לצפייה ולהורדה: ${link}`;
  return intl ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
};

export function buildReceiptHtml(input: {
  receiptNumber: string;
  issuedAt: Date;
  platformName: string;
  platformDetails: Record<string, string>;
  businessName: string;
  payerName?: string | null;
  payerEmail?: string | null;
  payerPhone?: string | null;
  amount: number;
  method: string;
  gatewayTransactionId?: string | null;
  lines: Array<{ label?: string; amount?: number }>;
  paidUntil?: Date | string | null;
}) {
  const vatRate = 0.18;
  const net = Number((input.amount / (1 + vatRate)).toFixed(2));
  const vat = Number((input.amount - net).toFixed(2));
  const rows = (input.lines || [])
    .map((line) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0">${escapeHtml(line.label || '')}</td><td dir="ltr" style="padding:8px 0;border-bottom:1px solid #e2e8f0;text-align:left">${formatIls(Number(line.amount || 0))}</td></tr>`)
    .join('');
  const issued = input.issuedAt.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const paidUntil = input.paidUntil ? new Date(input.paidUntil).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' }) : '';
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>קבלה ${escapeHtml(input.receiptNumber)}</title>
  <style>
    body { font-family: Arial, sans-serif; background:#f8fafc; color:#0f172a; margin:0; padding:24px; }
    .sheet { max-width:720px; margin:0 auto; background:#fff; border:1px solid #e2e8f0; border-radius:20px; padding:28px; }
    h1 { margin:0 0 8px; font-size:28px; }
    .muted { color:#475569; font-size:16px; }
    table { width:100%; border-collapse:collapse; margin-top:16px; font-size:16px; }
    .total { margin-top:16px; font-size:20px; font-weight:700; }
  </style>
</head>
<body>
  <div class="sheet">
    <p class="muted">קבלה דיגיטלית ממוספרת</p>
    <h1>קבלה ${escapeHtml(input.receiptNumber)}</h1>
    <p class="muted">תאריך הפקה: ${escapeHtml(issued)}</p>
    <h2 style="font-size:18px;margin:20px 0 8px">פרטי הפלטפורמה</h2>
    <p>${escapeHtml(input.platformName)}</p>
    <p class="muted">${escapeHtml(input.platformDetails.beneficiary || '')} ${escapeHtml(input.platformDetails.taxId || '')}</p>
    <p class="muted">${escapeHtml(input.platformDetails.bankName || '')} ${escapeHtml(input.platformDetails.branch || '')} ${escapeHtml(input.platformDetails.account || '')}</p>
    <h2 style="font-size:18px;margin:20px 0 8px">פרטי העסק המשלם</h2>
    <p>${escapeHtml(input.businessName)}</p>
    <p class="muted">${escapeHtml(input.payerName || '')} · ${escapeHtml(input.payerEmail || '')} · ${escapeHtml(input.payerPhone || '')}</p>
    <h2 style="font-size:18px;margin:20px 0 8px">פירוט השירות</h2>
    <table>${rows}</table>
    <p class="muted">לפני מע״מ: ${formatIls(net)} · מע״מ 18%: ${formatIls(vat)}</p>
    <p class="total">סה״כ שולם: ${formatIls(input.amount)}</p>
    <p class="muted">אמצעי תשלום: ${escapeHtml(input.method)} · מזהה עסקה: ${escapeHtml(input.gatewayTransactionId || '—')}</p>
    ${paidUntil ? `<p class="muted">מנוי משולם ומוגן עד ${escapeHtml(paidUntil)}</p>` : ''}
  </div>
</body>
</html>`;
}

export async function nextReceiptNumber(db: DbClient = prisma): Promise<string> {
  const existing = await db.systemSettings.findUnique({ where: { id: 1 }, select: { id: true } });
  if (!existing) {
    await db.systemSettings.create({ data: { id: 1, supportPhone: '972500000000' } });
  }
  const settings = await db.systemSettings.update({
    where: { id: 1 },
    data: { receiptSequence: { increment: 1 } },
    select: { receiptSequence: true },
  });
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' })
    .format(new Date())
    .replace('-', '');
  return `SQ-${month}-${String(settings.receiptSequence).padStart(5, '0')}`;
}

export async function issueDigitalReceipt(paymentId: number, db: DbClient = prisma) {
  const existing = await db.digitalReceipt.findUnique({ where: { paymentId } });
  if (existing) return existing;

  const payment = await db.platformPayment.findUnique({
    where: { id: paymentId },
    include: {
      business: {
        include: { owner: { select: { name: true, email: true, phone: true } } },
      },
    },
  });
  if (!payment) throw new Error('התקבול לא נמצא.');

  const settings = await db.systemSettings.findUnique({ where: { id: 1 } });
  let lines: Array<{ label?: string; amount?: number }> = [];
  try {
    lines = payment.lineItemsJson ? JSON.parse(payment.lineItemsJson) : [];
  } catch {
    lines = [];
  }
  const receiptNumber = payment.receiptNumber || (await nextReceiptNumber(db));
  const viewToken = crypto.randomBytes(18).toString('hex');
  const issuedAt = new Date();
  const platformDetails = {
    beneficiary: settings?.receivingBeneficiaryName || 'SmartQueue',
    bankName: settings?.receivingBankName || '',
    branch: settings?.receivingBankBranch || '',
    account: settings?.receivingBankAccount || '',
    taxId: '',
  };
  const htmlSnapshot = buildReceiptHtml({
    receiptNumber,
    issuedAt,
    platformName: 'SmartQueue',
    platformDetails,
    businessName: payment.business.name,
    payerName: payment.payerName || payment.business.owner?.name,
    payerEmail: payment.payerEmail || payment.business.owner?.email,
    payerPhone: payment.business.owner?.phone,
    amount: Number(payment.amount || 0),
    method: payment.paymentMethod,
    gatewayTransactionId: payment.gatewayTransactionId || payment.referenceNumber,
    lines,
    paidUntil: payment.business.subscriptionPaidUntil,
  });

  const receipt = await db.digitalReceipt.create({
    data: {
      receiptNumber,
      paymentId: payment.id,
      businessId: payment.businessId,
      amount: payment.amount,
      payerName: payment.payerName || payment.business.owner?.name || null,
      payerEmail: payment.payerEmail || payment.business.owner?.email || null,
      payerPhone: payment.business.owner?.phone || null,
      businessName: payment.business.name,
      platformName: 'SmartQueue',
      platformDetailsJson: JSON.stringify(platformDetails),
      lineItemsJson: payment.lineItemsJson,
      gatewayTransactionId: payment.gatewayTransactionId || payment.referenceNumber,
      viewToken,
      htmlSnapshot,
      issuedAt,
    },
  });

  if (!payment.receiptNumber) {
    await db.platformPayment.update({
      where: { id: payment.id },
      data: { receiptNumber },
    });
  }
  return receipt;
}

export function serializeReceipt(receipt: any, business?: any) {
  let lines: any[] = [];
  try {
    lines = receipt?.lineItemsJson ? JSON.parse(receipt.lineItemsJson) : [];
  } catch {
    lines = [];
  }
  return {
    id: receipt.id,
    number: receipt.receiptNumber,
    paymentId: receipt.paymentId,
    businessName: receipt.businessName,
    amount: Number(receipt.amount || 0),
    payerName: receipt.payerName,
    payerEmail: receipt.payerEmail,
    payerPhone: receipt.payerPhone,
    issuedAt: receipt.issuedAt,
    paidAt: receipt.issuedAt,
    lines,
    paidUntil: business?.subscriptionPaidUntil || null,
    viewToken: receipt.viewToken,
    viewUrl: receiptViewUrl(receipt.receiptNumber, receipt.viewToken),
    whatsappUrl: whatsappReceiptUrl(receipt.payerPhone, {
      receiptNumber: receipt.receiptNumber,
      amount: Number(receipt.amount || 0),
      viewToken: receipt.viewToken,
      businessName: receipt.businessName,
    }),
    gatewayTransactionId: receipt.gatewayTransactionId,
    htmlSnapshot: receipt.htmlSnapshot,
  };
}

export async function emailDigitalReceipt(receipt: { id: number; receiptNumber: string; viewToken: string; payerEmail?: string | null; businessName: string; amount: number; htmlSnapshot: string }) {
  const toEmail = String(receipt.payerEmail || '').trim();
  if (!toEmail) return false;
  const link = receiptViewUrl(receipt.receiptNumber, receipt.viewToken);
  const text = `שלום,\nמצורפת קבלה דיגיטלית ${receipt.receiptNumber} עבור ${receipt.businessName} על סך ${formatIls(receipt.amount)}.\nלצפייה ולהורדה: ${link}`;
  const html = `${receipt.htmlSnapshot}<p style="font-family:Arial,sans-serif;padding:16px">לצפייה ולהורדת הקבלה: <a href="${link}">${link}</a></p>`;
  const sent = await NotificationService.sendUserEmail(toEmail, `קבלה דיגיטלית ${receipt.receiptNumber}`, text, html);
  if (sent) {
    await prisma.digitalReceipt.update({
      where: { id: receipt.id },
      data: { emailedAt: new Date() },
    });
  }
  return sent;
}
