// src/Services/queueService.ts
import prisma from '../Config/db';
import crypto from 'crypto';
import { AvailabilityCache } from './availabilityCache';
import { BoundedCache } from '../Utils/boundedCache';

type OpeningResult = { slots: string[]; capacitySlots: string[]; staffWorks: boolean };
type BookingPolicy = {
  minAdvanceMinutes: number | null;
  maxAdvanceDays: number | null;
  bookingOpenUntil: Date | string | null;
} | null;
type CachedService = { id: number; name: string; durationMinutes: number; price?: number | null };

const OPENING_RESULT_TTL_MS = 60_000;
const OPENING_ENTRY_TTL_MS = 5 * 60_000;
const POLICY_TTL_MS = 20_000;
const SERVICE_TTL_MS = 20_000;

const openingFlights = new BoundedCache<string, Promise<OpeningResult>>({
  maxEntries: 1000,
  defaultTtlMs: OPENING_ENTRY_TTL_MS,
});
const policyCache = new BoundedCache<number, BookingPolicy>({
  maxEntries: 1000,
  defaultTtlMs: POLICY_TTL_MS,
});
const serviceCache = new BoundedCache<string, CachedService[]>({
  maxEntries: 1000,
  defaultTtlMs: SERVICE_TTL_MS,
});

export class QueueService {

  /**
   * עוזר אלגוריתמי: הופך שעה בפורמט סטרינג (HH:MM) למספר דקות כולל מתחילת היום
   * משמש לביצוע השוואות מתמטיות קלות בין זמנים (למשל: "09:30" הופך ל-570 דקות)
   */
  public static timeToMinutes(timeStr: string, asEnd = false): number {
    const minutes = QueueService.clockToMinutes(timeStr, asEnd);
    if (Number.isNaN(minutes)) {
       throw new Error(`Invalid time format: "${timeStr}". Expected HH:MM between 00:00 and 23:59.`);
    }
    return minutes;
  }

  public static parseIsoDate(dateStr: string): { year: number; month: number; day: number } | null {
    const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
    return { year, month, day };
  }

  /** Weekday of a calendar date. Sunday = 0. Independent of the server timezone. */
  public static weekdayIndex(year: number, month: number, day: number): number {
    return new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
  }

  public static jerusalemDateKey(value: Date): string {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(value);
    return formatted.slice(0, 10);
  }

  public static jerusalemTodayKey(now: Date = new Date()): string {
    return QueueService.jerusalemDateKey(now);
  }

  /** Wall-clock time in Asia/Jerusalem as an absolute instant. */
  public static zonedWallTime(year: number, month: number, day: number, hour: number, minute: number): Date {
    const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = fmt.formatToParts(utcGuess);
    const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    let wallHour = pick('hour');
    if (wallHour === 24) wallHour = 0;
    const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), wallHour, pick('minute'), pick('second'));
    return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime()));
  }

  public static dottedFromIso(dateStr: string): string {
    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts) return '';
    return `${String(parts.day).padStart(2, '0')}.${String(parts.month).padStart(2, '0')}.${parts.year}`;
  }

  public static formatJerusalemDotted(value: Date): string {
    return QueueService.dottedFromIso(QueueService.jerusalemDateKey(value));
  }

  public static isPastSlot(dateStr: string, startTime: string, now: Date = new Date()): boolean {
    const parts = QueueService.parseIsoDate(dateStr);
    const [hours, mins] = String(startTime || '').split(':').map(Number);
    if (!parts || Number.isNaN(hours) || Number.isNaN(mins)) return false;
    return QueueService.zonedWallTime(parts.year, parts.month, parts.day, hours, mins).getTime() <= now.getTime();
  }

  public static isBeforeMinAdvance(dateStr: string, startTime: string, minAdvanceMinutes: number, now: Date = new Date()): boolean {
    const minutesAhead = Number(minAdvanceMinutes || 0);
    if (!Number.isFinite(minutesAhead) || minutesAhead <= 0) return false;

    const parts = QueueService.parseIsoDate(dateStr);
    const [hours, mins] = String(startTime || '').split(':').map(Number);
    if (!parts || Number.isNaN(hours) || Number.isNaN(mins)) return false;

    const start = QueueService.zonedWallTime(parts.year, parts.month, parts.day, hours, mins);
    return start.getTime() < now.getTime() + minutesAhead * 60 * 1000;
  }

  public static normalizeMaxAdvanceDays(value: unknown): number {
    const days = Number(value);
    return [14, 30, 60, 90].includes(days) ? days : 30;
  }

  /** Calendar date `days` ahead of an ISO date, independent of the server timezone. */
  public static addCalendarDays(dateStr: string, days: number): string | null {
    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts || !Number.isFinite(days)) return null;
    const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
    return QueueService.calendarKey(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
  }

  /** True when the calendar date is after today + maxAdvanceDays in Asia/Jerusalem. */
  public static isBeyondMaxAdvance(dateStr: string, maxAdvanceDays: number, now: Date = new Date()): boolean {
    return QueueService.isBeyondBookingWindow(dateStr, null, maxAdvanceDays, now);
  }

  public static normalizeIsoDate(value: unknown): string | null {
    const iso = String(value || '').trim().slice(0, 10);
    return QueueService.parseIsoDate(iso) ? iso : null;
  }

  /**
   * Last bookable calendar day. An explicit bookingOpenUntil wins.
   * When it is empty, the legacy maxAdvanceDays window stays in force (default 30).
   */
  public static resolveBookingDeadline(bookingOpenUntil: unknown, maxAdvanceDays: unknown, now: Date = new Date()): string {
    const explicit = QueueService.normalizeIsoDate(bookingOpenUntil);
    if (explicit) return explicit;
    return QueueService.addCalendarDays(
      QueueService.jerusalemTodayKey(now),
      QueueService.normalizeMaxAdvanceDays(maxAdvanceDays)
    ) || QueueService.jerusalemTodayKey(now);
  }

  /** True when the calendar date is after the business booking window. */
  public static isBeyondBookingWindow(
    dateStr: string,
    bookingOpenUntil: unknown,
    maxAdvanceDays: unknown,
    now: Date = new Date()
  ): boolean {
    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts) return true;
    const lastAllowed = QueueService.resolveBookingDeadline(bookingOpenUntil, maxAdvanceDays, now);
    return QueueService.calendarKey(parts.year, parts.month, parts.day) > lastAllowed;
  }

  /** Shown to people. 24:00 is midnight at the end of the day and is drawn as 00:00. */
  public static displayClock(timeStr: string): string {
    const cleaned = String(timeStr || '').trim().replace(/[\u200e\u200f]/g, '');
    if (cleaned === '24:00' || cleaned === '24:00:00') return '00:00';
    return cleaned;
  }

  private static calendarKey(year: number, month: number, day: number): string {
    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  private static jerusalemQueryWindow(year: number, month: number, day: number): { gte: Date; lte: Date } {
    return {
      gte: new Date(Date.UTC(year, month - 1, day - 2, 0, 0, 0)),
      lte: new Date(Date.UTC(year, month - 1, day + 2, 23, 59, 59)),
    };
  }

  private static onJerusalemDay<T extends { date: Date }>(rows: T[], year: number, month: number, day: number): T[] {
    const key = QueueService.calendarKey(year, month, day);
    return rows.filter((row) => QueueService.jerusalemDateKey(new Date(row.date)) === key);
  }

  /**
   * עוזר אלגוריתמי: הופך מספר דקות כולל חזרה לפורמט שעון סטנדרטי (HH:MM)
   */
  public static minutesToTime(minutes: number): string {
    // הגנה: בדיקה שמספר הדקות אינו שלילי ואינו חורג מטווח הדקות של יממה (0 עד 1439)
    if (minutes < 0 || minutes >= 1440 || isNaN(minutes)) {
      throw new Error(`Invalid minutes value: ${minutes}. Expected a number between 0 and 1439.`);
    }

    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

   
  private static async computeSlotsForSchedule(
    schedule: { isOpen: boolean; openTime: string; closeTime: string } | null,
    breaks: { startTime: string; endTime: string }[],
    existingAppointments: { startTime: string; endTime: string }[],
    duration: number
  ): Promise<string[]> {
    if (!schedule || !schedule.isOpen) return [];

    const slots: string[] = [];
    const startTotalMinutes = QueueService.clockToMinutes(schedule.openTime);
    const endTotalMinutes = QueueService.clockToMinutes(schedule.closeTime, true);
    if (Number.isNaN(startTotalMinutes) || Number.isNaN(endTotalMinutes) || endTotalMinutes <= startTotalMinutes) {
      return [];
    }

    // איחוד כל הזמנים החסומים של העובד (תורים קיימים + כל ההפסקות שלו באותו יום)
    const blockedIntervals = [
      ...existingAppointments.map(a => ({ start: a.startTime, end: a.endTime, isBreak: false })),
      ...breaks.map(b => ({ start: b.startTime, end: b.endTime, isBreak: true }))
    ];

    let currentTotal = startTotalMinutes;

    while (currentTotal + duration <= endTotalMinutes) {
      const currentEndTotal = currentTotal + duration;
      let isAvailable = true;
      let jumpToMinutes: number | null = null;

      for (const block of blockedIntervals) {
        const bStartTotal = QueueService.clockToMinutes(block.start);
        const bEndTotal = QueueService.clockToMinutes(block.end, true);
        if (Number.isNaN(bStartTotal) || Number.isNaN(bEndTotal)) continue;

        if (currentTotal < bEndTotal && currentEndTotal > bStartTotal) {
          isAvailable = false;
          if (block.isBreak) {
            jumpToMinutes = bEndTotal;
          }
          break;
        }
      }

      if (!isAvailable && jumpToMinutes !== null && jumpToMinutes > currentTotal) {
        currentTotal = jumpToMinutes;
        continue;
      }

      if (isAvailable) {
        const hourStr = String(Math.floor(currentTotal / 60)).padStart(2, '0');
        const minStr = String(currentTotal % 60).padStart(2, '0');
        slots.push(QueueService.displayClock(`${hourStr}:${minStr}`));
      }

      currentTotal += duration;
    }

    return slots;
  }
  private static canMemberPerformServices(member: any, reqServiceIds: number[]): boolean {
    if (!member.services || member.services.length === 0) return true;
    const memberServiceIds = member.services.map((s: any) => s.id);
    return reqServiceIds.every(id => memberServiceIds.includes(Number(id)));
  }

  
  public static isFullDayClosure(block: { staffId?: number | null; startTime: string; endTime: string }): boolean {
    if (block.staffId != null) return false;
    const start = QueueService.clockToMinutes(block.startTime);
    const end = QueueService.clockToMinutes(block.endTime, true);
    return !Number.isNaN(start) && !Number.isNaN(end) && start <= 0 && end >= (23 * 60 + 59);
  }

  public static async blocksForCalendarDay(businessId: number, dateStr: string) {
    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts || !businessId) return [];
    const window = QueueService.jerusalemQueryWindow(parts.year, parts.month, parts.day);
    const rows = await prisma.blockedTime.findMany({
      where: { businessId, date: window },
    });
    return QueueService.onJerusalemDay(rows, parts.year, parts.month, parts.day);
  }

  private static async appointmentsForCalendarDay(
    db: any,
    businessId: number,
    year: number,
    month: number,
    day: number,
    staffId?: number | null
  ): Promise<{ startTime: string; endTime: string }[]> {
    const window = QueueService.jerusalemQueryWindow(year, month, day);
    const rows: Array<{ date: Date; startTime: string; endTime: string }> = await db.appointment.findMany({
      where: {
        businessId,
        date: window,
        status: { notIn: ['CANCELED', 'NO_SHOW'] },
        ...(staffId ? { OR: [{ staffId }, { staffId: null }] } : {}),
      },
      select: { date: true, startTime: true, endTime: true },
    });
    return QueueService.onJerusalemDay(rows, year, month, day).map((row) => ({
      startTime: row.startTime,
      endTime: row.endTime,
    }));
  }

  /**
   * slots = שעות פנויות אחרי תורים קיימים.
   * capacitySlots = אותן שעות בלי תורים (רק משמרת, הפסקות וחסימות).
   * staffWorks = יש משמרת פתוחה ביום הזה.
   * יום מלא בתורים: capacitySlots לא ריק ו-slots ריק.
   */
  public static getDayOpenings(
    businessId: number,
    serviceIds: number[],
    dateStr: string,
    staffId?: number | null
  ): Promise<{ slots: string[]; capacitySlots: string[]; staffWorks: boolean }> {
    const key = `${businessId}|${[...serviceIds].map(Number).sort((a, b) => a - b).join(',')}|${dateStr}|${staffId || ''}|${AvailabilityCache.current(businessId)}`;
    const pending = openingFlights.get(key);
    if (pending) return pending;
    const flight = QueueService.computeDayOpenings(businessId, serviceIds, dateStr, staffId).finally(() => {
      const timer = setTimeout(() => {
        if (openingFlights.get(key) === flight) openingFlights.delete(key);
      }, OPENING_RESULT_TTL_MS);
      timer.unref();
    });
    openingFlights.set(key, flight, OPENING_ENTRY_TTL_MS);
    return flight;
  }

  private static async computeDayOpenings(
    businessId: number,
    serviceIds: number[],
    dateStr: string,
    staffId?: number | null
  ): Promise<{ slots: string[]; capacitySlots: string[]; staffWorks: boolean }> {
    const empty = { slots: [] as string[], capacitySlots: [] as string[], staffWorks: false };
    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts) return empty;

    const { year, month, day } = parts;
    const dayOfWeek = QueueService.weekdayIndex(year, month, day);

    const [businessHours, dayBlockedTimes, services, allStaff] = await Promise.all([
      prisma.workingHours.findFirst({
        where: { businessId, day: dayOfWeek },
      }),
      QueueService.blocksForCalendarDay(businessId, QueueService.calendarKey(year, month, day)),
      prisma.service.findMany({
        where: { id: { in: serviceIds }, businessId },
      }),
      prisma.staff.findMany({
        where: { businessId },
        include: {
          workingHours: true,
          breaks: true,
          services: { select: { id: true } },
        },
      }),
    ]);

    if (!businessHours || !businessHours.isOpen) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }

    if (dayBlockedTimes.some((block) => QueueService.isFullDayClosure(block))) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }
    const duration = services.length > 0
      ? services.reduce((sum, srv) => sum + srv.durationMinutes, 0)
      : 30;

    const partialBlocks = (memberId?: number | null) => dayBlockedTimes
      .filter((block) => !QueueService.isFullDayClosure(block))
      .filter((block) => block.staffId == null || (memberId != null && block.staffId === memberId))
      .map((block) => ({ startTime: block.startTime, endTime: block.endTime }));

    const scheduleOf = (member: (typeof allStaff)[number]) => {
      if (member.workingHours.length === 0) return businessHours;
      return member.workingHours.find((hours) => hours.day === dayOfWeek) || null;
    };

    const worksToday = (member: (typeof allStaff)[number]) => {
      const schedule = scheduleOf(member);
      return Boolean(schedule && schedule.isOpen);
    };

    if (allStaff.length === 0) {
      const apps = await QueueService.appointmentsForCalendarDay(prisma, businessId, year, month, day);
      const blocks = partialBlocks(null);
      const capacitySlots = await this.computeSlotsForSchedule(businessHours, blocks, [], duration);
      const slots = await this.computeSlotsForSchedule(businessHours, blocks, apps, duration);
      return { slots, capacitySlots, staffWorks: true };
    }

    if (staffId) {
      const member = allStaff.find((item) => item.id === Number(staffId));
      if (!member || !worksToday(member) || !this.canMemberPerformServices(member, serviceIds)) {
        return empty;
      }
      const memberSchedule = scheduleOf(member);
      const dayBreaks = member.breaks.filter((brk) => brk.day === dayOfWeek);
      const blocks = [...dayBreaks, ...partialBlocks(member.id)];
      const apps = await QueueService.appointmentsForCalendarDay(prisma, businessId, year, month, day, member.id);
      const capacitySlots = await this.computeSlotsForSchedule(memberSchedule, blocks, [], duration);
      const slots = await this.computeSlotsForSchedule(memberSchedule, blocks, apps, duration);
      return { slots, capacitySlots, staffWorks: true };
    }

    const combined = new Set<string>();
    const capacity = new Set<string>();
    let staffWorks = false;

    for (const member of allStaff) {
      if (!worksToday(member)) continue;
      staffWorks = true;
      if (!this.canMemberPerformServices(member, serviceIds)) continue;
      const memberSchedule = scheduleOf(member);
      const dayBreaks = member.breaks.filter((brk) => brk.day === dayOfWeek);
      const blocks = [...dayBreaks, ...partialBlocks(member.id)];
      const apps = await QueueService.appointmentsForCalendarDay(prisma, businessId, year, month, day, member.id);
      const openSlots = await this.computeSlotsForSchedule(memberSchedule, blocks, [], duration);
      const taken = await this.computeSlotsForSchedule(memberSchedule, blocks, apps, duration);
      openSlots.forEach((slot) => capacity.add(slot));
      taken.forEach((slot) => combined.add(slot));
    }

    return {
      slots: Array.from(combined).sort(),
      capacitySlots: Array.from(capacity).sort(),
      staffWorks,
    };
  }

  public static async getAvailableSlots(
    businessId: number,
    serviceIds: number[],
    dateStr: string,
    staffId?: number | null
  ): Promise<string[]> {
    const opening = await this.getDayOpenings(businessId, serviceIds, dateStr, staffId);
    return opening.slots;
  }

  /**
   * קורא את שעות הפעילות והמשמרות העדכניות מהמסד ממש לפני יצירת תור.
   * OUTSIDE_BUSINESS_HOURS — השעה מחוץ לחלון העדכני.
   * STAFF_OFF_DAY — לעובד שנבחר אין משמרת ביום הזה.
   */
  public static bustOpenings(businessId: number, dateStr?: string): void {
    const prefix = `${businessId}|`;
    for (const key of openingFlights.keys()) {
      if (!key.startsWith(prefix)) continue;
      if (dateStr && !key.includes(`|${dateStr}|`)) continue;
      openingFlights.delete(key);
    }
  }

  public static async assertSlotInsideLiveHours(data: {
    businessId: number;
    serviceIds: number[];
    staffId?: number | null;
    dateStr: string;
    startTime: string;
  }): Promise<void> {
    const parts = QueueService.parseIsoDate(data.dateStr);
    if (!parts) {
      throw new Error('תאריך לא תקין.');
    }
    const { year, month, day } = parts;
    const opening = await this.getDayOpenings(data.businessId, data.serviceIds, data.dateStr, data.staffId);
    if (opening.slots.includes(data.startTime)) return;

    const dayOfWeek = QueueService.weekdayIndex(year, month, day);
    const dayBlockedTimes = await QueueService.blocksForCalendarDay(
      data.businessId,
      QueueService.calendarKey(year, month, day)
    );
    const businessClosedAllDay = dayBlockedTimes.some((block) => QueueService.isFullDayClosure(block));
    if (businessClosedAllDay) {
      throw new Error('BUSINESS_CLOSED_TODAY');
    }

    const services = await prisma.service.findMany({
      where: { id: { in: data.serviceIds }, businessId: data.businessId },
    });
    const duration = services.length > 0
      ? services.reduce((sum, service) => sum + service.durationMinutes, 0)
      : 30;

    const startMin = QueueService.clockToMinutes(data.startTime);
    if (Number.isNaN(startMin)) {
      throw new Error('OUTSIDE_BUSINESS_HOURS');
    }
    const endMin = startMin + duration;

    const businessHours = await prisma.workingHours.findFirst({
      where: { businessId: data.businessId, day: dayOfWeek },
    });

    const fitsWindow = (openTime: string, closeTime: string): boolean => {
      const open = QueueService.clockToMinutes(openTime);
      const close = QueueService.clockToMinutes(closeTime, true);
      if (Number.isNaN(open) || Number.isNaN(close)) return false;
      return startMin >= open && endMin <= close;
    };

    if (!businessHours || !businessHours.isOpen || !fitsWindow(businessHours.openTime, businessHours.closeTime)) {
      throw new Error('OUTSIDE_BUSINESS_HOURS');
    }

    const staff = await prisma.staff.findMany({
      where: { businessId: data.businessId },
      include: { workingHours: true, breaks: true },
    });

    const overlapsWindow = (startTime: string, endTime: string): boolean => {
      const blockStart = QueueService.clockToMinutes(startTime);
      const blockEnd = QueueService.clockToMinutes(endTime, true);
      if (Number.isNaN(blockStart) || Number.isNaN(blockEnd)) return false;
      return startMin < blockEnd && endMin > blockStart;
    };

    if (staff.length === 0) {
      const businessBlocks = dayBlockedTimes.filter((block) => block.staffId === null);
      if (businessBlocks.some((block) => overlapsWindow(block.startTime, block.endTime))) {
        throw new Error('BREAK_CONFLICT');
      }
      return;
    }

    const memberFits = (member: (typeof staff)[number]): boolean => {
      if (member.workingHours.length === 0) return true;
      const today = member.workingHours.find((hours) => hours.day === dayOfWeek);
      if (!today || !today.isOpen) return false;
      return fitsWindow(today.openTime, today.closeTime);
    };

    const memberAvailable = (member: (typeof staff)[number]): boolean => {
      if (!memberFits(member)) return false;
      if (member.breaks.some((brk) => brk.day === dayOfWeek && overlapsWindow(brk.startTime, brk.endTime))) {
        return false;
      }
      const blocks = dayBlockedTimes.filter((block) => block.staffId === null || block.staffId === member.id);
      if (blocks.some((block) => overlapsWindow(block.startTime, block.endTime))) {
        return false;
      }
      return true;
    };

    if (data.staffId) {
      const member = staff.find((item) => item.id === Number(data.staffId));
      if (!member) {
        throw new Error('איש הצוות שנבחר אינו קיים.');
      }
      if (member.workingHours.length > 0) {
        const today = member.workingHours.find((hours) => hours.day === dayOfWeek);
        if (!today || !today.isOpen) {
          throw new Error('STAFF_OFF_DAY');
        }
      }
      if (!memberFits(member)) {
        throw new Error('OUTSIDE_BUSINESS_HOURS');
      }
      if (!memberAvailable(member)) {
        throw new Error('BREAK_CONFLICT');
      }
      return;
    }

    if (!staff.some((member) => memberAvailable(member))) {
      throw new Error(staff.some((member) => memberFits(member)) ? 'BREAK_CONFLICT' : 'OUTSIDE_BUSINESS_HOURS');
    }
  }

  /**
   * דקות מתחילת היום. כש-asEnd פעיל, 00:00 ו-24:00 הם חצות של סוף היום (1440) ולא תחילת היום.
   */
  /** המספר היומי הבא לעסק. היום מתחיל ב-101 ומעולם לא ממחזר מספר, גם אחרי ביטול או אי-הגעה. */
  public static async nextDailyTicket(
    db: any,
    businessId: number,
    year: number,
    month: number,
    day: number
  ): Promise<number> {
    const dayKey = QueueService.calendarKey(year, month, day);
    const window = QueueService.jerusalemQueryWindow(year, month, day);
    const rows: Array<{ date: Date; queueTicketNumber: number | null; ticketDayKey?: string | null }> = await db.appointment.findMany({
      where: {
        businessId,
        queueTicketNumber: { not: null },
        OR: [
          { ticketDayKey: dayKey },
          { date: window },
        ],
      },
      select: { date: true, queueTicketNumber: true, ticketDayKey: true },
    });
    const todays = rows.filter((row) =>
      row.ticketDayKey === dayKey || QueueService.jerusalemDateKey(new Date(row.date)) === dayKey
    );
    const highest = todays.reduce((max, row) => Math.max(max, Number(row.queueTicketNumber) || 0), 100);
    return Math.max(highest, 100) + 1;
  }

  public static isDailyTicketConflict(error: unknown): boolean {
    const err = error as { code?: string; meta?: { target?: unknown }; message?: string };
    if (err?.code !== 'P2002') return false;
    const target = err.meta?.target;
    const text = `${Array.isArray(target) ? target.join(' ') : String(target || '')} ${err.message || ''}`;
    return text.includes('queueTicketNumber') || text.includes('ticketDayKey') || text.includes('appointment_daily_ticket');
  }

  public static async withDailyTicketAttempts<T>(work: () => Promise<T>, attempts = 6): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        lastError = error;
        if (!QueueService.isDailyTicketConflict(error) || attempt === attempts - 1) {
          throw error;
        }
      }
    }
    throw lastError;
  }

  /** נועל את יום העסקים של העסק בתוך טרנזקציית Prisma למניעת מרוצי כפילות או שיבוש מונים. */
  public static async lockBusinessDay(
    db: any,
    businessId: number,
    dateOrParts: Date | { year: number; month: number; day: number }
  ): Promise<{ year: number; month: number; day: number; ticketDayKey: string }> {
    let year: number;
    let month: number;
    let day: number;
    if (dateOrParts instanceof Date) {
      const key = QueueService.jerusalemDateKey(dateOrParts);
      const parsed = QueueService.parseIsoDate(key);
      if (parsed) {
        year = parsed.year;
        month = parsed.month;
        day = parsed.day;
      } else {
        year = dateOrParts.getFullYear();
        month = dateOrParts.getMonth() + 1;
        day = dateOrParts.getDate();
      }
    } else {
      year = dateOrParts.year;
      month = dateOrParts.month;
      day = dateOrParts.day;
    }
    const ticketDayKey = QueueService.calendarKey(year, month, day);
    const lockDay = year * 10000 + month * 100 + day;
    await db.$executeRawUnsafe(
      'SELECT pg_advisory_xact_lock($1::int, $2::int)',
      Math.trunc(Number(businessId)),
      lockDay
    );
    return { year, month, day, ticketDayKey };
  }

  /** נועל את רצף המספרים של העסק והיום, ואז קורא את המקסימום. חובה לקרוא מתוך טרנזקציה. */
  public static async claimNextDailyTicket(
    db: any,
    businessId: number,
    year: number,
    month: number,
    day: number
  ): Promise<{ queueTicketNumber: number; ticketDayKey: string }> {
    const { ticketDayKey } = await QueueService.lockBusinessDay(db, businessId, { year, month, day });
    const queueTicketNumber = await QueueService.nextDailyTicket(db, businessId, year, month, day);
    return { queueTicketNumber, ticketDayKey };
  }

  /** מקצה מספר יומי חסר לתור קיים, או שומר על המספר שכבר הונפק. חוזר על עצמו אם שני תהליכים התנגשו. */
  public static async assignMissingDailyTicket(
    appointmentId: number,
    businessId: number,
    year: number,
    month: number,
    day: number,
    extraData: Record<string, unknown> = {}
  ): Promise<any> {
    return QueueService.withDailyTicketAttempts(() => prisma.$transaction(async (tx) => {
      const current = await tx.appointment.findUnique({ where: { id: appointmentId } });
      if (!current) {
        throw new Error('APPOINTMENT_NOT_FOUND');
      }
      if (current.queueTicketNumber) {
        if (Object.keys(extraData).length === 0) return current;
        return tx.appointment.update({
          where: { id: appointmentId },
          data: extraData as any,
        });
      }
      const claimed = await QueueService.claimNextDailyTicket(tx, businessId, year, month, day);
      return tx.appointment.update({
        where: { id: appointmentId },
        data: {
          ...extraData,
          queueTicketNumber: claimed.queueTicketNumber,
          ticketDayKey: claimed.ticketDayKey,
        } as any,
      });
    }, { timeout: 15000 }));
  }

  public static jerusalemClock(now: Date = new Date()): { key: string; hour: number; minute: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
    let hour = Number(pick('hour'));
    if (hour === 24) hour = 0;
    return {
      key: `${pick('year')}-${pick('month')}-${pick('day')}`,
      hour,
      minute: Number(pick('minute')),
    };
  }

  public static clockToMinutes(timeStr: string, asEnd = false): number {
    const cleaned = String(timeStr || '').trim().replace(/[\u200e\u200f]/g, '');
    const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (!match) return Number.NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) {
      return Number.NaN;
    }
    if (hours === 24 && minutes === 0) return 1440;
    if (asEnd && hours === 0 && minutes === 0) return 1440;
    if (hours > 23) return Number.NaN;
    return hours * 60 + minutes;
  }

  public static async createAppointment(data: {
    userId: number;
    businessId: number;
    serviceId: number;
    serviceIds?: number[];
    staffId?: number | null;
    clientPackageId?: number | null;
    dateStr: string;
    startTime: string;
    lockedInsert?: boolean;
  }): Promise<any> {
    const { userId, businessId, serviceId, serviceIds, staffId, dateStr, startTime, clientPackageId, lockedInsert } = data;
    const idsToCalc = serviceIds && serviceIds.length > 0 ? serviceIds : [Number(serviceId)];

    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts) {
      throw new Error('תאריך לא תקין.');
    }
    const { year, month, day } = parts;
    if (QueueService.calendarKey(year, month, day) < QueueService.jerusalemTodayKey()) {
      throw new Error('PAST_DATE');
    }
    const targetDate = new Date(year, month - 1, day);
    targetDate.setHours(0, 0, 0, 0);

    const [hours, minutes] = startTime.split(':').map(Number);

    // 1. הגנת קצה: חסימת קביעת תור לשעה שכבר עברה לפי שעון ירושלים
    const now = new Date();
    const appointmentStartDateTime = QueueService.zonedWallTime(year, month, day, hours, minutes);
    if (appointmentStartDateTime.getTime() <= now.getTime()) {
      throw new Error('לא ניתן לקבוע תור לשעה שכבר עברה.');
    }

    const businessPolicy = await policyCache.getOrLoad(
      businessId,
      () => prisma.business.findUnique({
        where: { id: businessId },
        select: { minAdvanceMinutes: true, maxAdvanceDays: true, bookingOpenUntil: true },
      }),
      POLICY_TTL_MS
    );
    const bookingDeadline = QueueService.resolveBookingDeadline(
      businessPolicy?.bookingOpenUntil,
      businessPolicy?.maxAdvanceDays,
      now
    );
    if (QueueService.isBeyondBookingWindow(dateStr, businessPolicy?.bookingOpenUntil, businessPolicy?.maxAdvanceDays, now)) {
      throw new Error(`TOO_FAR:${bookingDeadline}`);
    }
    const minAdvanceMinutes = Number(businessPolicy?.minAdvanceMinutes || 0);
    if (QueueService.isBeforeMinAdvance(dateStr, startTime, minAdvanceMinutes, now)) {
      throw new Error(`TOO_SOON:${minAdvanceMinutes}`);
    }

    const uniqueServiceIds = Array.from(new Set(idsToCalc.map(Number).filter((id) => Number.isFinite(id) && id > 0)));
    const serviceKey = `${businessId}|${uniqueServiceIds.sort((a, b) => a - b).join(',')}`;
    const services = await serviceCache.getOrLoad(
      serviceKey,
      () => prisma.service.findMany({
        where: { id: { in: uniqueServiceIds }, businessId },
      }),
      SERVICE_TTL_MS
    );

    if (services.length === 0 || services.length !== uniqueServiceIds.length) {
      throw new Error('The requested service was not found.');
    }

    const totalDuration = services.reduce((sum, srv) => sum + srv.durationMinutes, 0);
    const endMinutesTotal = hours * 60 + minutes + totalDuration;
    const endTimeStr = `${String(Math.floor(endMinutesTotal / 60)).padStart(2, '0')}:${String(endMinutesTotal % 60).padStart(2, '0')}`;

    const newStartTotal = hours * 60 + minutes;
    const newEndTotal = endMinutesTotal;

    // 2. אימות זמינות מלא מול כל האילוצים (שעות פתיחה, הפסקות, חסימות נקודתיות וחפיפות)
    const validSlots = await this.getAvailableSlots(businessId, idsToCalc, dateStr, staffId);
    if (!validSlots.includes(startTime)) {
      throw new Error('The requested time slot is no longer available.');
    }

    if (lockedInsert && staffId && !clientPackageId) {
      const booked = await QueueService.insertLockedStaffSlot({
        userId,
        businessId,
        serviceId: Number(idsToCalc[0]),
        service: services[0],
        staffId: Number(staffId),
        date: targetDate,
        year,
        month,
        day,
        startTime,
        endTime: endTimeStr,
      });
      QueueService.bustOpenings(businessId, dateStr);
      return booked;
    }

    // 3. טרנזקציה אטומית למניעת מרוץ כפילויות (Race Condition) באותה שנייה, עם ניסיון חוזר אם מספר התור נתפס
    const created = await QueueService.withDailyTicketAttempts(() => prisma.$transaction(async (tx) => {
      const claimedTicket = await QueueService.claimNextDailyTicket(tx, businessId, year, month, day);
      const dayOfWeek = QueueService.weekdayIndex(year, month, day);
      const [allStaff, businessHours, rawDayBlocks] = await Promise.all([
        tx.staff.findMany({
          where: { businessId },
          include: {
            services: { select: { id: true } },
            workingHours: true,
            breaks: true,
          },
        }),
        tx.workingHours.findFirst({ where: { businessId, day: dayOfWeek } }),
        tx.blockedTime.findMany({
          where: { businessId, date: QueueService.jerusalemQueryWindow(year, month, day) },
        }),
      ]);
      const dayBlockedTimes = QueueService.onJerusalemDay(rawDayBlocks, year, month, day);
      if (!businessHours || !businessHours.isOpen || dayBlockedTimes.some((block) => QueueService.isFullDayClosure(block))) {
        throw new Error('BUSINESS_CLOSED_TODAY');
      }

      const overlapsRange = (rangeStart: string, rangeEnd: string) => {
        const aStart = QueueService.clockToMinutes(rangeStart);
        const aEnd = QueueService.clockToMinutes(rangeEnd, true);
        if (Number.isNaN(aStart) || Number.isNaN(aEnd)) return false;
        return newStartTotal < aEnd && newEndTotal > aStart;
      };

      const memberCanTakeSlot = async (member: (typeof allStaff)[number]): Promise<boolean> => {
        if (!this.canMemberPerformServices(member, idsToCalc)) return false;
        const schedule = member.workingHours.length === 0
          ? businessHours
          : member.workingHours.find((h) => h.day === dayOfWeek) || null;
        if (!schedule || !schedule.isOpen) return false;
        const shiftOpen = QueueService.clockToMinutes(schedule.openTime);
        const shiftClose = QueueService.clockToMinutes(schedule.closeTime, true);
        if (Number.isNaN(shiftOpen) || Number.isNaN(shiftClose) || newStartTotal < shiftOpen || newEndTotal > shiftClose) {
          return false;
        }
        if (member.breaks.some((brk) => brk.day === dayOfWeek && overlapsRange(brk.startTime, brk.endTime))) {
          return false;
        }
        const memberBlocks = dayBlockedTimes.filter((b) => b.staffId == null || b.staffId === member.id);
        if (memberBlocks.some((b) => overlapsRange(b.startTime, b.endTime))) {
          return false;
        }
        const memberApps = await QueueService.appointmentsForCalendarDay(tx, businessId, year, month, day, member.id);
        return !memberApps.some((app) => overlapsRange(app.startTime, app.endTime));
      };

      let assignedStaffId: number | null = staffId ? Number(staffId) : null;
      let assignedStaffName: string | null = null;

      if (allStaff.length > 0) {
        if (assignedStaffId) {
          const member = allStaff.find(s => s.id === assignedStaffId);
          if (!member) throw new Error('איש הצוות שנבחר אינו קיים.');

          const memberApps = await QueueService.appointmentsForCalendarDay(tx, businessId, year, month, day, assignedStaffId);

          const hasConflict = memberApps.some(app => overlapsRange(app.startTime, app.endTime));

          if (hasConflict) {
            throw new Error('The requested time slot is no longer available.');
          }

          assignedStaffName = member.name;
        } else {
          // מצב "הראשון שמתפנה": איתור עובד פנוי ומוסמך באופן אטומי בתוך הטרנזקציה הנעולה (ללא תלות ב-Cache)
          let availableMember = null;
          for (const member of allStaff) {
            if (await memberCanTakeSlot(member)) {
              availableMember = member;
              break;
            }
          }

          if (!availableMember) {
            throw new Error('The requested time slot is no longer available.');
          }

          assignedStaffId = availableMember.id;
          assignedStaffName = availableMember.name;
        }
      } else {
        const businessApps = await QueueService.appointmentsForCalendarDay(tx, businessId, year, month, day);

        const hasConflict = businessApps.some(app => overlapsRange(app.startTime, app.endTime));

        if (hasConflict) {
          throw new Error('The requested time slot is no longer available.');
        }
      }

           // 4. אימות וניכוי ניקוב מכרטיסיית לקוח בתוך הטרנזקציה האטומית
           let validatedPackageId: number | null = null;
           if (clientPackageId) {
             const pkg = await tx.clientPackage.findFirst({
               where: {
                 id: Number(clientPackageId),
                 clientId: userId,
                 businessId,
                 remainingSessions: { gt: 0 },
                 OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
               },
             });
     
             if (!pkg) {
               throw new Error('הכרטיסייה שנבחרה אינה תקפה, פגה תוקף או שנגמרו בה הניקובים.');
             }
     
             if (pkg.serviceId && !idsToCalc.map(Number).includes(pkg.serviceId)) {
               throw new Error('הכרטיסייה שנבחרה אינה תקפה עבור השירות שהוזמן.');
             }
     
             await tx.clientPackage.update({
               where: { id: pkg.id },
               data: { remainingSessions: { decrement: 1 } },
             });
     
             validatedPackageId = pkg.id;
           }
     
           return await tx.appointment.create({
             data: {
               clientId: userId,
               businessId,
               serviceId: Number(idsToCalc.at(0)),
               staffId: assignedStaffId,
               staffName: assignedStaffName,
               clientPackageId: validatedPackageId,
               date: targetDate,
               startTime,
               endTime: endTimeStr,
               status: 'CONFIRMED',
               confirmToken: crypto.randomUUID(),
               queueTicketNumber: claimedTicket.queueTicketNumber,
               ticketDayKey: claimedTicket.ticketDayKey,
             },
             include: {
               business: true,
               service: true,
               clientPackage: true,
             },
           });
     
    }, { timeout: 15000 }));
    QueueService.bustOpenings(businessId);
    return created;
  }

  /**
   * Lock the business+day in its own statement inside a transaction BEFORE reading limits/overlaps
   * so PostgreSQL READ COMMITTED takes a fresh MVCC snapshot after acquiring pg_advisory_xact_lock.
   */
  private static async insertLockedStaffSlot(input: {
    userId: number;
    businessId: number;
    serviceId: number;
    service: { id: number; name: string };
    staffId: number;
    date: Date;
    year: number;
    month: number;
    day: number;
    startTime: string;
    endTime: string;
  }): Promise<any> {
    const ticketDayKey = QueueService.calendarKey(input.year, input.month, input.day);
    const lockDay = input.year * 10000 + input.month * 100 + input.day;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const row = await QueueService.withDailyTicketAttempts(() =>
      prisma.$transaction(async (tx) => {
        // Statement 1: acquire transaction-scoped advisory lock BEFORE taking the read snapshot
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock($1::int, $2::int)',
          Math.trunc(input.businessId),
          lockDay
        );

        // Statement 2: runs on a fresh MVCC snapshot that sees all previously committed bookings
        const rows = await tx.$queryRawUnsafe<Array<{
          id: number | null;
          status: string | null;
          startTime: string | null;
          endTime: string | null;
          staffName: string | null;
          queueTicketNumber: number | null;
          futureCount: number;
          sameDay: number;
          overlap: number;
          businessName: string | null;
          ownerId: number | null;
          noShowCount: number | null;
        }>>(
          `WITH limits AS (
             SELECT
               (SELECT COUNT(*)::int FROM "Appointment" a
                 WHERE a."clientId" = $1
                   AND a.status IN ('CONFIRMED'::"AppointmentStatus", 'PENDING'::"AppointmentStatus")
                   AND a.date >= $2
                   AND a."isDeleted" = false) AS "futureCount",
               (SELECT COUNT(*)::int FROM "Appointment" a
                 WHERE a."clientId" = $1
                   AND a."businessId" = $3
                   AND a.status IN ('CONFIRMED'::"AppointmentStatus", 'PENDING'::"AppointmentStatus")
                   AND a."isDeleted" = false
                   AND (a."ticketDayKey" = $4 OR a.date = $5)) AS "sameDay",
               (SELECT COUNT(*)::int FROM "Appointment" a
                 WHERE a."businessId" = $3
                   AND a."staffId" = $6
                   AND a.status NOT IN ('CANCELED'::"AppointmentStatus", 'NO_SHOW'::"AppointmentStatus")
                   AND a."isDeleted" = false
                   AND (a."ticketDayKey" = $4 OR a.date = $5)
                   AND a."startTime" < $7
                   AND a."endTime" > $8) AS overlap,
               (SELECT COALESCE(MAX(a."queueTicketNumber"), 100) + 1
                 FROM "Appointment" a
                 WHERE a."businessId" = $3
                   AND (a."ticketDayKey" = $4 OR a.date = $5)) AS "nextTicket",
               (SELECT s.name FROM "Staff" s WHERE s.id = $6 AND s."businessId" = $3) AS "staffName",
               (SELECT b.name FROM "Business" b WHERE b.id = $3) AS "businessName",
               (SELECT b."ownerId" FROM "Business" b WHERE b.id = $3) AS "ownerId",
               (SELECT u."noShowCount" FROM "User" u WHERE u.id = $1) AS "noShowCount"
           ),
           inserted AS (
             INSERT INTO "Appointment" (
               "clientId", "businessId", "serviceId", "staffId", "staffName", "date",
               "startTime", "endTime", "status", "confirmToken", "queueTicketNumber", "ticketDayKey",
               "isWalkIn", "isUnpaid", "isDeleted", "reminder24hSent", "reminder2hSent", "clientConfirmed", "updatedAt"
             )
             SELECT $1, $3, $9, $6, limits."staffName", $5, $8, $7, 'CONFIRMED'::"AppointmentStatus", $10, limits."nextTicket", $4,
                    false, false, false, false, false, false, NOW()
             FROM limits
             WHERE limits."futureCount" < 3
               AND limits."sameDay" = 0
               AND limits.overlap = 0
               AND limits."staffName" IS NOT NULL
             RETURNING id, status::text AS status, "startTime", "endTime", "staffName", "queueTicketNumber"
           )
           SELECT inserted.id, inserted.status, inserted."startTime", inserted."endTime", inserted."staffName",
                  inserted."queueTicketNumber", limits."futureCount", limits."sameDay", limits.overlap,
                  limits."businessName", limits."ownerId", limits."noShowCount"
           FROM limits
           LEFT JOIN inserted ON true`,
          input.userId,
          startOfToday,
          input.businessId,
          ticketDayKey,
          input.date,
          input.staffId,
          input.endTime,
          input.startTime,
          input.serviceId,
          crypto.randomUUID(),
        );
        return rows[0];
      }, { timeout: 15000 })
    );
    if (!row?.id) {
      if (Number(row?.futureCount || 0) >= 3) throw new Error('FUTURE_LIMIT');
      if (Number(row?.sameDay || 0) > 0) throw new Error('SAME_DAY');
      throw new Error('The requested time slot is no longer available.');
    }
    return {
      id: Number(row.id),
      status: row.status || 'CONFIRMED',
      startTime: row.startTime,
      endTime: row.endTime,
      staffId: input.staffId,
      staffName: row.staffName,
      date: input.date,
      business: { id: input.businessId, name: row.businessName || '', ownerId: row.ownerId },
      service: input.service,
      queueTicketNumber: row.queueTicketNumber,
      ticketDayKey,
      clientNoShowCount: Number(row.noShowCount || 0),
    };
  }

  /**
   * קריאה אוטומטית ברגע ששעת התור מגיעה לפי אסיה/ירושלים.
   * רק תור מאושר שעדיין בתוך חלון הזמן שלו, כדי לא לקרוא רטרואקטיבית לכל הבוקר.
   */
  public static async autoCallDueAppointments(businessId: number): Promise<void> {
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: { hasWaitingRoomAddon: true },
    });
    if (!business?.hasWaitingRoomAddon) return;

    const clock = QueueService.jerusalemClock();
    const parts = QueueService.parseIsoDate(clock.key);
    if (!parts) return;
    const nowMinutes = clock.hour * 60 + clock.minute;
    const window = QueueService.jerusalemQueryWindow(parts.year, parts.month, parts.day);
    const rows = await prisma.appointment.findMany({
      where: {
        businessId,
        date: window,
        status: 'CONFIRMED',
        calledAt: null,
      },
    });
    const due = QueueService.onJerusalemDay(rows, parts.year, parts.month, parts.day).filter((row) => {
      const startMin = QueueService.clockToMinutes(row.startTime);
      const endMin = QueueService.clockToMinutes(row.endTime, true);
      if (Number.isNaN(startMin) || startMin > nowMinutes) return false;
      const until = Number.isNaN(endMin) ? startMin + 1 : Math.max(endMin, startMin + 1);
      return nowMinutes < until;
    });

    for (const row of due) {
      await QueueService.withDailyTicketAttempts(() => prisma.$transaction(async (tx) => {
        const current = await tx.appointment.findUnique({ where: { id: row.id } });
        if (!current || current.calledAt || current.status !== 'CONFIRMED') return;
        let queueTicketNumber = current.queueTicketNumber;
        let ticketDayKey: string | undefined;
        if (!queueTicketNumber) {
          const claimed = await QueueService.claimNextDailyTicket(tx, businessId, parts.year, parts.month, parts.day);
          queueTicketNumber = claimed.queueTicketNumber;
          ticketDayKey = claimed.ticketDayKey;
        }
        await tx.appointment.update({
          where: { id: current.id },
          data: {
            calledAt: new Date(),
            ...(queueTicketNumber ? { queueTicketNumber } : {}),
            ...(ticketDayKey ? { ticketDayKey } : {}),
          },
        });
      }, { timeout: 15000 }));
    }
  }

  /** משבצת פנויה מוקדמת להיום לאורח שכבר אומת בעמדה. התור תופס מקום ביומן. */
  public static async bookEarliestWalkIn(params: {
    businessId: number;
    serviceId: number;
    clientId: number | null;
    firstName: string;
  }): Promise<{
    id: number;
    queueTicketNumber: number | null;
    startTime: string;
    endTime: string;
    date: Date;
    serviceName: string;
    firstName: string;
  }> {
    const service = await prisma.service.findFirst({
      where: { id: params.serviceId, businessId: params.businessId },
    });
    if (!service) throw new Error('SERVICE_NOT_FOUND');

    const today = QueueService.jerusalemTodayKey();
    const parts = QueueService.parseIsoDate(today);
    if (!parts) throw new Error('BAD_DATE');
    const { year, month, day } = parts;

    const slots = await QueueService.getAvailableSlots(params.businessId, [service.id], today);
    const startTime = slots.find((slot) => !QueueService.isPastSlot(today, slot));
    if (!startTime) throw new Error('NO_SLOT');

    const [hours, minutes] = startTime.split(':').map(Number);
    const endTotal = hours * 60 + minutes + Math.max(1, service.durationMinutes || 15);
    const endTime = endTotal >= 1440
      ? '23:59'
      : `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;
    const date = new Date(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    const startMin = QueueService.clockToMinutes(startTime);
    const endMin = QueueService.clockToMinutes(endTime, true);

    const booked = await QueueService.withDailyTicketAttempts(() => prisma.$transaction(async (tx) => {
      // נעילה אטומית של העסק והיום לפני בדיקת זמינות — מונע כפילות גם בשני קיוסקים מקבילים
      const claimedTicket = await QueueService.claimNextDailyTicket(tx, params.businessId, year, month, day);
      const dayOfWeek = QueueService.weekdayIndex(year, month, day);
      const [allStaff, businessHours, rawDayBlocks] = await Promise.all([
        tx.staff.findMany({
          where: { businessId: params.businessId },
          include: { services: { select: { id: true } }, workingHours: true, breaks: true },
        }),
        tx.workingHours.findFirst({ where: { businessId: params.businessId, day: dayOfWeek } }),
        tx.blockedTime.findMany({
          where: { businessId: params.businessId, date: QueueService.jerusalemQueryWindow(year, month, day) },
        }),
      ]);
      const dayBlockedTimes = QueueService.onJerusalemDay(rawDayBlocks, year, month, day);
      if (!businessHours || !businessHours.isOpen || dayBlockedTimes.some((block) => QueueService.isFullDayClosure(block))) {
        throw new Error('BUSINESS_CLOSED_TODAY');
      }

      const overlaps = (s: string, e: string) => {
        const aStart = QueueService.clockToMinutes(s);
        const aEnd = QueueService.clockToMinutes(e, true);
        if (Number.isNaN(aStart) || Number.isNaN(aEnd)) return false;
        return startMin < aEnd && endMin > aStart;
      };

      let assignedStaffId: number | null = null;
      let assignedStaffName: string | null = null;

      if (allStaff.length > 0) {
        for (const member of allStaff) {
          if (!this.canMemberPerformServices(member, [service.id])) continue;
          const schedule = member.workingHours.length === 0
            ? businessHours
            : member.workingHours.find((h) => h.day === dayOfWeek) || null;
          if (!schedule || !schedule.isOpen) continue;
          const openM = QueueService.clockToMinutes(schedule.openTime);
          const closeM = QueueService.clockToMinutes(schedule.closeTime, true);
          if (Number.isNaN(openM) || Number.isNaN(closeM) || startMin < openM || endMin > closeM) continue;
          if (member.breaks.some((brk) => brk.day === dayOfWeek && overlaps(brk.startTime, brk.endTime))) continue;
          const memberBlocks = dayBlockedTimes.filter((b) => b.staffId == null || b.staffId === member.id);
          if (memberBlocks.some((b) => overlaps(b.startTime, b.endTime))) continue;

          const memberApps = await QueueService.appointmentsForCalendarDay(tx, params.businessId, year, month, day, member.id);
          if (memberApps.some((app) => overlaps(app.startTime, app.endTime))) continue;
          assignedStaffId = member.id;
          assignedStaffName = member.name;
          break;
        }
        if (!assignedStaffId) throw new Error('NO_SLOT');
      } else {
        const businessApps = await QueueService.appointmentsForCalendarDay(tx, params.businessId, year, month, day);
        if (businessApps.some((app) => overlaps(app.startTime, app.endTime))) throw new Error('NO_SLOT');
      }

      const created = await tx.appointment.create({
        data: {
          clientId: params.clientId,
          businessId: params.businessId,
          serviceId: service.id,
          staffId: assignedStaffId,
          staffName: assignedStaffName,
          date,
          startTime,
          endTime,
          status: 'CONFIRMED',
          isWalkIn: true,
          walkInName: params.firstName,
          arrivedAt: new Date(),
          queueTicketNumber: claimedTicket.queueTicketNumber,
          ticketDayKey: claimedTicket.ticketDayKey,
          confirmToken: crypto.randomUUID(),
        },
      });

      return {
        id: created.id,
        queueTicketNumber: created.queueTicketNumber,
        startTime: created.startTime,
        endTime: created.endTime,
        date: created.date,
        serviceName: service.name,
        firstName: params.firstName,
      };
    }, { timeout: 15000 }));
    QueueService.bustOpenings(params.businessId, today);
    return booked;
  }

}

