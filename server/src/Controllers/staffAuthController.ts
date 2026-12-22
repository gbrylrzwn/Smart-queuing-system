import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import prisma from '../Config/db';
import { ensureRuntimeColumns } from '../Services/schemaEnsure';
import { AvailabilityCache } from '../Services/availabilityCache';
import { QueueService } from '../Services/queueService';
import { AppointmentController } from './appointmentController';

const STAFF_SUSPENDED_MESSAGE = 'הגישה לאזור הצוות הושעתה זמנית עקב השעיית חשבון העסק על ידי הנהלת המערכת';

export class StaffAuthController {
  private static denyIfBusinessSuspended(res: Response, subscriptionStatus?: string | null): boolean {
    if (subscriptionStatus !== 'SUSPENDED') return false;
    res.status(403).json({
      error: STAFF_SUSPENDED_MESSAGE,
      code: 'BUSINESS_SUSPENDED',
    });
    return true;
  }

  // הנפקת או עדכון חשבון כניסה אישי לעובד ע"י בעל העסק בלבד
  public static async provisionStaffAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const staffId = Number(req.params.staffId);
      const { email, phone, password } = req.body;

      const staff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { business: true, user: true },
      });

      if (!staff || staff.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין הרשאה לנהל גישה עבור עובד זה.' });
        return;
      }

      const cleanPhone = String(phone || '').replace(/\D/g, '');
      const cleanEmail = email ? String(email).trim().toLowerCase() : null;

      if (!cleanPhone || cleanPhone.length < 9 || !password || String(password).length < 6) {
        res.status(400).json({ error: 'יש להזין מספר טלפון תקין וסיסמה בת 6 תווים לפחות.' });
        return;
      }

      const hashedPassword = await bcrypt.hash(String(password), 10);

      if (staff.userId && staff.user) {
        const conflict = await prisma.user.findFirst({
          where: {
            id: { not: staff.userId },
            OR: [
              { phone: cleanPhone },
              ...(cleanEmail ? [{ email: cleanEmail }] : []),
            ],
          },
        });
        if (conflict) {
          res.status(409).json({ error: 'מספר הטלפון או האימייל כבר רשומים במערכת למשתמש אחר.' });
          return;
        }

        const updatedUser = await prisma.user.update({
          where: { id: staff.userId },
          data: {
            name: staff.name,
            phone: cleanPhone,
            email: cleanEmail,
            password: hashedPassword,
            role: 'STAFF',
          },
          select: { id: true, name: true, phone: true, email: true, role: true },
        });
        res.status(200).json({ message: 'פרטי הגישה של העובד עודכנו בהצלחה.', user: updatedUser });
        return;
      }

      const existingConflict = await prisma.user.findFirst({
        where: {
          OR: [
            { phone: cleanPhone },
            ...(cleanEmail ? [{ email: cleanEmail }] : []),
          ],
        },
      });

      if (existingConflict) {
        res.status(409).json({ error: 'מספר הטלפון או האימייל כבר רשומים במערכת למשתמש אחר.' });
        return;
      }

      const createdUser = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name: staff.name,
            phone: cleanPhone,
            email: cleanEmail,
            password: hashedPassword,
            role: 'STAFF',
          },
          select: { id: true, name: true, phone: true, email: true, role: true },
        });

        await tx.staff.update({
          where: { id: staff.id },
          data: { userId: user.id },
        });

        return user;
      });

      res.status(201).json({ message: 'חשבון גישה אישי הונפק לעובד בהצלחה.', user: createdUser });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        res.status(409).json({ error: 'מספר הטלפון או האימייל כבר רשומים במערכת למשתמש אחר.' });
        return;
      }
      next(error);
    }
  }

  // ביטול גישת עובד למערכת ע"י בעל העסק
  public static async revokeStaffAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const staffId = Number(req.params.staffId);

      const staff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { business: true },
      });

      if (!staff || staff.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין הרשאה לבצע פעולה זו.' });
        return;
      }

      if (staff.userId) {
        const targetUserId = staff.userId;
        await prisma.$transaction(async (tx) => {
          await tx.staff.update({ where: { id: staff.id }, data: { userId: null } });
          await tx.user.delete({ where: { id: targetUserId } });
        });
      }

      res.status(200).json({ message: 'גישת העובד בוטלה בהצלחה.' });
    } catch (error) {
      next(error);
    }
  }

  // שליפת היומן האישי של איש הצוות בלבד (ללא נתונים פיננסיים וללא תורים של עובדים אחרים)
  public static async getMyStaffDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const userRole = (req as any).user?.role;

      if (userRole !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }

      const staffProfile = await prisma.staff.findUnique({
        where: { userId },
        include: {
          business: {
            select: {
              id: true,
              name: true,
              address: true,
              category: true,
              workingHours: true,
              hasWaitingRoomAddon: true,
              hasKioskAddon: true,
              subscriptionStatus: true,
            },
          },
          services: { select: { id: true, name: true, durationMinutes: true } },
          workingHours: true,
          breaks: true,
        },
      });

      if (!staffProfile) {
        res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.' });
        return;
      }

      if (StaffAuthController.denyIfBusinessSuspended(res, staffProfile.business?.subscriptionStatus)) {
        return;
      }

      if (String(req.query.access || '') === '1') {
        res.status(200).json({ ok: true });
        return;
      }

      await ensureRuntimeColumns();
      await AppointmentController.autoCompletePastAppointments(staffProfile.businessId);
      if (staffProfile.business?.hasWaitingRoomAddon) {
        try {
          await QueueService.autoCallDueAppointments(staffProfile.businessId);
        } catch (callError) {
          console.error('Staff auto-call error:', callError);
        }
      }

      const dashboardWindowStart = new Date();
      dashboardWindowStart.setDate(dashboardWindowStart.getDate() - 30);
      dashboardWindowStart.setHours(0, 0, 0, 0);

      const appointments = await prisma.appointment.findMany({
        where: {
          businessId: staffProfile.businessId,
          isDeleted: false,
          date: { gte: dashboardWindowStart },
          OR: [
            { staffId: staffProfile.id },
            { isWalkIn: true },
          ],
        },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          clientConfirmed: true,
          queueTicketNumber: true,
          calledAt: true,
          isWalkIn: true,
          walkInName: true,
          client: { select: { id: true, name: true, phone: true } },
          service: { select: { id: true, name: true, durationMinutes: true } },
          clientPackage: { select: { id: true, title: true } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 500,
      });

      res.status(200).json({
        staff: {
          id: staffProfile.id,
          name: staffProfile.name,
          imageUrl: staffProfile.imageUrl,
          business: staffProfile.business,
          services: staffProfile.services,
          workingHours: staffProfile.workingHours,
          breaks: staffProfile.breaks,
          googleConnected: Boolean(staffProfile.googleRefreshToken),
        },
        appointments,
      });
    } catch (error) {
      next(error);
    }
  }

  // עדכון סטטוס תור אישי ע"י העובד (אישור או סימון הושלם בלבד — ללא מחיקה וללא גישה לתורי אחרים)
  public static async updateMyAppointmentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const appointmentId = Number(req.params.appointmentId);
      const requested = String(req.body?.status || '');

      if (!['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'NO_SHOW'].includes(requested)) {
        res.status(400).json({ error: 'סטטוס לא מורשה לעדכון ע"י איש צוות.' });
        return;
      }

      const staffProfile = await prisma.staff.findUnique({
        where: { userId },
        include: { business: { select: { subscriptionStatus: true } } },
      });
      if (!staffProfile) {
        res.status(403).json({ error: 'פרופיל עובד לא נמצא.' });
        return;
      }

      if (StaffAuthController.denyIfBusinessSuspended(res, staffProfile.business?.subscriptionStatus)) {
        return;
      }

      const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId } });
      if (!appointment || appointment.staffId !== staffProfile.id || appointment.businessId !== staffProfile.businessId) {
        res.status(403).json({ error: 'אין הרשאה לעדכן תור זה.' });
        return;
      }

      if (requested === 'NO_SHOW') {
        const [startHour, startMinute] = String(appointment.startTime || '00:00').split(':').map(Number);
        const startAt = new Date(appointment.date);
        startAt.setHours(startHour || 0, startMinute || 0, 0, 0);
        if (startAt.getTime() > Date.now()) {
          res.status(400).json({ error: 'לא ניתן לסמן אי-הגעה לפני מועד התור.' });
          return;
        }
      }

      const nextStatus = requested === 'NO_SHOW'
        ? 'NO_SHOW'
        : requested === 'COMPLETED' || requested === 'PAID'
          ? 'PAID'
          : 'CONFIRMED';
      const updated = await prisma.appointment.update({
        where: { id: appointmentId },
        data: {
          status: nextStatus,
          calledAt: requested === 'NO_SHOW' ? null : appointment.calledAt || new Date(),
          ...(requested === 'NO_SHOW' ? { isUnpaid: false } : {}),
        },
      });

      res.status(200).json({ appointment: updated });
    } catch (error) {
      next(error);
    }
  }

  public static async setMyAppointmentUnpaid(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const appointmentId = Number(req.params.appointmentId);
      if (typeof req.body?.isUnpaid !== 'boolean' || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'יש לציין אם התור סומן כלא שולם.' });
        return;
      }

      const staffProfile = await prisma.staff.findUnique({
        where: { userId },
        include: { business: { select: { subscriptionStatus: true } } },
      });
      if (!staffProfile) {
        res.status(403).json({ error: 'פרופיל עובד לא נמצא.' });
        return;
      }
      if (StaffAuthController.denyIfBusinessSuspended(res, staffProfile.business?.subscriptionStatus)) {
        return;
      }

      const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId } });
      if (!appointment || appointment.staffId !== staffProfile.id || appointment.businessId !== staffProfile.businessId) {
        res.status(403).json({ error: 'אין הרשאה לעדכן תור זה.' });
        return;
      }
      if (appointment.status === 'CANCELED' || appointment.status === 'NO_SHOW') {
        res.status(400).json({ error: 'לא ניתן לסמן תור שבוטל או סומן כאי-הגעה כלא שולם.' });
        return;
      }

      const updated = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { isUnpaid: req.body.isUnpaid },
      });
      res.status(200).json({
        message: updated.isUnpaid ? 'התור סומן כלא שולם.' : 'סימון לא שילם הוסר.',
        appointment: updated,
      });
    } catch (error) {
      next(error);
    }
  }

  // עדכון המשמרות וההפסקות של העובד המחובר בלבד, וסנכרון מיידי לזמינות הלקוחות
  public static async updateMySchedule(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const userRole = (req as any).user?.role;
      const { workingHours, breaks = [] } = req.body;

      if (userRole !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }

      if (!Array.isArray(workingHours)) {
        res.status(400).json({ error: 'יש לשלוח את מערך המשמרות.' });
        return;
      }

      const staffMember = await prisma.staff.findUnique({
        where: { userId },
        include: { business: { include: { workingHours: true } } },
      });

      if (!staffMember) {
        res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.' });
        return;
      }

      if (StaffAuthController.denyIfBusinessSuspended(res, staffMember.business?.subscriptionStatus)) {
        return;
      }

      const daysNames = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

      for (const hours of workingHours) {
        const dayNum = Number(hours.day);
        const businessDay = staffMember.business.workingHours.find((bh) => bh.day === dayNum);

        if (hours.isOpen) {
          if (!businessDay || !businessDay.isOpen) {
            res.status(400).json({ error: `לא ניתן להגדיר משמרת ביום ${daysNames[dayNum]} כי העסק סגור.` });
            return;
          }
          const openMin = QueueService.clockToMinutes(String(hours.openTime || ''));
          const closeMin = QueueService.clockToMinutes(String(hours.closeTime || ''), true);
          const bizOpen = QueueService.clockToMinutes(String(businessDay.openTime || ''));
          const bizClose = QueueService.clockToMinutes(String(businessDay.closeTime || ''), true);
          if (Number.isNaN(openMin) || Number.isNaN(closeMin) || Number.isNaN(bizOpen) || Number.isNaN(bizClose) || openMin < bizOpen || closeMin > bizClose) {
            res.status(400).json({
              error: `שעות העובד ביום ${daysNames[dayNum]} (${hours.openTime}-${hours.closeTime}) חורגות משעות העסק (${businessDay.openTime}-${businessDay.closeTime}).`,
            });
            return;
          }
          if (openMin >= closeMin) {
            res.status(400).json({ error: `שעת הסיום חייבת להיות מאוחרת משעת ההתחלה ביום ${daysNames[dayNum]}.` });
            return;
          }
        }
      }

      for (const brk of breaks) {
        const dayNum = Number(brk.day);
        const staffDay = workingHours.find((hours: any) => Number(hours.day) === dayNum);
        if (!staffDay || !staffDay.isOpen) {
          res.status(400).json({ error: `לא ניתן להגדיר הפסקה ביום ${daysNames[dayNum]} שבו העובד אינו עובד.` });
          return;
        }
        const breakStart = QueueService.clockToMinutes(String(brk.startTime || ''));
        const breakEnd = QueueService.clockToMinutes(String(brk.endTime || ''), true);
        const shiftOpen = QueueService.clockToMinutes(String(staffDay.openTime || ''));
        const shiftClose = QueueService.clockToMinutes(String(staffDay.closeTime || ''), true);
        if (Number.isNaN(breakStart) || Number.isNaN(breakEnd) || Number.isNaN(shiftOpen) || Number.isNaN(shiftClose) || breakStart < shiftOpen || breakEnd > shiftClose || breakStart >= breakEnd) {
          res.status(400).json({
            error: `הפסקה (${brk.startTime}-${brk.endTime}) ביום ${daysNames[dayNum]} חייבת להיות בתוך משמרת העובד (${staffDay.openTime}-${staffDay.closeTime}).`,
          });
          return;
        }
      }

      const staffId = staffMember.id;
      await prisma.$transaction(async (tx) => {
        await tx.staffWorkingHours.deleteMany({ where: { staffId } });
        await tx.staffBreak.deleteMany({ where: { staffId } });

        for (const hours of workingHours) {
          await tx.staffWorkingHours.create({
            data: {
              staffId,
              day: Number(hours.day),
              isOpen: Boolean(hours.isOpen),
              openTime: hours.openTime || '09:00',
              closeTime: hours.closeTime || '17:00',
            },
          });
        }

        for (const brk of breaks) {
          await tx.staffBreak.create({
            data: {
              staffId,
              day: Number(brk.day),
              startTime: brk.startTime,
              endTime: brk.endTime,
            },
          });
        }
      });

      AvailabilityCache.invalidate(staffMember.businessId);
      res.status(200).json({ message: 'המשמרות וההפסקות עודכנו והיומן ללקוחות סונכרן.', scheduleRevision: AvailabilityCache.current(staffMember.businessId) });
    } catch (error) {
      next(error);
    }
  }

  // היסטוריית תורים אישית לצפייה בלבד, בלי מחיקה ובלי נתונים כספיים
  public static async getMyHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if ((req as any).user?.role !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }
      await ensureRuntimeColumns();
      const staffProfile = await prisma.staff.findUnique({
        where: { userId },
        include: { business: { select: { id: true, name: true, subscriptionStatus: true } } },
      });
      if (!staffProfile) {
        res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.' });
        return;
      }
      if (StaffAuthController.denyIfBusinessSuspended(res, staffProfile.business?.subscriptionStatus)) return;

      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const monthStart = new Date(startOfToday.getFullYear(), startOfToday.getMonth(), 1);
      const appointments = await prisma.appointment.findMany({
        where: {
          staffId: staffProfile.id,
          businessId: staffProfile.businessId,
          isDeleted: false,
          OR: [
            { status: { in: ['PAID', 'CANCELED', 'NO_SHOW'] } },
            { date: { lt: startOfToday } },
          ],
        },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          walkInName: true,
          client: { select: { name: true } },
          service: { select: { name: true } },
        },
        orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
        take: 300,
      });
      const rows = appointments.map((appointment) => ({
        id: appointment.id,
        date: appointment.date,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        status: appointment.status,
        clientName: appointment.client?.name || appointment.walkInName || 'לקוח מזדמן',
        serviceName: appointment.service?.name || 'שירות',
      }));
      const hidden = await StaffAuthController.hiddenHistoryIds(staffProfile.id);
      const visibleRows = rows.filter((row) => !hidden.ids.has(row.id));
      const trashedRows = rows.filter((row) => hidden.trashIds.has(row.id));
      const viewingTrash = String(req.query.trash || '') === '1';
      const monthRows = visibleRows.filter((row) => new Date(row.date).getTime() >= monthStart.getTime());
      const countStatus = (list: typeof visibleRows, status: string) => list.filter((row) => row.status === status).length;
      res.status(200).json({
        businessName: staffProfile.business?.name || '',
        appointments: viewingTrash ? trashedRows : visibleRows,
        trashCount: trashedRows.length,
        monthlySummary: {
          monthLabel: monthStart.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }),
          total: monthRows.length,
          completed: countStatus(monthRows, 'PAID'),
          canceled: countStatus(monthRows, 'CANCELED'),
          noShow: countStatus(monthRows, 'NO_SHOW'),
        },
      });
    } catch (error) {
      next(error);
    }
  }

  private static async hiddenHistoryIds(staffId: number): Promise<{ ids: Set<number>; trashIds: Set<number> }> {
    const hiddenRows = await prisma.$queryRawUnsafe<Array<{ appointmentId: number; purged: boolean }>>(
      `SELECT "appointmentId", "purged" FROM "StaffHistoryHide" WHERE "staffId" = $1`,
      staffId,
    );
    const ids = new Set(hiddenRows.map((row) => Number(row.appointmentId)));
    const trashIds = new Set(hiddenRows.filter((row) => !row.purged).map((row) => Number(row.appointmentId)));
    return { ids, trashIds };
  }

  private static async findOwnHistoryAppointment(userId: number, appointmentId: number) {
    if ((Number.isNaN(userId) || !userId) || !appointmentId || Number.isNaN(appointmentId)) return null;
    await ensureRuntimeColumns();
    const staffProfile = await prisma.staff.findUnique({
      where: { userId },
      include: { business: { select: { id: true, subscriptionStatus: true } } },
    });
    if (!staffProfile) return { error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.', status: 404 as const };
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const appointment = await prisma.appointment.findFirst({
      where: {
        id: appointmentId,
        staffId: staffProfile.id,
        businessId: staffProfile.businessId,
        isDeleted: false,
        OR: [
          { status: { in: ['PAID', 'CANCELED', 'NO_SHOW'] } },
          { date: { lt: startOfToday } },
        ],
      },
      select: { id: true },
    });
    if (!appointment) return { error: 'הרשומה לא נמצאה בהיסטוריה האישית.', status: 404 as const };
    return { staffId: staffProfile.id, appointmentId: appointment.id, subscriptionStatus: staffProfile.business?.subscriptionStatus };
  }

  // הסתרה מהרשימה האישית בלבד. רשומת התור והחשבונאות של העסק נשארות.
  public static async hideMyHistoryRow(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if ((req as any).user?.role !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }
      const appointmentId = Number(req.params.appointmentId);
      const owned = await StaffAuthController.findOwnHistoryAppointment(userId, appointmentId);
      if (!owned || 'error' in owned) {
        res.status(owned?.status || 404).json({ error: owned?.error || 'הרשומה לא נמצאה בהיסטוריה האישית.' });
        return;
      }
      if (StaffAuthController.denyIfBusinessSuspended(res, owned.subscriptionStatus)) return;
      await prisma.$executeRawUnsafe(
        `INSERT INTO "StaffHistoryHide" ("staffId", "appointmentId", "hiddenAt")
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT ("staffId", "appointmentId") DO NOTHING`,
        owned.staffId,
        owned.appointmentId,
      );
      res.status(200).json({ message: 'הרשומה הועברה לסל המחזור האישי. הרישום של העסק נשמר.' });
    } catch (error) {
      next(error);
    }
  }

  public static async restoreMyHistoryRow(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if ((req as any).user?.role !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }
      const appointmentId = Number(req.params.appointmentId);
      const owned = await StaffAuthController.findOwnHistoryAppointment(userId, appointmentId);
      if (!owned || 'error' in owned) {
        res.status(owned?.status || 404).json({ error: owned?.error || 'הרשומה לא נמצאה בסל המחזור.' });
        return;
      }
      if (StaffAuthController.denyIfBusinessSuspended(res, owned.subscriptionStatus)) return;
      await prisma.$executeRawUnsafe(
        `DELETE FROM "StaffHistoryHide" WHERE "staffId" = $1 AND "appointmentId" = $2`,
        owned.staffId,
        owned.appointmentId,
      );
      res.status(200).json({ message: 'הרשומה שוחזרה להיסטוריה האישית.' });
    } catch (error) {
      next(error);
    }
  }

  public static async emptyMyHistoryTrash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if ((req as any).user?.role !== 'STAFF') {
        res.status(403).json({ error: 'גישה זו מיועדת לאנשי צוות בלבד.' });
        return;
      }
      await ensureRuntimeColumns();
      const staffProfile = await prisma.staff.findUnique({
        where: { userId },
        include: { business: { select: { subscriptionStatus: true } } },
      });
      if (!staffProfile) {
        res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.' });
        return;
      }
      if (StaffAuthController.denyIfBusinessSuspended(res, staffProfile.business?.subscriptionStatus)) return;
      const removed = await prisma.$executeRawUnsafe(
        `UPDATE "StaffHistoryHide" SET "purged" = true WHERE "staffId" = $1 AND "purged" = false`,
        staffProfile.id,
      );
      res.status(200).json({ message: 'סל המחזור האישי רוקן. הרישומים של העסק נשמרו.', removed: Number(removed) || 0 });
    } catch (error) {
      next(error);
    }
  }

  // מחיקת חשבון הכניסה האישי. כרטיס הצוות, התורים והנהלת החשבונות של העסק נשארים.
  public static async deleteMyStaffAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!userId || Number.isNaN(userId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
      if (!user || user.role !== 'STAFF') {
        res.status(403).json({ error: 'מחיקת חשבון זו מיועדת לאנשי צוות בלבד.' });
        return;
      }
      const staff = await prisma.staff.findUnique({ where: { userId }, select: { id: true } });
      await prisma.$transaction(async (tx) => {
        if (staff) {
          await tx.staff.update({ where: { id: staff.id }, data: { userId: null } });
        }
        await tx.user.delete({ where: { id: userId } });
      });
      res.status(200).json({ message: 'חשבון איש הצוות נמחק. הרישומים של העסק נשמרו.' });
    } catch (error) {
      next(error);
    }
  }
}
