import prisma from '../Config/db';
import { QueueService } from './queueService';
import { NotificationService } from './notificationService';
import { GoogleCalendarController } from '../Controllers/googleCalendarController';

type WaitlistRow = Awaited<ReturnType<typeof prisma.waitlist.findMany>>[number] & {
  client: { id: number; name: string; phone: string; email: string | null };
  service: { id: number; name: string };
  business: {
    id: number;
    name: string;
    ownerId: number;
    muteNotifications?: boolean;
    minAdvanceMinutes?: number | null;
    waitlistCutoffMinutes?: number | null;
  };
};

const dateStamp = (value: Date) => {
  const day = String(value.getDate()).padStart(2, '0');
  const month = String(value.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${value.getFullYear()}`;
};

const dateKeyFromDate = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;

const jerusalemDateKey = (value: Date) => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value).slice(0, 10);
  } catch {
    return dateKeyFromDate(value);
  }
};

const calendarKeys = (value: Date) => Array.from(new Set([dateKeyFromDate(value), jerusalemDateKey(value)]));

const localMidnight = (dateStr: string) => {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1, 0, 0, 0, 0);
};

export class WaitlistService {
  private static busy = false;

  public static async join(input: {
    clientId: number;
    businessId: number;
    serviceId: number;
    serviceIds?: number[];
    staffId?: number | null;
    dateStr: string;
  }) {
    const dateStr = String(input.dateStr || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw Object.assign(new Error('יש לבחור תאריך תקין לרשימת ההמתנה.'), { status: 400 });
    }

    const date = localMidnight(dateStr);
    const endOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
    if (endOfDay.getTime() <= Date.now()) {
      throw Object.assign(new Error('היום הזה כבר עבר. אי אפשר להצטרף לרשימת המתנה לתאריך שעבר.'), { status: 400 });
    }

    const business = await prisma.business.findUnique({ where: { id: input.businessId } });
    if (!business) {
      throw Object.assign(new Error('העסק לא נמצא.'), { status: 404 });
    }

    const bookingDeadline = QueueService.resolveBookingDeadline(business.bookingOpenUntil, business.maxAdvanceDays);
    if (QueueService.isBeyondBookingWindow(dateStr, business.bookingOpenUntil, business.maxAdvanceDays)) {
      throw Object.assign(
        new Error(`ניתן להצטרף לרשימת ההמתנה עד ${QueueService.dottedFromIso(bookingDeadline)} בלבד.`),
        { status: 400 }
      );
    }

    const requestedIds = (input.serviceIds && input.serviceIds.length > 0 ? input.serviceIds : [input.serviceId])
      .map(Number)
      .filter((id) => Number.isFinite(id) && id > 0);
    const services = await prisma.service.findMany({
      where: { businessId: business.id, id: { in: requestedIds } },
    });
    if (services.length === 0 || !services.some((service) => service.id === Number(input.serviceId))) {
      throw Object.assign(new Error('השירות שנבחר לא נמצא בעסק.'), { status: 400 });
    }

    let staffId: number | null = input.staffId ? Number(input.staffId) : null;
    if (staffId) {
      const staff = await prisma.staff.findFirst({ where: { id: staffId, businessId: business.id } });
      if (!staff) staffId = null;
    }

    const primaryServiceId = Number(input.serviceId);
    const existing = await prisma.waitlist.findFirst({
      where: {
        clientId: input.clientId,
        businessId: business.id,
        serviceId: primaryServiceId,
        date,
      },
    });
    if (existing) return existing;

    const entry = await prisma.waitlist.create({
      data: {
        clientId: input.clientId,
        businessId: business.id,
        serviceId: primaryServiceId,
        serviceIds: requestedIds,
        staffId,
        date,
      },
      include: { service: true, client: true },
    });

    const client = await prisma.user.findUnique({ where: { id: input.clientId } });
    const owner = await prisma.user.findUnique({ where: { id: business.ownerId } });
    const dateLabel = dateStamp(date);
    const serviceName = entry.service?.name || 'טיפול';

    if (owner && !business.muteNotifications) {
      await NotificationService.notifyUser({
        userId: owner.id,
        businessId: business.id,
        title: '🔔 לקוח נכנס לרשימת המתנה',
        message: `${client?.name || 'לקוח'} ממתין/ה ל-${serviceName} בתאריך ${dateLabel}. אם יתפנה מקום, השיבוץ ייעשה אוטומטית.`,
        type: 'WAITLIST',
        skipExternal: true,
      });
    }

    if (client) {
      await NotificationService.notifyUser({
        userId: client.id,
        businessId: business.id,
        title: '🔔 נרשמת לרשימת המתנה',
        message: `נרשמת לרשימת המתנה ב-${business.name} ל-${serviceName} בתאריך ${dateLabel}. אם יתפנה מקום, התור יישמר אוטומטית.`,
        type: 'WAITLIST',
        skipExternal: true,
      });
    }

    return entry;
  }

  public static async processAll(): Promise<void> {
    if (WaitlistService.busy) return;
    WaitlistService.busy = true;
    try {
      const rows = await prisma.waitlist.findMany({
        include: { client: true, service: true, business: true },
        orderBy: { createdAt: 'asc' },
      });

      const now = new Date();
      const active: WaitlistRow[] = [];
      const cutoff = calendarKeys(now).slice().sort()[0];

      for (const row of rows) {
        const typed = row as WaitlistRow;
        const rowKeys = calendarKeys(new Date(row.date));
        if (rowKeys.every((key) => key < cutoff)) {
          await WaitlistService.expireEntry(
            typed,
            `שלום ${row.client?.name || ''}, לא התפנה מקום בזמן ל${row.service?.name || 'הטיפול'} ב-${row.business?.name || 'העסק'}. הוסרת מרשימת ההמתנה.`
          );
          continue;
        }

        const dateStr = dateKeyFromDate(new Date(row.date));
        const buffer = WaitlistService.leadBufferMinutes(typed.business);
        const deadlineSlot = await WaitlistService.lastPossibleSlot(typed, dateStr);
        const todayKey = QueueService.jerusalemTodayKey(now);
        const deadlineReached = deadlineSlot
          ? QueueService.isPastSlot(dateStr, deadlineSlot, now) || QueueService.isBeforeMinAdvance(dateStr, deadlineSlot, buffer, now)
          : dateStr <= todayKey;

        if (deadlineReached) {
          await WaitlistService.expireEntry(
            typed,
            `שלום ${row.client?.name || ''}, לא נפתח תור בזמן שמאפשר להגיע אל ${row.business?.name || 'העסק'} ל${row.service?.name || 'הטיפול'}. ההמתנה הסתיימה והוסרת מהרשימה.`
          );
          continue;
        }

        active.push(typed);
      }

      for (const row of active) {
        await WaitlistService.tryBookEntry(row);
      }
    } finally {
      WaitlistService.busy = false;
    }
  }

  public static async cancelForOwner(waitlistId: number, ownerId: number) {
    const entry = await prisma.waitlist.findUnique({
      where: { id: waitlistId },
      include: { client: true, service: true, business: true },
    });

    if (!entry || entry.business.ownerId !== ownerId) {
      throw Object.assign(new Error('אינך בעל העסק המורשה להסיר המתנה זו.'), { status: 403 });
    }

    await prisma.waitlist.delete({ where: { id: entry.id } });
    const dateLabel = dateStamp(new Date(entry.date));
    const serviceName = entry.service?.name || 'טיפול';

    if (entry.client) {
      await NotificationService.notifyUser({
        userId: entry.clientId,
        businessId: entry.businessId,
        phone: entry.client.phone,
        email: entry.client.email,
        title: 'רשימת ההמתנה בוטלה',
        message: `הבקשה שלך להמתנה ב-${entry.business.name} ל-${serviceName} בתאריך ${dateLabel} בוטלה על ידי בית העסק.`,
        type: 'WAITLIST',
      });
    }

    return { id: entry.id };
  }

  public static async cancelForClient(waitlistId: number, clientId: number) {
    const entry = await prisma.waitlist.findUnique({
      where: { id: waitlistId },
      include: { client: true, service: true, business: true },
    });

    if (!entry || entry.clientId !== clientId) {
      throw Object.assign(new Error('לא נמצאה בקשת המתנה לביטול.'), { status: 404 });
    }

    await prisma.waitlist.delete({ where: { id: entry.id } });
    const dateLabel = dateStamp(new Date(entry.date));
    const serviceName = entry.service?.name || 'טיפול';

    if (entry.business?.ownerId && !entry.business.muteNotifications) {
      await NotificationService.notifyUser({
        userId: entry.business.ownerId,
        businessId: entry.businessId,
        title: 'לקוח יצא מרשימת ההמתנה',
        message: `${entry.client?.name || 'לקוח'} ביטל/ה את ההמתנה ל-${serviceName} בתאריך ${dateLabel}.`,
        type: 'WAITLIST',
        skipExternal: true,
      });
    }

    return { id: entry.id };
  }

  public static async convertForOwner(waitlistId: number, ownerId: number) {
    const entry = await prisma.waitlist.findUnique({
      where: { id: waitlistId },
      include: { client: true, service: true, business: true },
    });

    if (!entry || entry.business.ownerId !== ownerId) {
      throw Object.assign(new Error('אינך בעל העסק המורשה לבצע שיבוץ זה.'), { status: 403 });
    }

    const booked = await WaitlistService.tryBookEntry(entry as WaitlistRow, false);
    if (!booked) {
      throw Object.assign(new Error('לא נמצא חלון זמן פנוי לשיבוץ ביום זה.'), { status: 400 });
    }
    return booked;
  }

  private static leadBufferMinutes(business?: { waitlistCutoffMinutes?: number | null; minAdvanceMinutes?: number | null } | null): number {
    return Math.max(business?.waitlistCutoffMinutes ?? 60, business?.minAdvanceMinutes ?? 0);
  }

  private static async expireEntry(entry: WaitlistRow, message: string): Promise<void> {
    await prisma.waitlist.delete({ where: { id: entry.id } }).catch(() => undefined);
    await NotificationService.notifyUser({
      userId: entry.clientId,
      businessId: entry.businessId,
      phone: entry.client?.phone,
      email: entry.client?.email,
      title: 'רשימת ההמתנה נסגרה',
      message,
      type: 'WAITLIST',
    });
  }

  /** השעה האחרונה שאפשר עדיין לשבץ באותו יום עסקים, בלי קשר לתורים שכבר תפוסים. */
  private static async lastPossibleSlot(entry: WaitlistRow, dateStr: string): Promise<string | null> {
    const serviceIds = entry.serviceIds?.length ? entry.serviceIds : [entry.serviceId];
    try {
      const opening = await QueueService.getDayOpenings(entry.businessId, serviceIds, dateStr, entry.staffId);
      const pool = opening.capacitySlots.length > 0 ? opening.capacitySlots : opening.slots;
      return pool.length > 0 ? pool[pool.length - 1] : null;
    } catch {
      return null;
    }
  }

  private static async tryBookEntry(entry: WaitlistRow, enforceLeadTime = true) {
    const dateStr = dateKeyFromDate(entry.date);
    const serviceIds = entry.serviceIds?.length ? entry.serviceIds : [entry.serviceId];

    const sameDay = await prisma.appointment.findFirst({
      where: {
        clientId: entry.clientId,
        businessId: entry.businessId,
        date: entry.date,
        status: { in: ['CONFIRMED', 'PENDING', 'PAID'] },
      },
    });
    if (sameDay) {
      await prisma.waitlist.delete({ where: { id: entry.id } }).catch(() => undefined);
      return null;
    }

    let slots: string[] = [];
    try {
      slots = await QueueService.getAvailableSlots(entry.businessId, serviceIds, dateStr, entry.staffId);
    } catch {
      return null;
    }

    const now = new Date();
    const buffer = WaitlistService.leadBufferMinutes(entry.business);
    const futureSlots = slots.filter((slot) => {
      if (QueueService.isPastSlot(dateStr, slot, now)) return false;
      if (enforceLeadTime && QueueService.isBeforeMinAdvance(dateStr, slot, buffer, now)) return false;
      return true;
    });

    for (const startTime of futureSlots) {
      try {
        const appointment = await QueueService.createAppointment({
          userId: entry.clientId,
          businessId: entry.businessId,
          serviceId: serviceIds[0],
          serviceIds,
          staffId: entry.staffId,
          dateStr,
          startTime,
        });

        await prisma.waitlist.delete({ where: { id: entry.id } }).catch(() => undefined);

        const when = new Date(appointment.date);
        const dateLabel = dateStamp(when);
        const staffNote = appointment.staffName ? ` אצל ${appointment.staffName}` : '';
        const serviceName = appointment.service?.name || entry.service?.name || 'טיפול';

        await NotificationService.notifyUser({
          userId: entry.clientId,
          businessId: entry.businessId,
          phone: entry.client?.phone,
          email: entry.client?.email,
          title: '✅ התפנה מקום והתור שלך נקבע',
          message: `שלום ${entry.client?.name || ''}, התפנה מקום ב-${entry.business?.name || 'העסק'}${staffNote}. התור ל-${serviceName} נקבע לתאריך ${dateLabel} בשעה ${appointment.startTime}.`,
          type: 'WAITLIST',
        });

        if (entry.business?.ownerId && !entry.business.muteNotifications) {
          await NotificationService.notifyUser({
            userId: entry.business.ownerId,
            businessId: entry.businessId,
            title: '📅 שובץ לקוח מרשימת ההמתנה',
            message: `${entry.client?.name || 'לקוח'} שובץ אוטומטית ל-${serviceName}${staffNote} בתאריך ${dateLabel} בשעה ${appointment.startTime}.`,
            type: 'BOOKING',
            skipExternal: true,
          });
        }

        await GoogleCalendarController.syncAppointmentToGoogle(entry.businessId, {
          ...appointment,
          client: entry.client,
        });

        return appointment;
      } catch {
        continue;
      }
    }

    return null;
  }

  public static async listForBusinessDateRange(businessId: number, fromKey: string, toKey: string) {
    const [startYear, startMonth, startDay] = fromKey.split('-').map(Number);
    const [endYear, endMonth, endDay] = toKey.split('-').map(Number);
    const windowStart = new Date(startYear, (startMonth || 1) - 1, (startDay || 1) - 2, 0, 0, 0, 0);
    const windowEnd = new Date(endYear, (endMonth || 1) - 1, (endDay || 1) + 2, 23, 59, 59, 999);

    const rows = await prisma.waitlist.findMany({
      where: {
        businessId,
        date: { gte: windowStart, lte: windowEnd },
      },
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        service: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return rows.filter((row) =>
      calendarKeys(new Date(row.date)).some((key) => key >= fromKey && key <= toKey)
    );
  }
}
