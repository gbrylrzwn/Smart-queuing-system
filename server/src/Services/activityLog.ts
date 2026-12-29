import prisma from '../Config/db';

export type PlatformActivityInput = {
  sourceKey: string;
  eventType: 'REGISTRATION' | 'PAYMENT' | 'APPROVAL' | 'TRIAL' | 'TRANSFER' | string;
  title: string;
  detail: string;
  occurredAt?: Date;
};

const paymentStatusLabel = (status: string) => {
  if (status === 'PAID') return 'שולם';
  if (status === 'PENDING_APPROVAL') return 'ממתין לאישור';
  if (status === 'PENDING_GATEWAY') return 'ממתין לסליקה';
  if (status === 'FAILED') return 'נכשל';
  if (status === 'PENDING') return 'ממתין';
  return status;
};

const ils = (amount: number) => `₪${Number(amount || 0).toLocaleString('he-IL')}`;

export async function recordPlatformActivity(entry: PlatformActivityInput): Promise<void> {
  try {
    await prisma.platformActivityLog.create({
      data: {
        sourceKey: entry.sourceKey.slice(0, 180),
        eventType: entry.eventType.slice(0, 40),
        title: entry.title.slice(0, 160),
        detail: entry.detail.slice(0, 500),
        occurredAt: entry.occurredAt || new Date(),
        dismissed: false,
      },
    });
  } catch (error) {
    console.error('platform activity log skipped:', error);
  }
}

async function syncDerivedActivity(): Promise<void> {
  const [businesses, payments] = await Promise.all([
    prisma.business.findMany({
      select: {
        id: true,
        name: true,
        createdAt: true,
        updatedAt: true,
        trialEndsAt: true,
        subscriptionStatus: true,
        owner: { select: { name: true } },
      },
    }),
    prisma.platformPayment.findMany({
      select: {
        id: true,
        amount: true,
        status: true,
        createdAt: true,
        business: { select: { name: true } },
      },
    }),
  ]);

  const rows = [
    ...businesses.map((business) => ({
      sourceKey: `registration:${business.id}`,
      eventType: 'REGISTRATION',
      title: 'הרשמת עסק',
      detail: `${business.name} · בעלים: ${business.owner?.name || 'לא צוין'}`,
      occurredAt: business.createdAt,
      dismissed: false,
    })),
    ...businesses
      .filter((business) => business.trialEndsAt)
      .map((business) => ({
        sourceKey: `trial-end:${business.id}:${new Date(business.trialEndsAt as Date).toISOString()}`,
        eventType: 'TRIAL',
        title: 'עדכון תקופת ניסיון',
        detail: `${business.name} · סיום ניסיון ${new Date(business.trialEndsAt as Date).toLocaleDateString('he-IL')} · סטטוס ${business.subscriptionStatus}`,
        occurredAt: business.updatedAt,
        dismissed: false,
      })),
    ...payments.map((payment) => {
      const paid = payment.status === 'PAID';
      return {
        sourceKey: `payment:${payment.id}`,
        eventType: paid ? 'APPROVAL' : 'PAYMENT',
        title: paid ? 'אישור תשלום מנוי' : 'תשלום מנוי',
        detail: `${payment.business?.name || 'עסק'} · ${ils(payment.amount)} · ${paymentStatusLabel(payment.status)}`,
        occurredAt: payment.createdAt,
        dismissed: false,
      };
    }),
  ];

  if (rows.length > 0) {
    await prisma.platformActivityLog.createMany({ data: rows, skipDuplicates: true });
  }

  if (payments.length > 0) {
    const paymentSourceKeys = payments.map((payment) => `payment:${payment.id}`);
    const existingLogs = await prisma.platformActivityLog.findMany({
      where: { sourceKey: { in: paymentSourceKeys }, dismissed: false },
      select: { id: true, sourceKey: true, eventType: true, title: true, detail: true },
    });
    const existingByKey = new Map(existingLogs.map((log) => [log.sourceKey, log]));
    const pendingUpdates: Array<Promise<unknown>> = [];

    for (const payment of payments) {
      const sourceKey = `payment:${payment.id}`;
      const existing = existingByKey.get(sourceKey);
      if (!existing) continue;
      const paid = payment.status === 'PAID';
      const nextEventType = paid ? 'APPROVAL' : 'PAYMENT';
      const nextTitle = paid ? 'אישור תשלום מנוי' : 'תשלום מנוי';
      const nextDetail = `${payment.business?.name || 'עסק'} · ${ils(payment.amount)} · ${paymentStatusLabel(payment.status)}`;
      if (existing.eventType === nextEventType && existing.title === nextTitle && existing.detail === nextDetail) {
        continue;
      }
      pendingUpdates.push(
        prisma.platformActivityLog.update({
          where: { id: existing.id },
          data: {
            eventType: nextEventType,
            title: nextTitle,
            detail: nextDetail,
          },
        }),
      );
    }

    if (pendingUpdates.length > 0) {
      await Promise.all(pendingUpdates);
    }
  }
}

const JERUSALEM_TZ = 'Asia/Jerusalem';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Wall-clock instant in Asia/Jerusalem as an absolute Date. */
const jerusalemWallInstant = (dateKey: string, hour: number, minute: number, second: number): Date | null => {
  if (!ISO_DATE.test(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return null;
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JERUSALEM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const observedAsUtc = (instant: number): number => {
    const parts = formatter.formatToParts(new Date(instant));
    const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value || '0');
    let wallHour = pick('hour');
    if (wallHour === 24) wallHour = 0;
    return Date.UTC(pick('year'), pick('month') - 1, pick('day'), wallHour, pick('minute'), pick('second'));
  };
  let guess = utcGuess - (observedAsUtc(utcGuess) - utcGuess);
  const drift = observedAsUtc(guess) - utcGuess;
  if (drift !== 0) guess -= drift;
  const date = new Date(guess);
  return Number.isNaN(date.getTime()) ? null : date;
};

const dayStart = (value: string) => jerusalemWallInstant(value, 0, 0, 0);

const dayEnd = (value: string) => {
  const endSecond = jerusalemWallInstant(value, 23, 59, 59);
  return endSecond ? new Date(endSecond.getTime() + 999) : null;
};

const uniquePositiveIds = (ids: unknown): number[] => {
  if (!Array.isArray(ids)) return [];
  return Array.from(new Set(
    ids
      .map((value) => Number(value))
      .filter((id) => Number.isInteger(id) && id > 0),
  ));
};

export async function listPlatformActivity(filters: { q?: string; from?: string; to?: string; trash?: boolean }) {
  await syncDerivedActivity();
  const q = String(filters.q || '').trim();
  const from = filters.from ? dayStart(filters.from) : null;
  const to = filters.to ? dayEnd(filters.to) : null;
  const occurredAt = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined;
  const trash = Boolean(filters.trash);

  return prisma.platformActivityLog.findMany({
    where: {
      dismissed: false,
      isDeleted: trash,
      ...(occurredAt ? { occurredAt } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: 'insensitive' } },
              { detail: { contains: q, mode: 'insensitive' } },
              { eventType: { contains: q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: { occurredAt: 'desc' },
    take: 500,
  });
}

export async function dismissAllPlatformActivity() {
  const result = await prisma.platformActivityLog.updateMany({
    where: { dismissed: false },
    data: { dismissed: true },
  });
  return result.count;
}

export async function dismissPlatformActivity(id: number) {
  const existing = await prisma.platformActivityLog.findUnique({ where: { id } });
  if (!existing || existing.dismissed) return null;
  return prisma.platformActivityLog.update({
    where: { id },
    data: { dismissed: true, isDeleted: false, deletedAt: null },
  });
}

export async function trashPlatformActivity(id: number) {
  const existing = await prisma.platformActivityLog.findUnique({ where: { id } });
  if (!existing || existing.dismissed || existing.isDeleted) return null;
  return prisma.platformActivityLog.update({
    where: { id },
    data: { isDeleted: true, deletedAt: new Date() },
  });
}

export async function trashAllPlatformActivity() {
  const result = await prisma.platformActivityLog.updateMany({
    where: { dismissed: false, isDeleted: false },
    data: { isDeleted: true, deletedAt: new Date() },
  });
  return result.count;
}

export async function restorePlatformActivity(id: number) {
  const existing = await prisma.platformActivityLog.findUnique({ where: { id } });
  if (!existing || existing.dismissed || !existing.isDeleted) return null;
  return prisma.platformActivityLog.update({
    where: { id },
    data: { isDeleted: false, deletedAt: null },
  });
}

export async function restorePlatformActivityMany(ids: unknown) {
  const uniqueIds = uniquePositiveIds(ids);
  if (uniqueIds.length === 0) return 0;
  const result = await prisma.platformActivityLog.updateMany({
    where: { id: { in: uniqueIds }, dismissed: false, isDeleted: true },
    data: { isDeleted: false, deletedAt: null },
  });
  return result.count;
}

export async function purgeTrashedPlatformActivity() {
  const result = await prisma.platformActivityLog.updateMany({
    where: { isDeleted: true, dismissed: false },
    data: { dismissed: true, isDeleted: false, deletedAt: null },
  });
  return result.count;
}

export async function purgeTrashedPlatformActivityMany(ids: unknown) {
  const uniqueIds = uniquePositiveIds(ids);
  if (uniqueIds.length === 0) return 0;
  const result = await prisma.platformActivityLog.updateMany({
    where: { id: { in: uniqueIds }, isDeleted: true, dismissed: false },
    data: { dismissed: true, isDeleted: false, deletedAt: null },
  });
  return result.count;
}
