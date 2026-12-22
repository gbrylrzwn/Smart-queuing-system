import prisma from '../Config/db';
import { BoundedCache } from '../Utils/boundedCache';

const JERUSALEM = 'Asia/Jerusalem';
const DAY_MS = 24 * 60 * 60 * 1000;
const BOT_UA = /bot|crawler|spider|headless/i;
const MOBILE_UA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;

/** מזהה מבקר יומי נשמר רק בזיכרון התהליך, כדי לא לשמור UUID במסד הנתונים. */
const seenVisitors = new BoundedCache<string, true>({
  maxEntries: 10_000,
  defaultTtlMs: DAY_MS,
  jitterRatio: 0,
});

export function jerusalemDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: JERUSALEM,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const nextYear = utc.getUTCFullYear();
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(utc.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

/** חצות לפי לוח השנה של ירושלים, כחותמת UTC לשאילתות createdAt. */
function jerusalemMidnightUtc(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  const desiredUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: JERUSALEM,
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
    return Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second'));
  };

  let guess = desiredUtc - (observedAsUtc(desiredUtc) - desiredUtc);
  const drift = observedAsUtc(guess) - desiredUtc;
  if (drift !== 0) guess -= drift;
  return new Date(guess);
}

function conversionRate(registrations: number, visitors: number): number {
  if (visitors <= 0) return 0;
  return Math.round((registrations / visitors) * 1000) / 10;
}

export function isBotUserAgent(userAgent: string): boolean {
  return BOT_UA.test(userAgent);
}

export function isMobileUserAgent(userAgent: string): boolean {
  return MOBILE_UA.test(userAgent);
}

/**
 * מעלה צפייה ב-1, ומבקר ייחודי ב-1 רק בפעם הראשונה של אותו visitorId באותו יום.
 * הנתיב מאומת אצל הקורא ואינו נשמר, כדי שהטבלה תישאר שורה אחת ליום.
 */
export async function recordDailyVisit(visitorId: string, userAgent: string): Promise<void> {
  if (isBotUserAgent(userAgent)) return;

  const date = jerusalemDateKey();
  const cacheKey = `${date}:${visitorId}`;
  const alreadySeen = seenVisitors.get(cacheKey) === true;
  if (!alreadySeen) {
    seenVisitors.set(cacheKey, true, DAY_MS);
  }
  const mobile = isMobileUserAgent(userAgent);

  try {
    await prisma.dailySiteMetric.upsert({
      where: { date },
      create: {
        date,
        uniqueVisitors: alreadySeen ? 0 : 1,
        pageViews: 1,
        mobileVisitors: !alreadySeen && mobile ? 1 : 0,
        desktopVisitors: !alreadySeen && !mobile ? 1 : 0,
      },
      update: {
        pageViews: { increment: 1 },
        ...(alreadySeen
          ? {}
          : {
              uniqueVisitors: { increment: 1 },
              ...(mobile ? { mobileVisitors: { increment: 1 } } : { desktopVisitors: { increment: 1 } }),
            }),
      },
    });
  } catch (error) {
    if (!alreadySeen) seenVisitors.delete(cacheKey);
    throw error;
  }
}

export type TrafficDayStat = {
  date: string;
  uniqueVisitors: number;
  pageViews: number;
  mobileVisitors: number;
  desktopVisitors: number;
  registrations: number;
  conversionRate: number;
};

export type TrafficStats = {
  todayUniqueVisitors: number;
  todayPageViews: number;
  todayMobileVisitors: number;
  todayDesktopVisitors: number;
  last30DaysUniqueVisitors: number;
  last30DaysMobileVisitors: number;
  last30DaysDesktopVisitors: number;
  totalUniqueVisitors: number;
  conversionRate: number;
  periodRegistrations: number;
  days: TrafficDayStat[];
};

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parseRange(from?: string, to?: string): { start: string; end: string } {
  const today = jerusalemDateKey();
  let start = DATE_KEY.test(String(from || '')) ? String(from) : shiftDateKey(today, -13);
  let end = DATE_KEY.test(String(to || '')) ? String(to) : today;
  if (start > end) {
    const swap = start;
    start = end;
    end = swap;
  }
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  const span = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / DAY_MS);
  if (span > 366) start = shiftDateKey(end, -366);
  return { start, end };
}

export async function loadTrafficStats(range?: { from?: string; to?: string }): Promise<TrafficStats> {
  const today = jerusalemDateKey();
  const { start, end } = parseRange(range?.from, range?.to);
  const start30 = shiftDateKey(today, -29);
  const dayKeys: string[] = [];
  let cursor = start;
  while (cursor <= end && dayKeys.length < 400) {
    dayKeys.push(cursor);
    cursor = shiftDateKey(cursor, 1);
  }

  const [rows, total, signups] = await Promise.all([
    prisma.dailySiteMetric.findMany({
      where: { date: { gte: start < start30 ? start : start30, lte: end > today ? end : today } },
    }),
    prisma.dailySiteMetric.aggregate({
      _sum: { uniqueVisitors: true },
    }),
    prisma.user.findMany({
      where: {
        role: { in: ['CLIENT', 'BUSINESS_OWNER'] },
        createdAt: {
          gte: jerusalemMidnightUtc(start),
          lt: jerusalemMidnightUtc(shiftDateKey(end, 1)),
        },
      },
      select: { createdAt: true },
    }),
  ]);

  const byDate = new Map(rows.map((row) => [row.date, row]));
  const registrationsByDate = new Map<string, number>();
  for (const signup of signups) {
    const key = jerusalemDateKey(signup.createdAt);
    registrationsByDate.set(key, (registrationsByDate.get(key) || 0) + 1);
  }

  const todayRow = byDate.get(today);
  let last30DaysUniqueVisitors = 0;
  let last30DaysMobileVisitors = 0;
  let last30DaysDesktopVisitors = 0;
  for (const row of rows) {
    if (row.date >= start30 && row.date <= today) {
      last30DaysUniqueVisitors += row.uniqueVisitors;
      last30DaysMobileVisitors += row.mobileVisitors;
      last30DaysDesktopVisitors += row.desktopVisitors;
    }
  }

  const days = dayKeys.map((date) => {
    const row = byDate.get(date);
    const uniqueVisitors = row?.uniqueVisitors || 0;
    const pageViews = row?.pageViews || 0;
    const mobileVisitors = row?.mobileVisitors || 0;
    const desktopVisitors = row?.desktopVisitors || 0;
    const registrations = registrationsByDate.get(date) || 0;
    return {
      date,
      uniqueVisitors,
      pageViews,
      mobileVisitors,
      desktopVisitors,
      registrations,
      conversionRate: conversionRate(registrations, uniqueVisitors),
    };
  });

  const periodVisitors = days.reduce((sum, day) => sum + day.uniqueVisitors, 0);
  const periodRegistrations = days.reduce((sum, day) => sum + day.registrations, 0);

  return {
    todayUniqueVisitors: todayRow?.uniqueVisitors || 0,
    todayPageViews: todayRow?.pageViews || 0,
    todayMobileVisitors: todayRow?.mobileVisitors || 0,
    todayDesktopVisitors: todayRow?.desktopVisitors || 0,
    last30DaysUniqueVisitors,
    last30DaysMobileVisitors,
    last30DaysDesktopVisitors,
    totalUniqueVisitors: total._sum.uniqueVisitors || 0,
    conversionRate: conversionRate(periodRegistrations, periodVisitors),
    periodRegistrations,
    days,
  };
}
