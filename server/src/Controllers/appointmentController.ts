import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';
import { QueueService } from '../Services/queueService';
import { AvailabilityCache } from '../Services/availabilityCache';
import { NotificationService } from '../Services/notificationService';
import { WaitlistService } from '../Services/waitlistService';
import jwt from 'jsonwebtoken';
import { sessionExpiresIn } from '../Utils/sessionExpiry';
import { GoogleCalendarController } from './googleCalendarController';

import { isCurrentlyShabbat } from '../Utils/shabbatHelper';
import { BoundedCache } from '../Utils/boundedCache';

const BUSINESS_ROW_TTL_MS = 20_000;
const businessRowCache = new BoundedCache<number, any>({
  maxEntries: 1000,
  defaultTtlMs: BUSINESS_ROW_TTL_MS,
});
const cachedBusiness = async (id: number) => {
  const hit = businessRowCache.get(id);
  if (hit !== undefined) return hit;
  const row = await businessRowCache.getOrLoad(
    id,
    () => prisma.business.findUnique({ where: { id } }),
    BUSINESS_ROW_TTL_MS
  );
  if (!row) businessRowCache.delete(id);
  return row;
};

export class AppointmentController {

  public static async getAppointmentByConfirmToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = String(req.params.token || '').trim();
      if (!token) {
        res.status(400).json({ error: 'קישור אימות לא תקין.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { confirmToken: token },
        include: {
          business: { select: { id: true, name: true, address: true, imageUrl: true } },
          service: { select: { id: true, name: true, price: true, durationMinutes: true } },
          client: { select: { name: true } }
        }
      });

      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא או שפג תוקפו של הקישור.' });
        return;
      }

      const [enriched] = await AppointmentController.enrichMultiServiceAppointments([appointment]);

      res.status(200).json({
        appointment: {
          id: enriched.id,
          date: enriched.date,
          startTime: enriched.startTime,
          endTime: enriched.endTime,
          status: enriched.status,
          clientConfirmed: enriched.clientConfirmed,
          staffName: enriched.staffName,
          clientName: enriched.client?.name || 'לקוח/ה',
          business: enriched.business,
          service: enriched.service
        }
      });
    } catch (error) {
      next(error);
    }
  }
  public static async processQuickConfirm(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = String(req.params.token || '').trim();
      const action = String(req.body.action || '').toUpperCase();

      if (!token || !['CONFIRM', 'CANCEL'].includes(action)) {
        res.status(400).json({ error: 'בקשה לא תקינה.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { confirmToken: token },
        include: {
          business: true,
          client: true,
          service: true
        }
      });

      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא במערכת.' });
        return;
      }

      if (appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW') {
        res.status(400).json({ error: 'תור זה כבר בוטל בעבר.' });
        return;
      }

      if (appointment.status === 'PAID') {
        res.status(400).json({ error: 'תור זה כבר הושלם.' });
        return;
      }

      const dateStr = QueueService.formatJerusalemDotted(new Date(appointment.date));

      if (action === 'CONFIRM') {
        const updated = await prisma.appointment.update({
          where: { id: appointment.id },
          data: {
            clientConfirmed: true,
            status: 'CONFIRMED'
          }
        });

        await NotificationService.notifyUser({
          userId: appointment.business.ownerId,
          businessId: appointment.businessId,
          title: '✅ לקוח אישר הגעה לתור',
          message: `${appointment.client?.name || 'לקוח/ה'} אישר/ה הגעה לתור (${appointment.service?.name || 'טיפול'}) בתאריך ${dateStr} בשעה ${appointment.startTime}.`,
          type: 'INFO',
          skipExternal: true
        });

        res.status(200).json({
          message: 'הגעתך אושרה בהצלחה! מחכים לראותך.',
          status: updated.status,
          clientConfirmed: updated.clientConfirmed
        });
        return;
      }
      if (appointment.business.cancellationHours > 0) {
        const appDateTime = new Date(appointment.date);
        const [startH, startM] = appointment.startTime.split(':').map(Number);
        appDateTime.setHours(startH, startM, 0, 0);
        const hoursLeft = (appDateTime.getTime() - Date.now()) / (1000 * 60 * 60);

        if (hoursLeft < appointment.business.cancellationHours) {
          res.status(400).json({
            error: `על פי מדיניות בית העסק, ניתן לבטל תור עצמאית עד ${appointment.business.cancellationHours} שעות מראש בלבד. לביטול דחוף אנא צור קשר טלפוני עם העסק.`
          });
          return;
        }
      }

      const canceled = await prisma.$transaction(async (tx) => {
        await QueueService.lockBusinessDay(tx, appointment.businessId, new Date(appointment.date));
        const fresh = await tx.appointment.findUnique({ where: { id: appointment.id } });
        if (!fresh || fresh.status === 'CANCELED' || fresh.status === 'NO_SHOW' || fresh.status === 'PAID') {
          throw new Error('ALREADY_CLOSED');
        }
        const updated = await tx.appointment.update({
          where: { id: appointment.id },
          data: {
            status: 'CANCELED',
            clientConfirmed: false
          }
        });
        if (fresh.clientPackageId) {
          await tx.clientPackage.update({
            where: { id: fresh.clientPackageId },
            data: { remainingSessions: { increment: 1 } },
          });
        }
        return updated;
      }).catch((err: any) => {
        if (err?.message === 'ALREADY_CLOSED') return null;
        throw err;
      });
      if (!canceled) {
        res.status(400).json({ error: 'תור זה כבר בוטל או הושלם בעבר.' });
        return;
      }
      QueueService.bustOpenings(appointment.businessId);

      const ownerUser = await prisma.user.findUnique({ where: { id: appointment.business.ownerId } });
      if (ownerUser) {
        await NotificationService.notifyUser({
          userId: ownerUser.id,
          businessId: appointment.businessId,
          phone: ownerUser.phone,
          title: '⚠️ תור בוטל דרך קישור התזכורת',
          message: `הלקוח/ה ${appointment.client?.name || ''} ביטל/ה את התור ל-${appointment.service?.name || 'טיפול'} בתאריך ${dateStr} בשעה ${appointment.startTime}. השעה התפנתה מחדש ביומן.`,
          type: 'CANCEL'
        });
      }

      try {
        await WaitlistService.processAll();
      } catch (promoteError) {
        console.error('Waitlist promote error:', promoteError);
      }

      res.status(200).json({
        message: 'התור בוטל בהצלחה והשעה שוחררה ביומן.',
        status: canceled.status,
        clientConfirmed: false
      });
    } catch (error) {
      next(error);
    }
  }
  public static async getAvailableSlots(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.query.businessId);
      const rawServiceIds = String(req.query.serviceId || '');
      const serviceIds = rawServiceIds.split(',').map(Number).filter(n => !isNaN(n) && n > 0);
      const dateStr = String(req.query.date);
      const staffId = req.query.staffId ? Number(req.query.staffId) : null;

      if (!businessId || serviceIds.length === 0 || !dateStr) {
        res.status(400).json({ error: 'שדות חובה חסרים לקבלת שעות פנויות.' });
        return;
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      if (req.query.fresh === '1') QueueService.bustOpenings(businessId);
      const scheduleRevision = AvailabilityCache.current(businessId);

      const business = await cachedBusiness(businessId);
      if (business && (await isCurrentlyShabbat(business.latitude, business.longitude))) {
        res.status(200).json({
          slots: [],
          isShabbatNow: true,
          scheduleRevision,
          message: 'שבת שלום! לא ניתן לקבוע תורים במהלך השבת. המערכת תיפתח מיד עם צאת השבת.',
        });
        return;
      }

      const todayKey = QueueService.jerusalemTodayKey();
      const maxAdvanceDays = QueueService.normalizeMaxAdvanceDays(business?.maxAdvanceDays);
      const bookingOpenUntil = QueueService.resolveBookingDeadline(business?.bookingOpenUntil, business?.maxAdvanceDays);
      if (QueueService.parseIsoDate(dateStr)?.year && dateStr.slice(0, 10) < todayKey) {
        res.status(200).json({
          slots: [],
          pastDate: true,
          fullyBooked: false,
          staffWorks: false,
          staffOffDay: false,
          minAdvanceMinutes: Number(business?.minAdvanceMinutes || 0),
          maxAdvanceDays,
          bookingOpenUntil,
          scheduleRevision,
        });
        return;
      }

      if (business && QueueService.isBeyondBookingWindow(dateStr.slice(0, 10), business.bookingOpenUntil, business.maxAdvanceDays)) {
        res.status(200).json({
          slots: [],
          beyondHorizon: true,
          fullyBooked: false,
          staffWorks: false,
          staffOffDay: false,
          minAdvanceMinutes: Number(business.minAdvanceMinutes || 0),
          maxAdvanceDays,
          bookingOpenUntil,
          scheduleRevision,
        });
        return;
      }

      const opening = await QueueService.getDayOpenings(businessId, serviceIds, dateStr, staffId);
      const minAdvanceMinutes = Number(business?.minAdvanceMinutes || 0);
      const bookableSlots = opening.staffWorks
        ? opening.slots.filter((slot) =>
          !QueueService.isPastSlot(dateStr, slot) &&
          !QueueService.isBeforeMinAdvance(dateStr, slot, minAdvanceMinutes)
        )
        : [];
      const fullyBooked = opening.staffWorks && opening.capacitySlots.length > 0 && opening.slots.length === 0;
      const tooSoonOnly = opening.staffWorks
        && !fullyBooked
        && bookableSlots.length === 0
        && opening.slots.some((slot) => !QueueService.isPastSlot(dateStr, slot) && QueueService.isBeforeMinAdvance(dateStr, slot, minAdvanceMinutes));

      if (!opening.staffWorks) {
        res.status(200).json({
          slots: [],
          staffOffDay: true,
          staffWorks: false,
          fullyBooked: false,
          tooSoonOnly: false,
          minAdvanceMinutes,
          scheduleRevision,
        });
        return;
      }

      res.status(200).json({
        slots: bookableSlots,
        fullyBooked,
        tooSoonOnly,
        staffWorks: true,
        staffOffDay: false,
        minAdvanceMinutes,
        maxAdvanceDays: QueueService.normalizeMaxAdvanceDays(business?.maxAdvanceDays),
        bookingOpenUntil,
        scheduleRevision,
      });
    } catch (error: any) {
      if (error.message === 'BUSINESS_CLOSED_TODAY') {
        const closedBusinessId = Number(req.query.businessId);
        const note = await AppointmentController.closureNoteFor(closedBusinessId, String(req.query.date || ''));
        res.status(200).json({
          slots: [],
          closedToday: true,
          note,
          scheduleRevision: AvailabilityCache.current(closedBusinessId),
        });
      } else {
        next(error);
      }
    }
  }

  private static async closureNoteFor(businessId: number, dateStr: string): Promise<string | null> {
    if (!businessId || !QueueService.parseIsoDate(dateStr)) return null;
    const blocks = await QueueService.blocksForCalendarDay(businessId, dateStr);
    const note = blocks
      .filter((block) => QueueService.isFullDayClosure(block))
      .map((block) => (block.reason || '').trim())
      .find((reason) => reason.length > 0);
    return note || null;
  }

  private static async isStaffOffDay(staffId: number, dateStr: string): Promise<boolean> {
    const hours = await prisma.staffWorkingHours.findMany({
      where: { staffId },
    });
    if (hours.length === 0) return false;

    const parts = QueueService.parseIsoDate(dateStr);
    if (!parts) return false;

    const dayOfWeek = QueueService.weekdayIndex(parts.year, parts.month, parts.day);
    const today = hours.find((item) => item.day === dayOfWeek);
    return !today || !today.isOpen;
  }

  private static respondIfBookingPolicyError(res: Response, error: any): boolean {
    const message = String(error?.message || '');
    if (message.startsWith('TOO_FAR')) {
      const token = message.slice('TOO_FAR:'.length);
      const iso = token.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
      if (iso && QueueService.parseIsoDate(iso)) {
        res.status(400).json({
          error: `ניתן לקבוע תור עד ${QueueService.dottedFromIso(iso)} בלבד.`,
        });
        return true;
      }
      const days = QueueService.normalizeMaxAdvanceDays(token);
      const label =
        days === 14 ? 'שבועיים' :
        days === 60 ? 'חודשיים' :
        days === 90 ? '3 חודשים' :
        'חודש';
      res.status(400).json({
        error: `ניתן לקבוע תור עד ${label} קדימה בלבד (${days} יום).`,
      });
      return true;
    }
    if (!message.startsWith('TOO_SOON')) return false;

    const minutes = Number(message.split(':')[1]) || 0;
    const label =
      minutes === 30 ? '30 דקות' :
      minutes === 60 ? 'שעה' :
      minutes === 120 ? 'שעתיים' :
      minutes === 180 ? '3 שעות' :
      `${minutes} דקות`;

    res.status(400).json({
      error: `על פי מדיניות העסק, ניתן לקבוע תור רק החל מ-${label} לפני מועד התור.`,
    });
    return true;
  }

  private static async rejectIfOutsideLiveHours(
    res: Response,
    args: {
      businessId: number;
      serviceIds: number[];
      staffId?: number | null;
      dateStr: string;
      startTime: string;
    }
  ): Promise<boolean> {
    try {
      await QueueService.assertSlotInsideLiveHours(args);
      return false;
    } catch (error: any) {
      if (error?.message === 'OUTSIDE_BUSINESS_HOURS') {
        res.status(409).json({
          error: 'שעות הפעילות של העסק עודכנו והשעה שנבחרה אינה בתוך שעות העבודה. אנא בחר משבצת אחרת.',
        });
        return true;
      }
      if (error?.message === 'STAFF_OFF_DAY') {
        res.status(409).json({ error: 'העובד אינו עובד ביום זה' });
        return true;
      }
      if (error?.message === 'BREAK_CONFLICT') {
        res.status(409).json({
          error: 'השעה שנבחרה נחסמה בעקבות עדכון משמרת או הפסקה. אנא בחר משבצת אחרת.',
        });
        return true;
      }
      if (error?.message === 'BUSINESS_CLOSED_TODAY') {
        res.status(409).json({
          error: 'העסק סגור בתאריך זה (חופשה או סגירה ביומן). אנא בחר תאריך אחר.',
        });
        return true;
      }
      throw error;
    }
  }


  public static async bookAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { businessId, serviceId, serviceIds, staffId, date, startTime } = req.body;

      const parsedServiceIds = Array.isArray(serviceIds) && serviceIds.length > 0
        ? serviceIds.map(Number)
        : [Number(serviceId)];
   
      const clientId = Number((req as any).user?.id || (req as any).user?.userId);

      if (!businessId || !serviceId || !date || !startTime) {
        res.status(400).json({ error: 'כל השדות הינם חובה: מזהה עסק, שירות, תאריך ושעה.' });
        return;
      }

      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);

      const targetDate = new Date(String(date));
      const maxFutureDate = new Date(startOfToday);
      maxFutureDate.setDate(maxFutureDate.getDate() + 60);

      if (targetDate > maxFutureDate) {
        res.status(400).json({ error: 'ניתן לקבוע תורים עד 60 ימים מראש בלבד.' });
        return;
      }

      const lockedInsert = Boolean(staffId) && !req.body.clientPackageId;
      if (!lockedInsert) {
      const clientFutureApps = await prisma.appointment.findMany({
        where: {
          clientId: clientId,
          status: { in: ['CONFIRMED', 'PENDING'] },
          date: { gte: startOfToday }
        }
      });

      const activeUpcomingApps = clientFutureApps.filter((app) => {
        const appEnd = new Date(app.date);
        const [endH, endM] = (app.endTime || '23:59').split(':').map(Number);
        appEnd.setHours(endH, endM, 0, 0);
        return appEnd > now;
      });

      if (activeUpcomingApps.length >= 3) {
        res.status(400).json({
          error: 'ניתן להחזיק עד 3 תורים עתידיים פעילים במקביל. לאחר שאחד התורים יסתיים או יבוטל, תוכל לקבוע תור חדש.'
        });
        return;
      }

      const targetDateStr = targetDate.toISOString().split('T')[0];
      const hasSameDayBusinessApp = activeUpcomingApps.some((app) => {
        const appDateStr = new Date(app.date).toISOString().split('T')[0];
        return appDateStr === targetDateStr && app.businessId === Number(businessId);
      });

      if (hasSameDayBusinessApp) {
        res.status(400).json({
          error: 'כבר קיים לך תור פעיל בעסק זה בתאריך המבוקש.'
        });
        return;
      }
      }
      const targetBiz = await cachedBusiness(Number(businessId));
      if (targetBiz && (await isCurrentlyShabbat(targetBiz.latitude, targetBiz.longitude))) {
        res.status(403).json({
          error: 'שבת שלום! לא ניתן לקבוע תורים במהלך השבת. המערכת תיפתח אוטומטית מיד עם צאת השבת.',
        });
        return;
      }

      const outsideLiveHours = await AppointmentController.rejectIfOutsideLiveHours(res, {
        businessId: Number(businessId),
        serviceIds: parsedServiceIds,
        staffId: staffId ? Number(staffId) : null,
        dateStr: String(date),
        startTime: String(startTime),
      });
      if (outsideLiveHours) return;

      const newAppointment = await QueueService.createAppointment({
        userId: clientId,
        businessId: Number(businessId),
        serviceId: parsedServiceIds[0],
        serviceIds: parsedServiceIds,
        staffId: staffId ? Number(staffId) : null,
        clientPackageId: req.body.clientPackageId ? Number(req.body.clientPackageId) : null,

        dateStr: String(date),
        startTime: String(startTime),
        lockedInsert,
      });
      const countedNoShows = Object.prototype.hasOwnProperty.call(newAppointment, 'clientNoShowCount')
        ? Number(newAppointment.clientNoShowCount || 0)
        : null;
      const bookingClient = countedNoShows == null && targetBiz?.smartBiEnabled && clientId
        ? await prisma.user.findUnique({ where: { id: Number(clientId) } })
        : null;
      const clientNoShowCount = countedNoShows ?? Number(bookingClient?.noShowCount || 0);
      const needsApproval = Boolean(
        targetBiz?.smartBiEnabled &&
        clientNoShowCount >= (targetBiz?.maxNoShowsAllowed || 2)
      );
      let actualStatus = newAppointment.status || 'CONFIRMED';
      if (needsApproval) {
        await prisma.appointment.update({
          where: { id: newAppointment.id },
          data: { status: 'PENDING' },
        });
        actualStatus = 'PENDING';
      } else if (newAppointment.status !== 'CONFIRMED') {
        await prisma.appointment.update({
          where: { id: newAppointment.id },
          data: { status: 'CONFIRMED' },
        });
        actualStatus = 'CONFIRMED';
      }
      const responseAppointment = { ...newAppointment, status: actualStatus };

      const staffNote = newAppointment.staffName ? ` אצל ${newAppointment.staffName}` : '';
      const formattedDate = QueueService.dottedFromIso(String(date));
      const sideEffects = (async () => {
        const [ownerUser, clientUser] = await Promise.all([
          prisma.user.findUnique({ where: { id: newAppointment.business.ownerId } }),
          prisma.user.findUnique({ where: { id: clientId } }),
        ]);
        await GoogleCalendarController.syncAppointmentToGoogle(Number(businessId), {
          ...newAppointment,
          client: clientUser,
        });
        if (ownerUser) {
          await NotificationService.notifyUser({
            userId: ownerUser.id,
            businessId: Number(businessId),
            phone: ownerUser.phone,
            title: '📅 תור חדש נקבע ביומן',
            message: `${clientUser?.name || 'לקוח'} קבע תור ל-${newAppointment.service.name}${staffNote} בתאריך ${formattedDate} בשעה ${newAppointment.startTime}.`,
            type: 'BOOKING'
          });
        }
        if (clientUser) {
          const awaiting = responseAppointment.status === 'PENDING';
          await NotificationService.notifyUser({
            userId: clientUser.id,
            businessId: Number(businessId),
            phone: clientUser.phone,
            email: clientUser.email,
            title: awaiting ? '⏳ בקשת התור התקבלה' : '✅ התור שלך אושר',
            message: awaiting
              ? `הבקשה שלך ב-${newAppointment.business.name}${staffNote} לתאריך ${formattedDate} בשעה ${newAppointment.startTime} התקבלה וממתינה לאישור בית העסק.`
              : `התור שלך ב-${newAppointment.business.name}${staffNote} נקבע לתאריך ${formattedDate} בשעה ${newAppointment.startTime}.`,
            type: 'BOOKING'
          });
        }
        await prisma.favorite.upsert({
          where: {
            userId_businessId: {
              userId: clientId,
              businessId: Number(businessId)
            }
          },
          update: {},
          create: {
            userId: clientId,
            businessId: Number(businessId)
          }
        });
      })().catch((error) => {
        console.error('Booking side effects failed:', error);
      });
      void sideEffects;

      const awaitingApproval = responseAppointment.status === 'PENDING';
      res.status(201).json({
        message: awaitingApproval
          ? 'בקשת התור נשלחה לבעל העסק וממתינה לאישור. התור ייקבע רק לאחר אישור בעל העסק.'
          : 'התור נקבע בהצלחה.',
        awaitingApproval,
        status: responseAppointment.status,
        appointment: responseAppointment
      });
    } catch (error: any) {
      if (AppointmentController.respondIfBookingPolicyError(res, error)) return;
      if (error.message === 'FUTURE_LIMIT') {
        res.status(400).json({ error: 'ניתן להחזיק עד 3 תורים עתידיים פעילים במקביל. לאחר שאחד התורים יסתיים או יבוטל, תוכל לקבוע תור חדש.' });
        return;
      }
      if (error.message === 'SAME_DAY') {
        res.status(400).json({ error: 'כבר קיים לך תור פעיל בעסק זה בתאריך המבוקש.' });
        return;
      }
      if (error.message === 'PAST_DATE') {
        res.status(400).json({ error: 'לא ניתן לקבוע תור לתאריך שכבר עבר.' });
        return;
      }
      if (error.message === 'BUSINESS_CLOSED_TODAY') {
        res.status(409).json({ error: 'העסק סגור בתאריך זה (חופשה או סגירה ביומן). אנא בחר תאריך אחר.' });
        return;
      }
      if (error.message === 'The requested time slot is no longer available.') {
        res.status(409).json({ error: 'המשבצת הזו כבר תפוסה. בחרו שעה אחרת.' });
        return;
      }
      if (error.code === 'P2002') {
        res.status(409).json({ error: 'Concurrency Conflict: Another user just booked this exact slot. Please choose another time.' });
        return;
      }
      next(error);
    }
  }
  public static async bookManualAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { clientName, clientPhone, serviceIds, staffId, date, startTime } = req.body;

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'אינך מחובר למערכת.' });
        return;
      }

      if (!clientName || !clientPhone || !serviceIds || serviceIds.length === 0 || !date || !startTime) {
        res.status(400).json({ error: 'יש למלא את כל פרטי הלקוח, השירות, התאריך והשעה.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך למשתמש זה.' });
        return;
      }

      const cleanPhone = String(clientPhone).trim();
      const cleanName = String(clientName).trim();

      let clientUser = await prisma.user.findFirst({
        where: { phone: cleanPhone }
      });

      if (!clientUser) {
        const placeholderEmail = `phone_${cleanPhone.replace(/[^0-9]/g, '')}_${Date.now()}@manual.smartqueue.local`;
        clientUser = await prisma.user.create({
          data: {
            name: cleanName,
            phone: cleanPhone,
            email: placeholderEmail,
            password: 'MANUAL_PHONE_BOOKING_NO_PASSWORD',
            role: 'CLIENT'
          }
        });
      }

      const parsedServiceIds = Array.isArray(serviceIds) ? serviceIds.map(Number) : [Number(serviceIds)];

      const newAppointment = await QueueService.createAppointment({
        userId: clientUser.id,
        businessId: business.id,
        serviceId: parsedServiceIds[0],
        serviceIds: parsedServiceIds,
        staffId: staffId ? Number(staffId) : null,
        dateStr: String(date),
        startTime: String(startTime)
      });

      await GoogleCalendarController.syncAppointmentToGoogle(business.id, {
        ...newAppointment,
        client: clientUser,
      });

      const manualWhen = new Date(newAppointment.date);
      const manualDateLabel = `${String(manualWhen.getDate()).padStart(2, '0')}.${String(manualWhen.getMonth() + 1).padStart(2, '0')}.${manualWhen.getFullYear()}`;
      const manualStaffNote = newAppointment.staffName ? ` אצל ${newAppointment.staffName}` : '';
      const manualServiceName = newAppointment.service?.name || 'טיפול';
      const ownerUser = await prisma.user.findUnique({ where: { id: business.ownerId } });

      if (ownerUser) {
        await NotificationService.notifyUser({
          userId: ownerUser.id,
          businessId: business.id,
          title: '📅 תור חדש נקבע ביומן',
          message: `${clientUser.name} נקבע לו תור ל-${manualServiceName}${manualStaffNote} בתאריך ${manualDateLabel} בשעה ${newAppointment.startTime}.`,
          type: 'BOOKING',
          skipExternal: true,
        });
      }

      await NotificationService.notifyUser({
        userId: clientUser.id,
        businessId: business.id,
        phone: clientUser.phone,
        email: clientUser.email,
        title: '✅ התור שלך אושר',
        message: `התור שלך ב-${newAppointment.business?.name || business.name}${manualStaffNote} נקבע לתאריך ${manualDateLabel} בשעה ${newAppointment.startTime}.`,
        type: 'BOOKING',
      });

      res.status(201).json({
        message: 'התור הידני שוריין בהצלחה ביומן!',
        appointment: newAppointment
      });
    } catch (error: any) {
      if (AppointmentController.respondIfBookingPolicyError(res, error)) return;
      if (error.message === 'BUSINESS_CLOSED_TODAY') {
        res.status(409).json({ error: 'העסק סגור בתאריך זה (חופשה או סגירה ביומן). אנא בחר תאריך אחר.' });
        return;
      }
      if (error.message && (error.message.includes('not available') || error.message.includes('taken'))) {
        res.status(409).json({ error: 'השעה שנבחרה כבר תפוסה אצל איש צוות זה. אנא בחר שעה אחרת.' });
        return;
      }
      next(error);
    }
  }

  public static async cancelAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = Number(req.params.id);
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const userRole = String((req as any).user?.role || '');

      if (!appointmentId || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: { business: true, client: true, service: true }
      });

      if (!appointment) {
        res.status(404).json({ error: 'Appointment not found.' });
        return;
      }

      if (userRole === 'BUSINESS_OWNER') {
        if (appointment.business.ownerId !== userId) {
          res.status(403).json({ error: 'Access denied. You do not have permission to cancel this appointment.' });
          return;
        }
      } else if (appointment.clientId !== userId) {
        res.status(403).json({ error: 'Access denied. You do not have permission to cancel this appointment.' });
        return;
      }
      if (userRole === 'CLIENT' && appointment.business.cancellationHours > 0) {
        const appDateTime = new Date(appointment.date);
        const [startH, startM] = appointment.startTime.split(':').map(Number);
        appDateTime.setHours(startH, startM, 0, 0);
        const hoursLeft = (appDateTime.getTime() - Date.now()) / (1000 * 60 * 60);

        if (hoursLeft < appointment.business.cancellationHours) {
          res.status(400).json({
            error: `על פי מדיניות בית העסק, ניתן לבטל תור עצמאית עד ${appointment.business.cancellationHours} שעות מראש בלבד. לביטול דחוף אנא צור קשר טלפוני עם העסק.`
          });
          return;
        }
      }

      if (appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW') {
        res.status(400).json({ error: 'תור זה כבר בוטל בעבר.' });
        return;
      }

      const updatedAppointment = await prisma.$transaction(async (tx) => {
        await QueueService.lockBusinessDay(tx, appointment.businessId, new Date(appointment.date));
        const fresh = await tx.appointment.findUnique({ where: { id: appointmentId } });
        if (!fresh || fresh.status === 'CANCELED' || fresh.status === 'NO_SHOW') {
          throw new Error('ALREADY_CANCELED');
        }

        const canceled = await tx.appointment.update({
          where: { id: appointmentId },
          data: { status: 'CANCELED' },
        });

        // החזרת ניקוב אוטומטית לכרטיסיית הלקוח אם התור מומש מתוך כרטיסייה (מוגן מביטול כפול מקבילי)
        if (fresh.clientPackageId) {
          await tx.clientPackage.update({
            where: { id: fresh.clientPackageId },
            data: { remainingSessions: { increment: 1 } },
          });
        }

        return canceled;
      }).catch((err: any) => {
        if (err?.message === 'ALREADY_CANCELED') return null;
        throw err;
      });

      if (!updatedAppointment) {
        res.status(400).json({ error: 'תור זה כבר בוטל בעבר.' });
        return;
      }
      QueueService.bustOpenings(appointment.businessId);


      const ownerUser = await prisma.user.findUnique({ where: { id: appointment.business.ownerId } });
      const dateStr = QueueService.formatJerusalemDotted(new Date(appointment.date));
      if (ownerUser) {
        await NotificationService.notifyUser({
          userId: ownerUser.id,
          businessId: appointment.businessId,
          phone: ownerUser.phone,
          title: '⚠️ תור בוטל ביומן',
          message: `הלקוח/ה ${appointment.client?.name || ''} ביטל/ה את התור ל-${appointment.service?.name || 'טיפול'} בתאריך ${dateStr} בשעה ${appointment.startTime}. השעה התפנתה מחדש.`,
          type: 'CANCEL'
        });
      }

      if (appointment.client) {
        await NotificationService.notifyUser({
          userId: appointment.client.id,
          businessId: appointment.businessId,
          phone: appointment.client.phone,
          email: appointment.client.email,
          title: '❌ התור שלך בוטל',
          message: `התור שלך ב-${appointment.business.name} ל-${appointment.service?.name || 'טיפול'} בתאריך ${dateStr} בשעה ${appointment.startTime} בוטל בהצלחה. המשבצת שוחררה ביומן.`,
          type: 'CANCEL'
        });
      }

      try {
        await WaitlistService.processAll();
      } catch (promoteError) {
        console.error('Waitlist promote error:', promoteError);
      }

      res.status(200).json({ message: 'Appointment canceled successfully.', appointment: updatedAppointment });
    } catch (error) {
      next(error);
    }
  }
  public static async getBusinessSchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { businessId, date } = req.query;

      if (!businessId || !date) {
        res.status(400).json({ error: 'Missing parameters: businessId and date are required.' });
        return;
      }

      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const ownedBusiness = await prisma.business.findFirst({
        where: { id: Number(businessId), ownerId },
        select: { id: true },
      });
      if (!ownedBusiness) {
        res.status(403).json({ error: 'Access denied. You do not have permission to access this resource.' });
        return;
      }

      const startOfDay = new Date(String(date));
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(String(date));
      endOfDay.setHours(23, 59, 59, 999);

      const appointments = await prisma.appointment.findMany({
        where: {
          businessId: Number(businessId),
          date: {
            gte: startOfDay,
            lte: endOfDay
          }
        },
        include: {
          client: {
            select: {
              name: true,
              phone: true,
              email: true
            }
          },
          service: {
            select: {
              name: true,
              price: true,
              durationMinutes: true
            }
          }
        },
        orderBy: {
          startTime: 'asc'
        }
      });

      res.status(200).json({ appointments });
    } catch (error) {
      next(error);
    }
  }

  public static async getBusinessOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const dateStr = req.query.date as string | undefined;
      const startDateStr = req.query.startDate as string | undefined;
      const endDateStr = req.query.endDate as string | undefined;

      if (!dateStr && (!startDateStr || !endDateStr)) {
        res.status(400).json({ error: 'יש לספק תאריך או טווח תאריכים לשליפת היומן.' });
        return;
      }

      const business = await prisma.business.findFirst({
        where: { ownerId },
        select: { id: true, hasWaitingRoomAddon: true },
      });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך למשתמש זה.' });
        return;
      }

      const fromKey = String(startDateStr || dateStr || '').slice(0, 10);
      const toKey = String(endDateStr || dateStr || fromKey).slice(0, 10);
      const fromParts = QueueService.parseIsoDate(fromKey);
      const toParts = QueueService.parseIsoDate(toKey);
      if (!fromParts || !toParts) {
        res.status(400).json({ error: 'יש לספק תאריך או טווח תאריכים לשליפת היומן.' });
        return;
      }

      await Promise.all([
        AppointmentController.autoCompletePastAppointments(business.id),
        business.hasWaitingRoomAddon
          ? QueueService.autoCallDueAppointments(business.id).catch((callError) => {
              console.error('Dashboard auto-call error:', callError);
            })
          : Promise.resolve(),
      ]);

      // חלון UTC רחב תופס גם חצות מקומית (יום קודם ב-UTC) וגם חצות UTC.
      // הסינון הסופי נעשה לפי יום לוח של אסיה/ירושלים, בלי תלות באזור הזמן של השרת.
      const rangeStart = new Date(Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day - 1, 0, 0, 0));
      const rangeEnd = new Date(Date.UTC(toParts.year, toParts.month - 1, toParts.day + 1, 23, 59, 59, 999));

      const loadWaitlist = async () => {
        try {
          try {
            await WaitlistService.processAll();
          } catch (processError) {
            console.error('Waitlist processor error:', processError);
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(fromKey) && /^\d{4}-\d{2}-\d{2}$/.test(toKey)) {
            return await WaitlistService.listForBusinessDateRange(business.id, fromKey, toKey);
          }
          return await prisma.waitlist.findMany({
            where: {
              businessId: business.id,
              date: { gte: rangeStart, lte: rangeEnd },
            },
            include: {
              client: { select: { id: true, name: true, phone: true, email: true } },
              service: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'asc' },
          });
        } catch (waitlistError) {
          console.error('Waitlist load error:', waitlistError);
          return [];
        }
      };

      const [appointments, waitlist] = await Promise.all([
        prisma.appointment.findMany({
          where: {
            businessId: business.id,
            date: {
              gte: rangeStart,
              lte: rangeEnd,
            },
          },
          select: {
            id: true,
            clientId: true,
            businessId: true,
            serviceId: true,
            staffId: true,
            staffName: true,
            date: true,
            startTime: true,
            endTime: true,
            status: true,
            clientConfirmed: true,
            queueTicketNumber: true,
            ticketDayKey: true,
            calledAt: true,
            arrivedAt: true,
            isWalkIn: true,
            walkInName: true,
            isUnpaid: true,
            isDeleted: true,
            clientPackageId: true,
            client: { select: { id: true, name: true, phone: true, email: true, reliabilityScore: true, noShowCount: true } },
            service: { select: { id: true, name: true, price: true, durationMinutes: true } },
            staff: { select: { id: true, name: true } },
          },
          orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        }),
        loadWaitlist(),
      ]);

      const enrichedAppointments = (await AppointmentController.enrichMultiServiceAppointments(appointments)).filter((app) => {
        const key = QueueService.jerusalemDateKey(new Date(app.date));
        return key >= fromKey && key <= toKey;
      });

      res.status(200).json({ appointments: enrichedAppointments, waitlist });
    } catch (error) {
      next(error);
    }
  }


  public static async getClientAppointments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!clientId || isNaN(clientId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      await AppointmentController.autoCompletePastAppointments({ clientId });

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const [activeCandidates, historyCandidates] = await Promise.all([
        prisma.appointment.findMany({
          where: {
            clientId: clientId,
            status: { in: ['CONFIRMED', 'PENDING'] },
            date: { gte: todayStart },
          },
          include: {
            business: {
              select: {
                name: true,
                address: true,
                imageUrl: true,
                hasWaitingRoomAddon: true,
              },
            },
            service: {
              select: {
                name: true,
                price: true,
                durationMinutes: true,
              },
            },
            review: {
              select: {
                id: true,
                rating: true,
                comment: true,
              },
            },
          },
          orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
          take: 100,
        }),
        prisma.appointment.findMany({
          where: {
            clientId: clientId,
            OR: [
              { status: { in: ['PAID', 'CANCELED', 'NO_SHOW'] } },
              { date: { lt: todayStart } },
            ],
          },
          include: {
            business: {
              select: {
                name: true,
                address: true,
                imageUrl: true,
                hasWaitingRoomAddon: true,
              },
            },
            service: {
              select: {
                name: true,
                price: true,
                durationMinutes: true,
              },
            },
            review: {
              select: {
                id: true,
                rating: true,
                comment: true,
              },
            },
          },
          orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
          take: 200,
        }),
      ]);

      const mergedById = new Map<number, (typeof activeCandidates)[number]>();
      for (const app of [...activeCandidates, ...historyCandidates]) {
        if (!mergedById.has(app.id)) mergedById.set(app.id, app);
      }
      const appointments = Array.from(mergedById.values());

      const enrichedAppointments = await AppointmentController.enrichMultiServiceAppointments(appointments);
      let waitlist: any[] = [];
      try {
        await WaitlistService.processAll();
        waitlist = await prisma.waitlist.findMany({
          where: { clientId },
          include: {
            business: { select: { id: true, name: true, address: true } },
            service: { select: { id: true, name: true, durationMinutes: true } },
          },
          orderBy: { date: 'asc' },
        });
      } catch (waitlistError) {
        console.error('Waitlist client load error:', waitlistError);
      }
      const now = new Date();
      const isPastDue = (app: { date: Date; endTime: string | null }) => {
        const appEnd = new Date(app.date);
        const [endH, endM] = (app.endTime || '23:59').split(':').map(Number);
        appEnd.setHours(endH, endM, 0, 0);
        return appEnd.getTime() <= now.getTime();
      };

      const active = enrichedAppointments.filter(
        (app) => (app.status === 'CONFIRMED' || app.status === 'PENDING') && !isPastDue(app)
      );
      const history = enrichedAppointments.filter(
        (app) => app.status === 'PAID' || app.status === 'CANCELED' || app.status === 'NO_SHOW' || isPastDue(app)
      );

      res.status(200).json({ appointments: enrichedAppointments, active, history, waitlist });
    } catch (error) {
      next(error);
    }
  }

  public static async clearClientHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!clientId || Number.isNaN(clientId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      const appointments = await prisma.appointment.findMany({
        where: { clientId },
      });

      const now = new Date();
      const historyIds = appointments
        .filter((app) => {
          if (app.status === 'CANCELED' || app.status === 'NO_SHOW' || app.status === 'PAID') return true;
          const appEnd = new Date(app.date);
          const [endH, endM] = (app.endTime || '23:59').split(':').map(Number);
          appEnd.setHours(endH || 0, endM || 0, 0, 0);
          return !Number.isNaN(appEnd.getTime()) && appEnd.getTime() <= now.getTime();
        })
        .map((app) => app.id);

      if (historyIds.length > 0) {
        await prisma.review.deleteMany({
          where: { appointmentId: { in: historyIds } },
        });
        await prisma.appointment.deleteMany({
          where: { id: { in: historyIds }, clientId },
        });
      }

      await NotificationService.purgeExpiredNotifications(clientId);

      res.status(200).json({
        message: 'היסטוריית התורים נמחקה בהצלחה.',
        deletedAppointments: historyIds.length,
      });
    } catch (error) {
      next(error);
    }
  }

  public static async approveAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = Number(req.params.id || req.body.appointmentId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!appointmentId || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }

      const currentApp = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: { business: true, client: true, service: true },
      });

      if (!currentApp || currentApp.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לאשר תור זה.' });
        return;
      }

      if (currentApp.status === 'CANCELED' || currentApp.status === 'NO_SHOW') {
        res.status(400).json({ error: 'לא ניתן לאשר תור שבוטל.' });
        return;
      }

      const updatedAppointment = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { status: 'CONFIRMED' },
        include: {
          client: { select: { id: true, name: true, phone: true, email: true, reliabilityScore: true, noShowCount: true } },
          service: { select: { id: true, name: true, price: true, durationMinutes: true } },
        },
      });

      if (currentApp.clientId) {
        await prisma.favorite.upsert({
          where: {
            userId_businessId: {
              userId: currentApp.clientId,
              businessId: currentApp.businessId,
            },
          },
          update: {},
          create: {
            userId: currentApp.clientId,
            businessId: currentApp.businessId,
          },
        });
      }

      if (currentApp.client && currentApp.status !== 'CONFIRMED') {
        const dateStr = QueueService.formatJerusalemDotted(new Date(currentApp.date));
        const staffNote = currentApp.staffName ? ` אצל ${currentApp.staffName}` : '';
        await NotificationService.notifyUser({
          userId: currentApp.client.id,
          businessId: currentApp.businessId,
          phone: currentApp.client.phone,
          email: currentApp.client.email,
          title: '✅ התור שלך אושר',
          message: `התור שלך ב-${currentApp.business.name}${staffNote} אושר לתאריך ${dateStr} בשעה ${currentApp.startTime}.`,
          type: 'BOOKING',
        });
      }

      res.status(200).json({
        message: 'התור אושר בהצלחה והעסק נשמר במועדפים!',
        appointment: updatedAppointment,
      });
    } catch (error) {
      next(error);
    }
  }

  public static async rejectAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = Number(req.params.id);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: { business: true, client: true, service: true }
      });

      if (!appointment || appointment.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לבצע פעולה זו.' });
        return;
      }

      const updated = await prisma.$transaction(async (tx) => {
        await QueueService.lockBusinessDay(tx, appointment.businessId, new Date(appointment.date));
        const fresh = await tx.appointment.findUnique({ where: { id: appointmentId } });
        if (!fresh) return null;
        const canceled = await tx.appointment.update({
          where: { id: appointmentId },
          data: { status: 'CANCELED' },
        });
        if (fresh.status !== 'CANCELED' && fresh.status !== 'NO_SHOW' && fresh.clientPackageId) {
          await tx.clientPackage.update({
            where: { id: fresh.clientPackageId },
            data: { remainingSessions: { increment: 1 } },
          });
        }
        return canceled;
      });
      QueueService.bustOpenings(appointment.businessId);

      if (appointment.client) {
        const dateStr = QueueService.formatJerusalemDotted(new Date(appointment.date));
        await NotificationService.notifyUser({
          userId: appointment.client.id,
          businessId: appointment.businessId,
          phone: appointment.client.phone,
          title: '❌ התור שלך בוטל',
          message: `התור שלך ב-${appointment.business.name} לתאריך ${dateStr} בשעה ${appointment.startTime} בוטל על ידי בית העסק.`,
          type: 'CANCEL'
        });
      }

      try {
        await WaitlistService.processAll();
      } catch (promoteError) {
        console.error('Waitlist promote error:', promoteError);
      }

      res.status(200).json({ message: 'התור נדחה ובוטל בהצלחה.', appointment: updated });
    } catch (error) {
      next(error);
    }
  }

  public static async joinWaitlist(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.userId || (req as any).user?.id);
      const { businessId, serviceId, serviceIds, date, staffId } = req.body;

      if (!clientId || !businessId || !serviceId || !date) {
        res.status(400).json({ error: 'חסרים פרטים להצטרפות לרשימת ההמתנה.' });
        return;
      }

      const entry = await WaitlistService.join({
        clientId,
        businessId: Number(businessId),
        serviceId: Number(serviceId),
        serviceIds: Array.isArray(serviceIds) ? serviceIds.map(Number) : undefined,
        staffId: staffId ? Number(staffId) : null,
        dateStr: String(date),
      });

      res.status(201).json({ message: 'נרשמת לרשימת ההמתנה.', waitlist: entry });
    } catch (error: any) {
      if (error?.status) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    }
  }

  public static async convertWaitlistToAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const waitlistId = Number(req.params.waitlistId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const appointment = await WaitlistService.convertForOwner(waitlistId, ownerId);
      res.status(200).json({ message: 'הלקוח שובץ בהצלחה והודעה נשלחה אליו.', appointment });
    } catch (error: any) {
      if (error?.status) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    }
  }

  public static async cancelWaitlistEntry(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const waitlistId = Number(req.params.waitlistId);
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const role = String((req as any).user?.role || '');

      if (!waitlistId || !userId) {
        res.status(400).json({ error: 'בקשת ההמתנה לא תקינה.' });
        return;
      }

      if (role === 'BUSINESS_OWNER') {
        await WaitlistService.cancelForOwner(waitlistId, userId);
        res.status(200).json({ message: 'הלקוח הוסר מרשימת ההמתנה ונשלחה אליו הודעה.' });
        return;
      }

      if (role === 'CLIENT') {
        await WaitlistService.cancelForClient(waitlistId, userId);
        res.status(200).json({ message: 'ההמתנה בוטלה.' });
        return;
      }

      res.status(403).json({ error: 'אין הרשאה לבטל המתנה זו.' });
    } catch (error: any) {
      if (error?.status) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    }
  }
  public static async getFinancialReport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const currentBusiness = await prisma.business.findFirst({
        where: { ownerId },
        select: { id: true, revenueCalculationMode: true },
      });
      if (!currentBusiness) {
        res.status(404).json({ error: 'לא נמצא עסק משויך למשתמש זה.' });
        return;
      }
      await AppointmentController.autoCompletePastAppointments(currentBusiness.id);

      let estimatedRevenue = 0;
      let confirmedCash = 0;
      let leakedRevenue = 0;
      
      const monthlyTrends: { [key: string]: number } = {};
      const serviceStats: { [key: string]: { name: string, count: number, totalEarned: number } } = {};

      const fromParam = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? new Date(`${req.query.from}T00:00:00.000Z`) : null;
      const toParam = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? new Date(`${req.query.to}T23:59:59.999Z`) : null;
      const dateRangeFilter = fromParam || toParam
        ? { date: { ...(fromParam ? { gte: fromParam } : {}), ...(toParam ? { lte: toParam } : {}) } }
        : {};
      const invoiceRangeFilter = fromParam || toParam
        ? { issuedAt: { ...(fromParam ? { gte: fromParam } : {}), ...(toParam ? { lte: toParam } : {}) } }
        : {};

      const [allApps, invoices] = await Promise.all([
        prisma.appointment.findMany({
          where: { businessId: currentBusiness.id, ...dateRangeFilter },
          select: {
            id: true,
            businessId: true,
            serviceId: true,
            date: true,
            startTime: true,
            endTime: true,
            status: true,
            isUnpaid: true,
            service: { select: { id: true, name: true, price: true, durationMinutes: true } },
          },
          orderBy: { date: 'desc' },
          take: 10000,
        }),
        prisma.invoice.findMany({
          where: { businessId: currentBusiness.id, ...invoiceRangeFilter },
          select: { appointmentId: true, amount: true, issuedAt: true, paymentStatus: true, serviceName: true },
          orderBy: { issuedAt: 'desc' },
          take: 10000,
        }),
      ]);

      const enrichedApps = await AppointmentController.enrichMultiServiceAppointments(allApps);
      const revenueMode = currentBusiness.revenueCalculationMode === 'INVOICES_ONLY' ? 'INVOICES_ONLY' : 'TIME_PASSED';
      const invoiceAmountByAppointment = new Map<number, number>();
      for (const invoice of invoices) {
        if (invoice.paymentStatus === 'FAILED' || !invoice.appointmentId) continue;
        invoiceAmountByAppointment.set(
          invoice.appointmentId,
          (invoiceAmountByAppointment.get(invoice.appointmentId) || 0) + Number(invoice.amount || 0),
        );
      }

      const appointmentHasEnded = (app: { date: Date; endTime: string | null }) => {
        const key = QueueService.jerusalemDateKey(new Date(app.date));
        const parts = QueueService.parseIsoDate(key);
        if (!parts) return new Date(app.date).getTime() <= Date.now();
        const [endHour, endMinute] = String(app.endTime || '23:59').split(':').map(Number);
        const endAt = QueueService.zonedWallTime(parts.year, parts.month, parts.day, endHour || 0, endMinute || 0);
        return endAt.getTime() <= Date.now();
      };

      const addActual = (price: number, when: Date | null, serviceId: number | null, serviceName: string) => {
        confirmedCash += price;
        if (when) {
          const monthKey = `${String(when.getMonth() + 1).padStart(2, '0')}/${when.getFullYear()}`;
          monthlyTrends[monthKey] = (monthlyTrends[monthKey] || 0) + price;
        }
        if (serviceId) {
          if (!serviceStats[serviceId]) {
            serviceStats[serviceId] = { name: serviceName, count: 0, totalEarned: 0 };
          }
          serviceStats[serviceId].count += 1;
          serviceStats[serviceId].totalEarned += price;
        }
      };

      let actualCount = 0;
      const countedAppointmentIds = new Set<number>();

      enrichedApps.forEach(app => {
        const price = app.service?.price || 0;
        const serviceName = app.service?.name || 'שירות כללי';
        const closed = app.status === 'CANCELED' || app.status === 'NO_SHOW';

        if (closed) {
          leakedRevenue += price;
          return;
        }

        estimatedRevenue += price;
        const invoiceAmount = invoiceAmountByAppointment.get(app.id) || 0;
        const timePassedActual = !app.isUnpaid
          && (app.status === 'PAID' || app.status === 'CONFIRMED')
          && appointmentHasEnded(app);
        const invoiceActual = invoiceAmount > 0;
        const counts = revenueMode === 'INVOICES_ONLY' ? invoiceActual : timePassedActual;
        if (!counts) return;

        actualCount += 1;
        countedAppointmentIds.add(app.id);
        const actualPrice = revenueMode === 'INVOICES_ONLY' ? invoiceAmount : price;
        addActual(actualPrice, app.date ? new Date(app.date) : null, app.serviceId || null, serviceName);
      });

      if (revenueMode === 'INVOICES_ONLY') {
        for (const invoice of invoices) {
          if (invoice.paymentStatus === 'FAILED') continue;
          if (invoice.appointmentId && countedAppointmentIds.has(invoice.appointmentId)) continue;
          if (invoice.appointmentId) continue;
          addActual(Number(invoice.amount || 0), invoice.issuedAt ? new Date(invoice.issuedAt) : null, null, invoice.serviceName || 'קבלה');
          actualCount += 1;
        }
      }

      const trendsArray = Object.keys(monthlyTrends).sort().map(key => ({
        month: key,
        amount: monthlyTrends[key]
      }));

      const topServicesArray = Object.values(serviceStats)
        .sort((a, b) => b.totalEarned - a.totalEarned);

      res.status(200).json({
        estimatedRevenue,
        confirmedCash,
        leakedRevenue,
        revenueCalculationMode: revenueMode,
        totalAppointments: allApps.filter(a => a.status !== 'CANCELED' && a.status !== 'NO_SHOW').length,
        paidAppointmentsCount: actualCount,
        monthlyTrends: trendsArray,
        topServices: topServicesArray
      });
    } catch (error) {
      next(error);
    }
  }

  public static async markAsPaid(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = parseInt(String(req.params.id), 10);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(403).json({ error: 'אין לך הרשאה לבצע פעולה זו.' });
        return;
      }

      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, businessId: business.id },
        select: { id: true, date: true, startTime: true },
      });

      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא בעסק שלך.' });
        return;
      }

      const [paidHour, paidMinute] = String(appointment.startTime || '00:00').split(':').map(Number);
      const paidStart = new Date(appointment.date);
      paidStart.setHours(paidHour || 0, paidMinute || 0, 0, 0);
      if (paidStart.getTime() > Date.now()) {
        res.status(400).json({ error: 'לא ניתן לסמן תור כבוצע ושולם לפני מועד התור.' });
        return;
      }

      const updatedAppointment = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { status: 'PAID' as any }
      });

      res.status(200).json({ 
        message: 'התשלום עודכן בהצלחה.', 
        appointment: updatedAppointment 
      });
    } catch (error) {
      next(error);
    }
  }

  public static async setUnpaid(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = parseInt(String(req.params.id), 10);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }
      if (typeof req.body?.isUnpaid !== 'boolean') {
        res.status(400).json({ error: 'יש לציין אם התור סומן כלא שולם.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(403).json({ error: 'אין לך הרשאה לבצע פעולה זו.' });
        return;
      }

      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, businessId: business.id },
        select: { id: true, status: true },
      });
      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא בעסק שלך.' });
        return;
      }
      if (appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW') {
        res.status(400).json({ error: 'לא ניתן לסמן תור שבוטל או סומן כאי-הגעה כלא שולם.' });
        return;
      }

      const updatedAppointment = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { isUnpaid: req.body.isUnpaid },
      });
      res.status(200).json({
        message: updatedAppointment.isUnpaid ? 'התור סומן כלא שולם.' : 'סימון לא שילם הוסר.',
        appointment: updatedAppointment,
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getBusinessAppointmentsByDate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const { date } = req.query;
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const ownedBusiness = await prisma.business.findFirst({
        where: { id: businessId, ownerId },
        select: { id: true },
      });
      if (!ownedBusiness) {
        res.status(403).json({ error: 'Access denied. You do not have permission to access this resource.' });
        return;
      }

      let dateFilter = {};

      if (date) {
        const startOfDay = new Date(`${date}T00:00:00.000Z`);
        const endOfDay = new Date(`${date}T23:59:59.997Z`);

        dateFilter = {
          date: {
            gte: startOfDay,
            lte: endOfDay
          }
        };
      }

      const appointments = await prisma.appointment.findMany({
        where: {
          businessId,
          ...dateFilter
        },
        select: {
          id: true,
          businessId: true,
          serviceId: true,
          staffId: true,
          staffName: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          isUnpaid: true,
          isWalkIn: true,
          walkInName: true,
          clientConfirmed: true,
          service: { select: { id: true, name: true, price: true, durationMinutes: true } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      });

      res.status(200).json({ appointments });
    } catch (error) {
      next(error);
    }
  }

  public static async deleteAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const appointmentId = parseInt(String(req.params.id), 10);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: { business: { select: { id: true, ownerId: true } } },
      });

      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא.' });
        return;
      }

      if (appointment.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין לך הרשאה למחוק תור של עסק אחר.' });
        return;
      }

      await prisma.$transaction(async (tx) => {
        await QueueService.lockBusinessDay(tx, appointment.businessId, new Date(appointment.date));
        await tx.appointment.delete({
          where: { id: appointmentId }
        });
      });
      QueueService.bustOpenings(appointment.businessId);

      try {
        await WaitlistService.processAll();
      } catch (promoteError) {
        console.error('Waitlist promote error:', promoteError);
      }

      res.status(200).json({ message: 'התור נמחק לצמיתות ממסד הנתונים.' });
    } catch (error) {
      next(error);
    }
  }

  public static async autoCompletePastAppointments(
    businessIdOrScope?: number | { businessId?: number; clientId?: number }
  ): Promise<void> {
    const scope = typeof businessIdOrScope === 'number'
      ? { businessId: businessIdOrScope }
      : (businessIdOrScope || {});

    const now = new Date();
    const confirmedApps = await prisma.appointment.findMany({
      where: {
        status: 'CONFIRMED',
        date: { lte: now },
        ...(scope.businessId ? { businessId: scope.businessId } : {}),
        ...(scope.clientId ? { clientId: scope.clientId } : {}),
      },
      select: {
        id: true,
        date: true,
        endTime: true,
      },
    });

    const expiredIds: number[] = [];

    for (const app of confirmedApps) {
      const key = QueueService.jerusalemDateKey(new Date(app.date));
      const parts = QueueService.parseIsoDate(key);
      if (!parts) continue;
      const [endHour, endMinute] = (app.endTime || '23:59').split(':').map(Number);
      const endAt = QueueService.zonedWallTime(parts.year, parts.month, parts.day, endHour || 0, endMinute || 0);
      if (endAt.getTime() <= now.getTime()) {
        expiredIds.push(app.id);
      }
    }

    if (expiredIds.length > 0) {
      await prisma.appointment.updateMany({
        where: { id: { in: expiredIds } },
        data: { status: 'PAID' }
      });
    }
  }

  private static async enrichMultiServiceAppointments(appointments: any[]): Promise<any[]> {
    if (!appointments.length) return appointments;

    const candidateBusinessIds = new Set<number>();
    for (const app of appointments) {
      if (!app.service || !app.startTime || !app.endTime) continue;
      const [sH, sM] = app.startTime.split(':').map(Number);
      const [eH, eM] = app.endTime.split(':').map(Number);
      const actualDuration = (eH * 60 + eM) - (sH * 60 + sM);
      if (actualDuration > app.service.durationMinutes) {
        candidateBusinessIds.add(app.businessId);
      }
    }

    if (candidateBusinessIds.size === 0) return appointments;

    const allServices = await prisma.service.findMany({
      where: { businessId: { in: Array.from(candidateBusinessIds) } },
      select: { id: true, businessId: true, name: true, price: true, durationMinutes: true },
    });

    const servicesByBusiness = new Map<number, typeof allServices>();
    for (const service of allServices) {
      const list = servicesByBusiness.get(service.businessId);
      if (list) list.push(service);
      else servicesByBusiness.set(service.businessId, [service]);
    }

    return appointments.map(app => {
      if (!app.service || !app.startTime || !app.endTime) return app;

      const [sH, sM] = app.startTime.split(':').map(Number);
      const [eH, eM] = app.endTime.split(':').map(Number);
      const actualDuration = (eH * 60 + eM) - (sH * 60 + sM);

      if (actualDuration > app.service.durationMinutes) {
        const remainingDuration = actualDuration - app.service.durationMinutes;
        const businessServices = servicesByBusiness.get(app.businessId) || [];
        const secondService = businessServices.find(
          s => s.id !== app.serviceId && s.durationMinutes === remainingDuration
        );

        if (secondService) {
          return {
            ...app,
            service: {
              ...app.service,
              name: `${app.service.name} + ${secondService.name}`,
              price: app.service.price + secondService.price,
              durationMinutes: actualDuration
            }
          };
        }
      }

      return app;
    });
  }
  private static quickBookAttempts = new BoundedCache<string, { count: number; resetAt: number }>({
    maxEntries: 5000,
    defaultTtlMs: 60 * 60 * 1000,
  });

  public static async quickBookAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // 1. הגנת Rate Limit: מקסימום 5 ניסיונות קביעה מהירה בשעה מאותה כתובת IP
      const clientIp = String(req.ip || req.headers['x-forwarded-for'] || 'unknown');
      const nowMs = Date.now();
      const windowMs = 60 * 60 * 1000;
      const record = AppointmentController.quickBookAttempts.get(clientIp);

      if (record && nowMs < record.resetAt) {
        if (record.count >= 5) {
          res.status(429).json({ error: 'בוצעו יותר מדי ניסיונות קביעה מהירה. אנא נסה שוב בעוד כשעה או התחבר לחשבונך.' });
          return;
        }
        record.count += 1;
      } else {
        AppointmentController.quickBookAttempts.set(clientIp, { count: 1, resetAt: nowMs + windowMs }, windowMs);
      }

      const { businessId, serviceId, serviceIds, staffId, date, startTime, clientName, clientPhone } = req.body;

      const parsedServiceIds = Array.isArray(serviceIds) && serviceIds.length > 0
        ? serviceIds.map(Number)
        : [Number(serviceId)];

      const cleanName = String(clientName || '').trim();
      const cleanPhone = String(clientPhone || '').trim();

      if (!businessId || parsedServiceIds.length === 0 || !date || !startTime || !cleanName || !cleanPhone) {
        res.status(400).json({ error: 'יש למלא שם מלא, טלפון, שירות, תאריך ושעה.' });
        return;
      }

      const phoneDigits = cleanPhone.replace(/[^0-9]/g, '');
      if (phoneDigits.length < 9) {
        res.status(400).json({ error: 'מספר הטלפון שהוזן אינו תקין.' });
        return;
      }

      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);

      const targetDate = new Date(String(date));
      const maxFutureDate = new Date(startOfToday);
      maxFutureDate.setDate(maxFutureDate.getDate() + 60);

      if (targetDate > maxFutureDate) {
        res.status(400).json({ error: 'ניתן לקבוע תורים עד 60 ימים מראש בלבד.' });
        return;
      }

      // בדיקה האם המשתמש כבר קיים במערכת
      let clientUser = await prisma.user.findFirst({
        where: { phone: cleanPhone }
      });

      const isExistingUser = Boolean(clientUser);

      if (!clientUser) {
        const placeholderEmail = `quick_${phoneDigits}_${Date.now()}@smartqueue.local`;
        clientUser = await prisma.user.create({
          data: {
            name: cleanName,
            phone: cleanPhone,
            email: placeholderEmail,
            password: 'QUICK_BOOKING_NO_PASSWORD',
            role: 'CLIENT'
          }
        });
      }

      const clientFutureApps = await prisma.appointment.findMany({
        where: {
          clientId: clientUser.id,
          status: { in: ['CONFIRMED', 'PENDING'] },
          date: { gte: startOfToday }
        }
      });

      const activeUpcomingApps = clientFutureApps.filter((app) => {
        const appEnd = new Date(app.date);
        const [endH, endM] = (app.endTime || '23:59').split(':').map(Number);
        appEnd.setHours(endH, endM, 0, 0);
        return appEnd > now;
      });

      if (activeUpcomingApps.length >= 3) {
        res.status(400).json({ error: 'כבר קיימים לך 3 תורים עתידיים פעילים במערכת.' });
        return;
      }

      const targetDateStr = targetDate.toISOString().split('T')[0];
      const hasSameDayBusinessApp = activeUpcomingApps.some((app) => {
        const appDateStr = new Date(app.date).toISOString().split('T')[0];
        return appDateStr === targetDateStr && app.businessId === Number(businessId);
      });

      if (hasSameDayBusinessApp) {
        res.status(400).json({ error: 'כבר קיים לך תור פעיל בעסק זה בתאריך המבוקש.' });
        return;
      }

      const outsideLiveHours = await AppointmentController.rejectIfOutsideLiveHours(res, {
        businessId: Number(businessId),
        serviceIds: parsedServiceIds,
        staffId: staffId ? Number(staffId) : null,
        dateStr: String(date),
        startTime: String(startTime),
      });
      if (outsideLiveHours) return;

      const newAppointment = await QueueService.createAppointment({
        userId: clientUser.id,
        businessId: Number(businessId),
        serviceId: parsedServiceIds[0],
        serviceIds: parsedServiceIds,
        staffId: staffId ? Number(staffId) : null,
        dateStr: String(date),
        startTime: String(startTime)
      });
      const quickNeedsApproval = Boolean(
        newAppointment.business?.smartBiEnabled &&
        (clientUser.noShowCount || 0) >= (newAppointment.business.maxNoShowsAllowed || 2)
      );
      if (quickNeedsApproval) {
        await prisma.appointment.update({
          where: { id: newAppointment.id },
          data: { status: 'PENDING' },
        });
      } else if (newAppointment.status !== 'CONFIRMED') {
        await prisma.appointment.update({
          where: { id: newAppointment.id },
          data: { status: 'CONFIRMED' },
        });
      }
      const storedQuick = await prisma.appointment.findUnique({
        where: { id: newAppointment.id },
        select: { status: true },
      });
      const quickAppointment = { ...newAppointment, status: storedQuick?.status || 'CONFIRMED' };

      await GoogleCalendarController.syncAppointmentToGoogle(Number(businessId), {
        ...quickAppointment,
        client: clientUser,
      });

      const ownerUser = await prisma.user.findUnique({ where: { id: newAppointment.business.ownerId } });
      const staffNote = newAppointment.staffName ? ` אצל ${newAppointment.staffName}` : '';
      const formattedDate = QueueService.dottedFromIso(String(date));
      const awaitingApproval = quickAppointment.status === 'PENDING';

      if (ownerUser) {
        await NotificationService.notifyUser({
          userId: ownerUser.id,
          businessId: Number(businessId),
          phone: ownerUser.phone,
          title: '⚡ תור מהיר חדש נקבע ביומן',
          message: `${clientUser.name} (${cleanPhone}) קבע/ה תור מהיר ל-${newAppointment.service.name}${staffNote} בתאריך ${formattedDate} בשעה ${newAppointment.startTime}.`,
          type: 'BOOKING'
        });
      }

      await NotificationService.notifyUser({
        userId: clientUser.id,
        businessId: Number(businessId),
        phone: clientUser.phone,
        email: clientUser.email,
        title: awaitingApproval ? '⏳ בקשת התור התקבלה' : '✅ התור שלך אושר',
        message: awaitingApproval
          ? `הבקשה שלך ב-${newAppointment.business.name}${staffNote} לתאריך ${formattedDate} בשעה ${newAppointment.startTime} התקבלה וממתינה לאישור בית העסק.`
          : `התור שלך ב-${newAppointment.business.name}${staffNote} נקבע לתאריך ${formattedDate} בשעה ${newAppointment.startTime}.`,
        type: 'BOOKING'
      });

      await prisma.favorite.upsert({
        where: {
          userId_businessId: {
            userId: clientUser.id,
            businessId: Number(businessId)
          }
        },
        update: {},
        create: {
          userId: clientUser.id,
          businessId: Number(businessId)
        }
      });

      // אבטחה: מחזירים טוקן התחברות אך ורק למשתמש חדש שנוצר הרגע, לעולם לא לחשבון קיים!
      if (!isExistingUser) {
        const jwtSecret = process.env.JWT_SECRET;
        if (!jwtSecret) {
          throw new Error('JWT_SECRET is missing from the environment variables.');
        }
        const token = jwt.sign(
          { id: clientUser.id, userId: clientUser.id, role: clientUser.role, email: clientUser.email },
          jwtSecret,
          { expiresIn: sessionExpiresIn(clientUser.role) }
        );

        res.status(201).json({
          message: awaitingApproval
            ? 'בקשת התור נשלחה לבעל העסק וממתינה לאישור. התור ייקבע רק לאחר אישור בעל העסק.'
            : 'התור נקבע בהצלחה!',
          awaitingApproval,
          status: quickAppointment.status,
          appointment: quickAppointment,
          token,
          user: {
            id: clientUser.id,
            name: clientUser.name,
            email: clientUser.email,
            phone: clientUser.phone,
            role: clientUser.role
          }
        });
        return;
      }

      res.status(201).json({
        message: awaitingApproval
          ? 'בקשת התור נשלחה לבעל העסק וממתינה לאישור. התור ייקבע רק לאחר אישור בעל העסק.'
          : 'התור נקבע בהצלחה! פרטי התור נשלחו אליך לווטסאפ.',
        awaitingApproval,
        status: quickAppointment.status,
        appointment: quickAppointment
      });
    } catch (error: any) {
      if (AppointmentController.respondIfBookingPolicyError(res, error)) return;
      if (error.message === 'PAST_DATE') {
        res.status(400).json({ error: 'לא ניתן לקבוע תור לתאריך שכבר עבר.' });
        return;
      }
      if (error.message === 'BUSINESS_CLOSED_TODAY') {
        res.status(409).json({ error: 'העסק סגור בתאריך זה (חופשה או סגירה ביומן). אנא בחר תאריך אחר.' });
        return;
      }
      if (error.message === 'The requested time slot is no longer available.') {
        res.status(409).json({ error: 'המשבצת הזו כבר תפוסה. בחרו שעה אחרת.' });
        return;
      }
      if (error.code === 'P2002') {
        res.status(409).json({ error: 'השעה נתפסה הרגע על ידי לקוח אחר. אנא בחר שעה אחרת.' });
        return;
      }
      next(error);
    }
  }

  /**
   * סטטוס קריאה ומספר תור בלבד, לרענון שקט של מסך הלקוח.
   * GET /api/appointments/my-live
   */
  public static async getClientLiveStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!clientId || Number.isNaN(clientId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      const appointments = await prisma.appointment.findMany({
        where: {
          clientId,
          status: { in: ['CONFIRMED', 'PENDING'] },
        },
        select: {
          id: true,
          calledAt: true,
          queueTicketNumber: true,
          business: { select: { hasWaitingRoomAddon: true } },
        },
      });

      res.status(200).json({
        updates: appointments.map((appointment) => ({
          id: appointment.id,
          calledAt: appointment.calledAt,
          queueTicketNumber: appointment.queueTicketNumber,
          hasWaitingRoomAddon: Boolean(appointment.business?.hasWaitingRoomAddon),
        })),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * קריאה מיידית ללקוח לעמדת השירות. לא חוסם את שאר היומן.
   * PUT /api/appointments/:id/call
   */
  public static async callClient(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const role = String((req as any).user?.role || '');
      const appointmentId = Number(req.params.id);
      if (!userId || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'בקשה לא תקינה.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: {
          business: { select: { id: true, ownerId: true, hasWaitingRoomAddon: true } },
        },
      });
      if (!appointment) {
        res.status(404).json({ error: 'התור לא נמצא.' });
        return;
      }
      if (!appointment.business?.hasWaitingRoomAddon) {
        res.status(403).json({ error: 'מסך ההמתנה אינו פעיל לעסק זה.' });
        return;
      }
      if (appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW' || appointment.status === 'PAID') {
        res.status(409).json({ error: 'אי אפשר לקרוא לתור שכבר הסתיים או בוטל.' });
        return;
      }

      if (role === 'BUSINESS_OWNER') {
        if (appointment.business.ownerId !== userId) {
          res.status(403).json({ error: 'אין הרשאה לקרוא לתור זה.' });
          return;
        }
      } else if (role === 'STAFF') {
        const staffProfile = await prisma.staff.findUnique({
          where: { userId },
          include: { business: { select: { subscriptionStatus: true } } },
        });
        if (!staffProfile || staffProfile.businessId !== appointment.businessId) {
          res.status(403).json({ error: 'אין הרשאה לקרוא לתור זה.' });
          return;
        }
        if (staffProfile.business?.subscriptionStatus === 'SUSPENDED') {
          res.status(403).json({
            error: 'הגישה לאזור הצוות הושעתה זמנית עקב השעיית חשבון העסק על ידי הנהלת המערכת',
            code: 'BUSINESS_SUSPENDED',
          });
          return;
        }
      } else {
        res.status(403).json({ error: 'אין הרשאה לקרוא לתור זה.' });
        return;
      }

      const appointmentDay = QueueService.jerusalemDateKey(new Date(appointment.date));
      const appointmentParts = QueueService.parseIsoDate(appointmentDay);
      const [startHour, startMinute] = String(appointment.startTime || '').split(':').map(Number);
      if (appointmentParts && Number.isInteger(startHour) && Number.isInteger(startMinute)) {
        const startAt = QueueService.zonedWallTime(
          appointmentParts.year,
          appointmentParts.month,
          appointmentParts.day,
          startHour,
          startMinute
        );
        if (startAt.getTime() > Date.now()) {
          res.status(409).json({ error: 'אפשר לקרוא ללקוח רק כשמגיעה שעת התור. הקריאה מתבצעת אוטומטית בזמן.' });
          return;
        }
      }

      const dayKey = QueueService.jerusalemDateKey(new Date(appointment.date));
      const parts = QueueService.parseIsoDate(dayKey) || QueueService.parseIsoDate(QueueService.jerusalemTodayKey());
      const updated = parts
        ? await QueueService.assignMissingDailyTicket(
            appointment.id,
            appointment.businessId,
            parts.year,
            parts.month,
            parts.day,
            { calledAt: new Date() }
          )
        : await prisma.appointment.update({
            where: { id: appointment.id },
            data: { calledAt: new Date() },
          });

      res.status(200).json({
        message: 'הלקוח נקרא לעמדת השירות.',
        appointment: updated,
      });
    } catch (error) {
      next(error);
    }
  }


}
