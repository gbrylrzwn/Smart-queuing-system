import type { IncomingHttpHeaders } from 'http';
import prisma from '../Config/db';

const JERUSALEM = 'Asia/Jerusalem';
const DAY_MS = 24 * 60 * 60 * 1000;
const BOT_UA = /bot|crawler|spider|headless/i;
const MOBILE_UA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;
const VISITOR_LIST_LIMIT = 500;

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

function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: string }).code === 'P2002');
}

function headerValue(headers: IncomingHttpHeaders | undefined, name: string): string {
  if (!headers) return '';
  const raw = headers[name] ?? headers[name.toLowerCase()];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return String(value || '').trim();
}

function decodeHeaderText(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

function sanitizePlace(value: string): string {
  return decodeHeaderText(value)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function countryLabel(codeOrName: string): string {
  const cleaned = sanitizePlace(codeOrName);
  if (!cleaned || cleaned.toUpperCase() === 'XX' || cleaned.toUpperCase() === 'T1') return '';
  if (/^[A-Za-z]{2}$/.test(cleaned)) {
    try {
      return new Intl.DisplayNames(['he'], { type: 'region' }).of(cleaned.toUpperCase()) || cleaned.toUpperCase();
    } catch {
      return cleaned.toUpperCase();
    }
  }
  return cleaned;
}

/**
 * מיקום משוער מכותרות פרוקסי בלבד. כתובת IP גולמית לא נשמרת.
 * אם הכותרות חסרות או לא תקינות, מוחזר null בלי לזרוק שגיאה.
 */
export function extractApproxLocation(headers?: IncomingHttpHeaders): string | null {
  try {
    const city = sanitizePlace(
      headerValue(headers, 'x-vercel-ip-city') ||
        headerValue(headers, 'cf-ipcity') ||
        headerValue(headers, 'x-appengine-city') ||
        headerValue(headers, 'cloudfront-viewer-city'),
    );
    const country = countryLabel(
      headerValue(headers, 'x-vercel-ip-country') ||
        headerValue(headers, 'cf-ipcountry') ||
        headerValue(headers, 'x-appengine-country') ||
        headerValue(headers, 'cloudfront-viewer-country'),
    );
    // קוראים את כותרת הפרוקסי כדי לזהות שיש שרשרת רשת, בלי לשמור את ה-IP עצמו.
    void headerValue(headers, 'x-forwarded-for');
    if (city && country) return `${city}, ${country}`.slice(0, 120);
    if (city) return city;
    if (country) return country;
    return null;
  } catch {
    return null;
  }
}

async function resolveExistingUserId(userId?: number | null): Promise<number | null> {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true },
  });
  if (!user || user.role === 'SUPER_ADMIN') return null;
  return user.id;
}

async function incrementDailyMetric(options: {
  date: string;
  isNewVisitor: boolean;
  mobile: boolean;
}): Promise<void> {
  const { date, isNewVisitor, mobile } = options;
  await prisma.dailySiteMetric.upsert({
    where: { date },
    create: {
      date,
      uniqueVisitors: isNewVisitor ? 1 : 0,
      pageViews: 1,
      mobileVisitors: isNewVisitor && mobile ? 1 : 0,
      desktopVisitors: isNewVisitor && !mobile ? 1 : 0,
    },
    update: {
      pageViews: { increment: 1 },
      ...(isNewVisitor
        ? {
            uniqueVisitors: { increment: 1 },
            ...(mobile ? { mobileVisitors: { increment: 1 } } : { desktopVisitors: { increment: 1 } }),
          }
        : {}),
    },
  });
}

/**
 * רושם צפייה או ביקור של מבקר.
 * מבקר חדש נוצר פעם אחת. מבקר קיים מעדכן מונים בלבד, גם אם חזר ביום אחר.
 */
export async function recordDailyVisit(
  visitorId: string,
  userAgent: string,
  isNewVisit = true,
  extras?: { userId?: number | null; location?: string | null },
): Promise<void> {
  if (isBotUserAgent(userAgent)) return;

  const date = jerusalemDateKey();
  const mobile = isMobileUserAgent(userAgent);
  const deviceType = mobile ? 'MOBILE' : 'DESKTOP';
  const now = new Date();
  const location = extras?.location ? String(extras.location).slice(0, 120) : null;
  const linkedUserId = await resolveExistingUserId(extras?.userId);

  const existing = await prisma.siteVisitor.findUnique({
    where: { visitorId },
    select: { id: true },
  });

  if (!existing) {
    try {
      await prisma.siteVisitor.create({
        data: {
          visitorId,
          userId: linkedUserId,
          deviceType,
          location,
          visitCount: 1,
          pageViews: 1,
          firstVisitAt: now,
          lastVisitAt: now,
        },
      });
      await incrementDailyMetric({ date, isNewVisitor: true, mobile });
      return;
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
    }
  }

  await prisma.siteVisitor.update({
    where: { visitorId },
    data: {
      pageViews: { increment: 1 },
      lastVisitAt: now,
      ...(isNewVisit ? { visitCount: { increment: 1 } } : {}),
      ...(location ? { location } : {}),
      ...(linkedUserId ? { userId: linkedUserId } : {}),
    },
  });
  await incrementDailyMetric({ date, isNewVisitor: false, mobile });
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

export type SiteVisitorRow = {
  id: number;
  userId: number | null;
  name: string | null;
  phone: string | null;
  deviceType: string;
  location: string | null;
  visitCount: number;
  pageViews: number;
  firstVisitAt: string;
  lastVisitAt: string;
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
  totalVisits: number;
  totalPageViews: number;
  conversionRate: number;
  periodRegistrations: number;
  days: TrafficDayStat[];
  visitors: SiteVisitorRow[];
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

  const [rows, visitorTotals, visitorRows, signups] = await Promise.all([
    prisma.dailySiteMetric.findMany({
      where: { date: { gte: start < start30 ? start : start30, lte: end > today ? end : today } },
    }),
    prisma.siteVisitor.aggregate({
      _count: { id: true },
      _sum: { visitCount: true, pageViews: true },
    }),
    prisma.siteVisitor.findMany({
      orderBy: [{ lastVisitAt: 'desc' }, { id: 'desc' }],
      take: VISITOR_LIST_LIMIT,
      select: {
        id: true,
        userId: true,
        deviceType: true,
        location: true,
        visitCount: true,
        pageViews: true,
        firstVisitAt: true,
        lastVisitAt: true,
        user: { select: { name: true, phone: true } },
      },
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
  const totalUniqueVisitors = visitorTotals._count.id || 0;

  return {
    todayUniqueVisitors: todayRow?.uniqueVisitors || 0,
    todayPageViews: todayRow?.pageViews || 0,
    todayMobileVisitors: todayRow?.mobileVisitors || 0,
    todayDesktopVisitors: todayRow?.desktopVisitors || 0,
    last30DaysUniqueVisitors,
    last30DaysMobileVisitors,
    last30DaysDesktopVisitors,
    totalUniqueVisitors,
    totalVisits: visitorTotals._sum.visitCount || 0,
    totalPageViews: visitorTotals._sum.pageViews || 0,
    conversionRate: conversionRate(periodRegistrations, periodVisitors),
    periodRegistrations,
    days,
    visitors: visitorRows.map((row) => ({
      id: row.id,
      userId: row.userId,
      name: row.user?.name || null,
      phone: row.user?.phone || null,
      deviceType: row.deviceType,
      location: row.location,
      visitCount: row.visitCount,
      pageViews: row.pageViews,
      firstVisitAt: row.firstVisitAt.toISOString(),
      lastVisitAt: row.lastVisitAt.toISOString(),
    })),
  };
}
