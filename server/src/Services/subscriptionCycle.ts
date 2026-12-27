import { Prisma } from '@prisma/client';
import prisma from '../Config/db';
import { getGatewayPricing, hasOwnClearing, tierMonthlyPrice } from './paymentGatewayService';

type DbClient = Prisma.TransactionClient | typeof prisma;

export const PAID_CYCLE_DAYS = 30;
export const SMS_BUNDLE_100_PRICE = 29;
export const SMS_BUNDLE_500_PRICE = 99;

export type SmsBundleCode = 'NONE' | 'SMS_100' | 'SMS_500';

export type QuoteSelection = {
  includeWaitingRoom: boolean;
  includeKiosk: boolean;
  smsBundle: SmsBundleCode;
  smsQuantity?: number;
  smsOnly?: boolean;
};

type PendingDowngrade = { waitingRoom?: false; kiosk?: false };

const DAY_MS = 24 * 60 * 60 * 1000;

export const parseSmsBundle = (value: unknown): SmsBundleCode => {
  const raw = String(value || 'NONE').toUpperCase();
  if (raw === 'SMS_100' || raw === '100') return 'SMS_100';
  if (raw === 'SMS_500' || raw === '500') return 'SMS_500';
  return 'NONE';
};

export const smsBundleCredits = (bundle: SmsBundleCode) => (
  bundle === 'SMS_100' ? 100 : bundle === 'SMS_500' ? 500 : 0
);

export const smsBundlePrice = (bundle: SmsBundleCode) => (
  bundle === 'SMS_100' ? SMS_BUNDLE_100_PRICE : bundle === 'SMS_500' ? SMS_BUNDLE_500_PRICE : 0
);

export const smsBundleLabel = (bundle: SmsBundleCode) => (
  bundle === 'SMS_100' ? '+100 SMS' : bundle === 'SMS_500' ? '+500 SMS' : 'ללא חבילת SMS'
);

export const jerusalemMonthKey = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value || '0000';
  const month = parts.find((part) => part.type === 'month')?.value || '01';
  return `${year}-${month}`;
};

export const paymentMonthKey = (payment: { billingMonth?: string | null; createdAt: Date | string }) => {
  const createdAt = new Date(payment.createdAt);
  const createdKey = jerusalemMonthKey(createdAt);
  const billing = String(payment.billingMonth || '');
  if (/^\d{4}-\d{2}$/.test(billing)) {
    const utcKey = createdAt.toISOString().slice(0, 7);
    if (billing === utcKey && utcKey !== createdKey) return createdKey;
    return billing;
  }
  return createdKey;
};

export const isPaidCycleActive = (
  business: { subscriptionStatus?: string | null; subscriptionPaidUntil?: Date | string | null },
  now = new Date(),
) => {
  if (business.subscriptionStatus !== 'ACTIVE' || !business.subscriptionPaidUntil) return false;
  const until = new Date(business.subscriptionPaidUntil);
  return !Number.isNaN(until.getTime()) && until.getTime() > now.getTime();
};

export const formatPaidUntil = (value?: Date | string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
};

export const parsePendingDowngrade = (raw?: string | null): PendingDowngrade => {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return {
      ...(parsed?.waitingRoom === false ? { waitingRoom: false as const } : {}),
      ...(parsed?.kiosk === false ? { kiosk: false as const } : {}),
    };
  } catch {
    return {};
  }
};

export const paidCycleViolation = (business: any, body: any): string | null => {
  if (!isPaidCycleActive(business)) return null;
  const lockText = `מנוי משולם ומוגן עד ${formatPaidUntil(business.subscriptionPaidUntil)}`;
  const floor = Number(business.paidMonthlySmsQuota ?? business.smsQuota ?? 0);
  if (typeof body?.smsQuota === 'number' && Number.isFinite(body.smsQuota) && body.smsQuota < floor) {
    return `${lockText}. לא ניתן להקטין את מכסת ה-SMS מתחת ל-${floor}.`;
  }
  if (body?.subscriptionPaidUntil) {
    const next = new Date(body.subscriptionPaidUntil);
    const current = new Date(business.subscriptionPaidUntil);
    if (!Number.isNaN(next.getTime()) && next.getTime() < current.getTime()) {
      return `${lockText}. לא ניתן לקצר את תאריך סיום המחזור.`;
    }
  }
  if (body?.subscriptionStatus && body.subscriptionStatus !== 'ACTIVE') {
    return `${lockText}. לא ניתן להשעות, לבטל או לשנות את סטטוס המנוי עד תום המחזור ששולם.`;
  }
  return null;
};

export async function settleExpiredPaidCycle(businessId: number) {
  const business = await prisma.business.findUnique({ where: { id: businessId } });
  if (!business?.subscriptionPaidUntil || !business.pendingDowngradeJson) return business;
  if (business.subscriptionPaidUntil.getTime() > Date.now()) return business;
  const pending = parsePendingDowngrade(business.pendingDowngradeJson);
  return prisma.business.update({
    where: { id: businessId },
    data: {
      hasWaitingRoomAddon: pending.waitingRoom === false ? false : business.hasWaitingRoomAddon,
      hasKioskAddon: pending.kiosk === false ? false : business.hasKioskAddon,
      paidWaitingRoomAddon: false,
      paidKioskAddon: false,
      paidMonthlySmsQuota: null,
      pendingDowngradeJson: null,
    },
  });
}

export async function settleAllExpiredPaidCycles() {
  const expired = await prisma.business.findMany({
    where: {
      pendingDowngradeJson: { not: null },
      subscriptionPaidUntil: { lt: new Date() },
    },
    select: {
      id: true,
      pendingDowngradeJson: true,
      hasWaitingRoomAddon: true,
      hasKioskAddon: true,
    },
  });
  if (expired.length === 0) return;

  await Promise.all(
    expired.map((row) => {
      const pending = parsePendingDowngrade(row.pendingDowngradeJson);
      return prisma.business.update({
        where: { id: row.id },
        data: {
          hasWaitingRoomAddon: pending.waitingRoom === false ? false : row.hasWaitingRoomAddon,
          hasKioskAddon: pending.kiosk === false ? false : row.hasKioskAddon,
          paidWaitingRoomAddon: false,
          paidKioskAddon: false,
          paidMonthlySmsQuota: null,
          pendingDowngradeJson: null,
        },
      });
    }),
  );
}

export async function buildSubscriptionQuote(business: any, selection: QuoteSelection) {
  const quoteSettingsSelect = {
    ownGatewayMonthlyPrice: true,
    managedGatewayMonthlyPrice: true,
    smsUnitPrice: true,
    receivingBankName: true,
    receivingBankBranch: true,
    receivingBankAccount: true,
    receivingBeneficiaryName: true,
    bitPayboxPhone: true,
  } as const;
  let settings = await prisma.systemSettings.findUnique({
    where: { id: 1 },
    select: quoteSettingsSelect,
  });
  if (!settings) {
    settings = await prisma.systemSettings.create({
      data: { id: 1, supportPhone: '972500000000' },
      select: quoteSettingsSelect,
    });
  }
  const pricing = {
    ownGatewayMonthlyPrice: Number(settings.ownGatewayMonthlyPrice ?? 99),
    managedGatewayMonthlyPrice: Number(settings.managedGatewayMonthlyPrice ?? 149),
  };
  const waitingPrice = 0;
  const kioskPrice = 0;
  const smsUnitPrice = Number(settings.smsUnitPrice ?? 0.29);
  const customQty = Math.max(0, Math.min(10000, Math.floor(Number(selection.smsQuantity || 0))));
  const customSmsAmount = customQty > 0 ? Number((customQty * smsUnitPrice).toFixed(2)) : 0;
  const own = hasOwnClearing(business);
  const active = isPaidCycleActive(business);
  const baseRate = business.feeSource === 'ADMIN'
    ? Number(business.monthlyFee ?? 0)
    : tierMonthlyPrice(own, pricing);
  const baseLabel = business.feeSource === 'ADMIN'
    ? 'מנוי חודשי'
    : own
      ? 'מנוי סליקה עצמית'
      : 'מנוי סליקה מנוהלת';
  const waitingIncluded = true;
  const kioskIncluded = true;
  const waitingAmount = 0;
  const kioskAmount = 0;
  const bundleAmount = customQty > 0 ? 0 : smsBundlePrice(selection.smsBundle);
  const smsAmount = customQty > 0 ? customSmsAmount : bundleAmount;
  const smsLabelText = customQty > 0 ? `תוספת ${customQty} הודעות SMS` : smsBundleLabel(selection.smsBundle);
  const baseAmount = selection.smsOnly ? 0 : (active ? 0 : baseRate);
  const waitingCharged = selection.smsOnly ? 0 : waitingAmount;
  const kioskCharged = selection.smsOnly ? 0 : kioskAmount;
  const lines = selection.smsOnly
    ? [{
        key: 'smsTopUp',
        label: smsLabelText,
        amount: smsAmount,
        catalogAmount: smsAmount,
        included: false,
        selected: customQty > 0,
        quantity: customQty,
        smsOnly: true,
      }]
    : [
        { key: 'base', label: baseLabel, amount: baseAmount, catalogAmount: baseRate, included: active, selected: true },
        { key: 'waitingRoom', label: 'מסך המתנה (כלול בחבילה)', amount: waitingCharged, catalogAmount: waitingPrice, included: waitingIncluded, selected: selection.includeWaitingRoom },
        { key: 'kiosk', label: 'עמדת קיוסק (כלול בחבילה)', amount: kioskCharged, catalogAmount: kioskPrice, included: kioskIncluded, selected: selection.includeKiosk },
        {
          key: customQty > 0 ? 'smsTopUp' : 'sms',
          label: smsLabelText,
          amount: smsAmount,
          catalogAmount: smsAmount,
          included: false,
          selected: customQty > 0 || selection.smsBundle !== 'NONE',
          quantity: customQty,
          smsOnly: false,
        },
      ];
  const total = Number(lines.reduce((sum, line) => sum + line.amount, 0).toFixed(2));
  return {
    lines,
    total,
    active,
    paidUntil: business.subscriptionPaidUntil || null,
    baseRate,
    waitingPrice,
    kioskPrice,
    sms100Price: SMS_BUNDLE_100_PRICE,
    sms500Price: SMS_BUNDLE_500_PRICE,
    smsUnitPrice,
    scheduledRemoval: { waitingRoom: false, kiosk: false },
    upgradeOnly: active && baseAmount === 0 && total > 0,
    receiving: {
      bankName: settings?.receivingBankName || '',
      branch: settings?.receivingBankBranch || '',
      account: settings?.receivingBankAccount || '',
      beneficiary: settings?.receivingBeneficiaryName || '',
      bitPhone: settings?.bitPayboxPhone || '',
    },
  };
}

export function paidCyclePatch(
  business: any,
  selection: QuoteSelection,
  options: { upgradeOnly: boolean; scheduledRemoval: { waitingRoom: boolean; kiosk: boolean } },
) {
  const now = new Date();
  const active = isPaidCycleActive(business, now);
  const currentUntil = business.subscriptionPaidUntil ? new Date(business.subscriptionPaidUntil) : null;
  const subscriptionPaidUntil = options.upgradeOnly && currentUntil && currentUntil > now
    ? currentUntil
    : new Date((currentUntil && currentUntil > now ? currentUntil : now).getTime() + PAID_CYCLE_DAYS * DAY_MS);
  const paidWaitingRoomAddon = selection.includeWaitingRoom || (active && Boolean(business.paidWaitingRoomAddon));
  const paidKioskAddon = selection.includeKiosk || (active && Boolean(business.paidKioskAddon));
  const currentQuota = Number(business.smsQuota || 0);
  const extraSms = Math.max(0, Math.floor(Number(selection.smsQuantity || 0)));
  const smsCredits = smsBundleCredits(selection.smsBundle) + extraSms;
  const lockedBase = active ? Math.max(Number(business.paidMonthlySmsQuota || 0), currentQuota) : currentQuota;
  const paidMonthlySmsQuota = lockedBase + smsCredits;
  const pending = {
    ...(options.scheduledRemoval.waitingRoom ? { waitingRoom: false } : {}),
    ...(options.scheduledRemoval.kiosk ? { kiosk: false } : {}),
  };
  return {
    subscriptionStatus: 'ACTIVE' as const,
    subscriptionPaidUntil,
    paidWaitingRoomAddon,
    paidKioskAddon,
    hasWaitingRoomAddon: paidWaitingRoomAddon,
    hasKioskAddon: paidKioskAddon,
    paidMonthlySmsQuota,
    smsQuota: Math.max(currentQuota, paidMonthlySmsQuota),
    pendingDowngradeJson: Object.keys(pending).length > 0 ? JSON.stringify(pending) : null,
    violationReason: null as string | null,
    ...(smsCredits > 0 ? { sms80PercentAlertSent: false } : {}),
  };
}

export async function applySmsCredits(businessId: number, credits: number, db: DbClient = prisma) {
  const business = await db.business.findUnique({ where: { id: businessId } });
  if (!business) {
    throw new Error('העסק לא נמצא.');
  }
  const amount = Math.max(0, Math.floor(Number(credits) || 0));
  if (!amount) return business;
  const currentQuota = Number(business.smsQuota || 0);
  const currentPaid = business.paidMonthlySmsQuota == null ? currentQuota : Number(business.paidMonthlySmsQuota || 0);
  return db.business.update({
    where: { id: businessId },
    data: {
      smsQuota: currentQuota + amount,
      paidMonthlySmsQuota: currentPaid + amount,
      sms80PercentAlertSent: false,
    },
  });
}

export async function activateBusinessPaidCycle(
  businessId: number,
  selection?: QuoteSelection,
  forceRenewal = false,
  db: DbClient = prisma,
) {
  const business = await db.business.findUnique({ where: { id: businessId } });
  if (!business) {
    throw new Error('העסק לא נמצא.');
  }
  const resolved: QuoteSelection = selection || {
    includeWaitingRoom: Boolean(business.hasWaitingRoomAddon),
    includeKiosk: Boolean(business.hasKioskAddon),
    smsBundle: 'NONE',
  };
  if (resolved.smsOnly) {
    const credits = Math.max(0, Math.floor(Number(resolved.smsQuantity || 0))) + smsBundleCredits(resolved.smsBundle);
    return applySmsCredits(businessId, credits, db);
  }
  const quote = await buildSubscriptionQuote(business, resolved);
  const patch = paidCyclePatch(business, resolved, {
    upgradeOnly: forceRenewal ? false : quote.upgradeOnly,
    scheduledRemoval: quote.scheduledRemoval,
  });
  return db.business.update({
    where: { id: businessId },
    data: patch,
  });
}

export const purchasedSmsQuantity = (selection?: QuoteSelection | null) => {
  if (!selection) return 0;
  return Math.max(0, Math.floor(Number(selection.smsQuantity || 0))) + smsBundleCredits(selection.smsBundle || 'NONE');
};

export const selectionFromPayment = (payment: any, business: any): QuoteSelection | undefined => {
  if (payment?.submittedBy !== 'OWNER' && !payment?.lineItemsJson && !payment?.smsBundle) return undefined;
  let includeWaitingRoom = Boolean(business?.hasWaitingRoomAddon);
  let includeKiosk = Boolean(business?.hasKioskAddon);
  let smsQuantity = 0;
  let smsOnly = false;
  try {
    const lines = JSON.parse(payment?.lineItemsJson || '[]');
    const waitingLine = Array.isArray(lines) ? lines.find((line) => line?.key === 'waitingRoom') : null;
    const kioskLine = Array.isArray(lines) ? lines.find((line) => line?.key === 'kiosk') : null;
    if (waitingLine) includeWaitingRoom = Boolean(waitingLine.selected);
    if (kioskLine) includeKiosk = Boolean(kioskLine.selected);
    const smsLine = Array.isArray(lines) ? lines.find((line) => line?.key === 'smsTopUp') : null;
    if (smsLine) {
      smsQuantity = Math.max(0, Math.min(10000, Math.floor(Number(smsLine.quantity || 0))));
      smsOnly = Boolean(smsLine.smsOnly);
    }
  } catch {
    /* נשארים עם התוספים הפעילים */
  }
  return {
    includeWaitingRoom: smsOnly ? false : includeWaitingRoom,
    includeKiosk: smsOnly ? false : includeKiosk,
    smsBundle: parseSmsBundle(payment?.smsBundle),
    smsQuantity,
    smsOnly,
  };
};

const SENSITIVE_DETAIL_KEY = /cardnumber|card_number|cvv|cvc|pan|expiry|expir|fullcard/i;

export const packPaymentNotes = (
  headline: string,
  details?: Record<string, string | number | null | undefined>,
) => {
  const clean: Record<string, string> = {};
  if (details) {
    for (const [key, value] of Object.entries(details)) {
      if (SENSITIVE_DETAIL_KEY.test(key)) continue;
      if (value === null || value === undefined) continue;
      const text = String(value).trim();
      if (!text) continue;
      clean[key] = text.slice(0, 120);
    }
  }
  if (Object.keys(clean).length === 0) return headline;
  return `${headline}\n@@DETAILS@@${JSON.stringify(clean)}`;
};

export const unpackPaymentNotes = (notes?: string | null) => {
  const raw = String(notes || '');
  const marker = '@@DETAILS@@';
  const index = raw.indexOf(marker);
  if (index < 0) return { headline: raw.trim(), details: null as Record<string, string> | null };
  let details: Record<string, string> | null = null;
  try {
    const parsed = JSON.parse(raw.slice(index + marker.length));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      details = Object.fromEntries(
        Object.entries(parsed)
          .filter(([key]) => !SENSITIVE_DETAIL_KEY.test(key))
          .map(([key, value]) => [key, String(value ?? '').slice(0, 120)]),
      );
    }
  } catch {
    details = null;
  }
  return { headline: raw.slice(0, index).trim(), details };
};

export const buildPaymentReceipt = (payment: any, business: any) => {
  let lines: any[] = [];
  try {
    lines = payment?.lineItemsJson ? JSON.parse(payment.lineItemsJson) : [];
  } catch {
    lines = [];
  }
  return {
    number: payment?.receiptNumber || null,
    businessName: business?.name || '',
    amount: Number(payment?.amount || 0),
    method: payment?.paymentMethod || '',
    referenceNumber: payment?.referenceNumber || '',
    paidAt: payment?.updatedAt || payment?.createdAt || null,
    lines,
    paidUntil: business?.subscriptionPaidUntil || null,
    status: payment?.status || '',
    payerName: payment?.payerName || business?.owner?.name || '',
    payerEmail: payment?.payerEmail || business?.owner?.email || '',
    gatewayTransactionId: payment?.gatewayTransactionId || payment?.referenceNumber || '',
    issuedAt: payment?.updatedAt || payment?.createdAt || null,
  };
};
