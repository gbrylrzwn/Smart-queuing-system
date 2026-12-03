import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';
import { QueueService } from '../Services/queueService';
import { NotificationService } from '../Services/notificationService';

type DisplayUser = { userId: number; role: string };

type BoardRow = {
  id: number;
  queueTicketNumber: number | null;
  startTime: string;
  endTime: string;
  calledAt: Date | null;
  isWalkIn: boolean;
  walkInName: string | null;
  client: { name: string | null } | null;
  service: { name: string | null } | null;
};

const otpStore = new Map<string, { code: string; expiresAt: number; attempts: number; sentAt: number }>();

const privacyFirstName = (value?: string | null) => {
  const cleaned = String(value || '').replace(/[\u0000-\u001F]/g, '').trim();
  const first = cleaned.split(/\s+/).filter(Boolean)[0] || '';
  return first || 'לקוח';
};

const rawDisplayName = (row: { walkInName?: string | null; client?: { name?: string | null } | null }) =>
  row.walkInName || row.client?.name || '';

const normalizeLocalMobile = (raw: string): string | null => {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00972')) digits = digits.slice(5);
  else if (digits.startsWith('972')) digits = digits.slice(3);
  if (digits.startsWith('5') && digits.length === 9) digits = `0${digits}`;
  if (!/^05\d{8}$/.test(digits)) return null;
  return digits;
};

const phoneLookupValues = (local: string) => {
  const intl = `972${local.slice(1)}`;
  return Array.from(new Set([local, intl, `+${intl}`, local.slice(1)]));
};

const jwtSecret = () => process.env.JWT_SECRET || '';

const readOptionalUser = (req: Request): DisplayUser | null => {
  try {
    const secret = jwtSecret();
    const header = String(req.headers.authorization || '');
    if (!secret || !header.startsWith('Bearer ')) return null;
    const decoded: any = jwt.verify(header.slice(7), secret);
    const userId = Number(decoded?.userId || decoded?.id);
    if (!userId) return null;
    return { userId, role: String(decoded?.role || '') };
  } catch {
    return null;
  }
};

const readDisplayToken = (req: Request, businessId: number): boolean => {
  try {
    const secret = jwtSecret();
    const token = String(req.headers['x-display-access'] || '');
    if (!secret || !token) return false;
    const decoded: any = jwt.verify(token, secret);
    return decoded?.purpose === 'queue-display' && Number(decoded.businessId) === businessId;
  } catch {
    return false;
  }
};

const authorizeDisplay = async (
  req: Request,
  business: { id: number; ownerId: number }
): Promise<boolean> => {
  if (readDisplayToken(req, business.id)) return true;
  const user = readOptionalUser(req);
  if (!user) return false;
  if (user.role === 'BUSINESS_OWNER' && user.userId === business.ownerId) return true;
  if (user.role === 'STAFF') {
    const staff = await prisma.staff.findUnique({
      where: { userId: user.userId },
      select: { businessId: true },
    });
    return staff?.businessId === business.id;
  }
  return false;
};

const signDisplayToken = (businessId: number) => {
  const secret = jwtSecret();
  if (!secret) return '';
  return jwt.sign({ purpose: 'queue-display', businessId }, secret, { expiresIn: '18h' });
};

const signCheckInToken = (payload: { businessId: number; phone: string; userId: number | null; firstName: string }) => {
  const secret = jwtSecret();
  if (!secret) return '';
  return jwt.sign({ purpose: 'kiosk-checkin', ...payload }, secret, { expiresIn: '10m' });
};

const readCheckInToken = (token: string, businessId: number) => {
  try {
    const secret = jwtSecret();
    if (!secret || !token) return null;
    const decoded: any = jwt.verify(token, secret);
    if (decoded?.purpose !== 'kiosk-checkin' || Number(decoded.businessId) !== businessId) return null;
    const phone = normalizeLocalMobile(String(decoded.phone || ''));
    if (!phone) return null;
    return {
      phone,
      userId: decoded.userId ? Number(decoded.userId) : null,
      firstName: privacyFirstName(decoded.firstName),
    };
  } catch {
    return null;
  }
};

const clockMinutes = (value: string, asEnd = false) => QueueService.clockToMinutes(value, asEnd);

const dottedDate = (value: Date) => QueueService.dottedFromIso(QueueService.jerusalemDateKey(value));

const ticketPayload = (input: {
  id: number;
  queueTicketNumber: number | null;
  firstName: string;
  serviceName: string;
  startTime: string;
  date: Date;
  businessName: string;
}) => ({
  id: input.id,
  queueTicketNumber: input.queueTicketNumber,
  firstName: privacyFirstName(input.firstName),
  serviceName: input.serviceName,
  startTime: String(input.startTime || '').slice(0, 5),
  dateLabel: dottedDate(input.date),
  businessName: input.businessName,
});

const loadTodayRows = async (businessId: number) => {
  const clock = QueueService.jerusalemClock();
  const parts = QueueService.parseIsoDate(clock.key);
  if (!parts) return { clock, parts: null, rows: [] as BoardRow[] };
  const from = new Date(Date.now() - 36 * 60 * 60 * 1000);
  const to = new Date(Date.now() + 36 * 60 * 60 * 1000);
  const rows = await prisma.appointment.findMany({
    where: {
      businessId,
      date: { gte: from, lte: to },
      status: { in: ['CONFIRMED', 'PENDING'] },
    },
    include: {
      client: { select: { name: true } },
      service: { select: { name: true } },
    },
    orderBy: [{ startTime: 'asc' }, { queueTicketNumber: 'asc' }],
  });
  const todays = rows.filter((row) => QueueService.jerusalemDateKey(row.date) === clock.key) as BoardRow[];
  return { clock, parts, rows: todays };
};

const sendBusinessSms = async (businessId: number, phone: string, text: string): Promise<'sent' | 'quota' | 'failed' | 'suspended'> => {
  const biz = await prisma.business.findUnique({ where: { id: businessId } });
  if (!biz) return 'failed';
  if (biz.subscriptionStatus === 'SUSPENDED') return 'suspended';
  if (biz.smsUsedThisMonth >= biz.smsQuota) return 'quota';
  const sent = await NotificationService.sendExternalMessage(phone, text);
  if (!sent) return 'failed';
  await prisma.business.update({
    where: { id: businessId },
    data: { smsUsedThisMonth: { increment: 1 } },
  });
  return 'sent';
};

export class QueueAddonController {
  /**
   * אימות קוד בן 4 ספרות לטלוויזיה או לטאבלט.
   * POST /api/queue/display-unlock/:businessId
   */
  public static async unlockDisplay(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const pin = String(req.body?.pin || '').trim();
      if (!businessId || Number.isNaN(businessId) || !/^\d{4}$/.test(pin)) {
        res.status(400).json({ error: 'יש להזין קוד בן 4 ספרות.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true, kioskDisplayPin: true, hasWaitingRoomAddon: true, hasKioskAddon: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasWaitingRoomAddon && !business.hasKioskAddon) {
        res.status(403).json({ error: 'המסכים אינם פעילים לעסק זה.' });
        return;
      }
      const expected = String(business.kioskDisplayPin || '');
      const matches = /^\d{4}$/.test(expected) && crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(expected));
      if (!matches) {
        res.status(403).json({ locked: true, businessName: business.name, error: 'קוד הגישה שגוי.' });
        return;
      }
      const accessToken = signDisplayToken(business.id);
      if (!accessToken) {
        res.status(500).json({ error: 'לא הצלחנו לפתוח את המסך.' });
        return;
      }
      res.status(200).json({ accessToken, businessName: business.name });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מסך המתנה ציבורי לטלוויזיה. קריאה אוטומטית בשעת התור, בלי שם משפחה ובלי טלפון.
   * GET /api/queue/waiting-room/:businessId
   */
  public static async getWaitingRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true, ownerId: true, hasWaitingRoomAddon: true, hasKioskAddon: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasWaitingRoomAddon) {
        res.status(200).json({
          enabled: false,
          locked: false,
          businessName: business.name,
          identificationMode: 'name',
          called: [],
          upcoming: [],
        });
        return;
      }
      if (!(await authorizeDisplay(req, business))) {
        res.status(403).json({
          locked: true,
          enabled: true,
          businessName: business.name,
          error: 'יש להזין קוד גישה בן 4 ספרות.',
        });
        return;
      }

      try {
        await QueueService.autoCallDueAppointments(business.id);
      } catch (callError) {
        console.error('Waiting room auto-call error:', callError);
      }

      const { clock, parts, rows } = await loadTodayRows(business.id);
      const nowMinutes = clock.hour * 60 + clock.minute;
      const ticketMode = Boolean(business.hasKioskAddon);
      if (ticketMode && parts) {
        for (const row of rows) {
          if (row.queueTicketNumber) continue;
          row.queueTicketNumber = await prisma.$transaction(async (tx) => {
            const current = await tx.appointment.findUnique({
              where: { id: row.id },
              select: { queueTicketNumber: true },
            });
            if (current?.queueTicketNumber) return current.queueTicketNumber;
            const queueTicketNumber = await QueueService.nextDailyTicket(tx, business.id, parts.year, parts.month, parts.day);
            await tx.appointment.update({ where: { id: row.id }, data: { queueTicketNumber } });
            return queueTicketNumber;
          });
        }
      }
      const visible = rows.filter((row) => {
        if (row.calledAt) {
          const endMin = clockMinutes(row.endTime, true);
          return Number.isNaN(endMin) || nowMinutes < endMin + 15;
        }
        const endMin = clockMinutes(row.endTime, true);
        return Number.isNaN(endMin) || nowMinutes < endMin;
      });

      const firstNames = visible.map((row) => privacyFirstName(rawDisplayName(row)));
      const nameCounts = new Map<string, number>();
      firstNames.forEach((name) => nameCounts.set(name, (nameCounts.get(name) || 0) + 1));
      const nameTimeCounts = new Map<string, number>();
      visible.forEach((row, index) => {
        const key = `${firstNames[index]}|${String(row.startTime || '').slice(0, 5)}`;
        nameTimeCounts.set(key, (nameTimeCounts.get(key) || 0) + 1);
      });

      const present = visible.map((row, index) => {
        const firstName = firstNames[index];
        const startTime = String(row.startTime || '').slice(0, 5);
        const ticket = row.queueTicketNumber;
        let label = firstName;
        let announceText = `${firstName}, לעמדת השירות`;
        if (ticketMode) {
          label = ticket ? String(ticket) : '—';
          announceText = ticket ? `מספר ${ticket}, לעמדת השירות` : '';
        } else if ((nameCounts.get(firstName) || 0) > 1) {
          const sameSlot = (nameTimeCounts.get(`${firstName}|${startTime}`) || 0) > 1 && ticket;
          label = sameSlot ? `${firstName} (תור ${startTime} · ${ticket})` : `${firstName} (תור ${startTime})`;
          announceText = `${firstName}, תור ${startTime}, לעמדת השירות`;
        }
        return {
          id: row.id,
          queueTicketNumber: ticket,
          label,
          announceText,
          serviceName: row.service?.name || '',
          startTime,
          calledAt: row.calledAt,
        };
      });

      const called = present
        .filter((item) => item.calledAt)
        .sort((a, b) => new Date(b.calledAt as Date).getTime() - new Date(a.calledAt as Date).getTime());
      const upcoming = present
        .filter((item) => !item.calledAt)
        .sort((a, b) => a.startTime.localeCompare(b.startTime) || Number(a.queueTicketNumber || 0) - Number(b.queueTicketNumber || 0));

      res.status(200).json({
        enabled: true,
        locked: false,
        businessName: business.name,
        identificationMode: ticketMode ? 'ticket' : 'name',
        called,
        upcoming,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * רשימת השירותים לעמדת הכניסה, אחרי קוד הגישה.
   * GET /api/queue/kiosk/:businessId
   */
  public static async getKiosk(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          ownerId: true,
          name: true,
          hasKioskAddon: true,
          subscriptionStatus: true,
          services: { select: { id: true, name: true, durationMinutes: true, price: true }, orderBy: { name: 'asc' } },
        },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      const enabled = Boolean(business.hasKioskAddon) && business.subscriptionStatus !== 'SUSPENDED';
      if (!enabled) {
        res.status(200).json({ enabled: false, locked: false, businessName: business.name, services: [] });
        return;
      }
      if (!(await authorizeDisplay(req, business))) {
        res.status(403).json({
          locked: true,
          enabled: true,
          businessName: business.name,
          error: 'יש להזין קוד גישה בן 4 ספרות.',
        });
        return;
      }

      res.status(200).json({
        enabled: true,
        locked: false,
        businessName: business.name,
        services: business.services,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * שליחת קוד אימות בן 4 ספרות לנייד של המבקר.
   * POST /api/queue/kiosk/:businessId/otp
   */
  public static async sendKioskOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const phone = normalizeLocalMobile(String(req.body?.phone || ''));
      if (!businessId || Number.isNaN(businessId) || !phone) {
        res.status(400).json({ error: 'יש להזין מספר נייד ישראלי תקין.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, ownerId: true, name: true, hasKioskAddon: true, subscriptionStatus: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasKioskAddon || business.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({ error: 'עמדת הכניסה אינה פעילה לעסק זה.' });
        return;
      }
      if (!(await authorizeDisplay(req, business))) {
        res.status(403).json({ locked: true, error: 'יש להזין קוד גישה בן 4 ספרות.' });
        return;
      }

      const storeKey = `${business.id}:${phone}`;
      const existing = otpStore.get(storeKey);
      if (existing && Date.now() - existing.sentAt < 30_000) {
        res.status(429).json({ error: 'קוד כבר נשלח. אפשר לבקש קוד חדש בעוד כמה שניות.' });
        return;
      }

      const code = String(crypto.randomInt(0, 10000)).padStart(4, '0');
      const smsText = `קוד האימות לכניסה ל-${business.name} הוא: ${code}. הקוד תקף ל-5 דקות.`;
      const delivery = await sendBusinessSms(business.id, phone, smsText);
      if (delivery === 'quota') {
        res.status(403).json({ error: 'מכסת ההודעות של העסק נוצלה. פנו לצוות הקבלה.' });
        return;
      }
      if (delivery === 'suspended') {
        res.status(403).json({ error: 'עמדת הכניסה אינה פעילה לעסק זה.' });
        return;
      }
      if (delivery !== 'sent') {
        res.status(502).json({ error: 'לא הצלחנו לשלוח קוד אימות. נסו שוב בעוד רגע.' });
        return;
      }

      otpStore.set(storeKey, { code, expiresAt: Date.now() + 5 * 60 * 1000, attempts: 0, sentAt: Date.now() });
      res.status(200).json({ message: 'קוד אימות נשלח לנייד.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * אימות הקוד. תור קיים להיום מסומן כהגעה. בלי תור נפתח בחירת שירות.
   * POST /api/queue/kiosk/:businessId/verify
   */
  public static async verifyKioskOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const phone = normalizeLocalMobile(String(req.body?.phone || ''));
      const code = String(req.body?.code || '').trim();
      if (!businessId || Number.isNaN(businessId) || !phone || !/^\d{4}$/.test(code)) {
        res.status(400).json({ error: 'יש להזין את קוד האימות בן 4 הספרות.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, ownerId: true, name: true, hasKioskAddon: true, subscriptionStatus: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasKioskAddon || business.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({ error: 'עמדת הכניסה אינה פעילה לעסק זה.' });
        return;
      }
      if (!(await authorizeDisplay(req, business))) {
        res.status(403).json({ locked: true, error: 'יש להזין קוד גישה בן 4 ספרות.' });
        return;
      }

      const storeKey = `${business.id}:${phone}`;
      const record = otpStore.get(storeKey);
      if (!record || Date.now() > record.expiresAt) {
        otpStore.delete(storeKey);
        res.status(400).json({ error: 'קוד האימות פג תוקף. בקשו קוד חדש.' });
        return;
      }
      if (record.attempts >= 5) {
        otpStore.delete(storeKey);
        res.status(429).json({ error: 'יותר מדי ניסיונות. בקשו קוד חדש.' });
        return;
      }
      if (record.code !== code) {
        record.attempts += 1;
        res.status(400).json({ error: 'קוד האימות שגוי.' });
        return;
      }
      otpStore.delete(storeKey);

      const user = await prisma.user.findFirst({
        where: { phone: { in: phoneLookupValues(phone) } },
        select: { id: true, name: true },
      });
      const firstName = privacyFirstName(user?.name);

      if (user) {
        const clock = QueueService.jerusalemClock();
        const from = new Date(Date.now() - 36 * 60 * 60 * 1000);
        const to = new Date(Date.now() + 36 * 60 * 60 * 1000);
        const rows = await prisma.appointment.findMany({
          where: {
            businessId: business.id,
            clientId: user.id,
            date: { gte: from, lte: to },
            status: { in: ['CONFIRMED', 'PENDING'] },
          },
          include: { service: { select: { name: true } } },
          orderBy: { startTime: 'asc' },
        });
        const todays = rows.filter((row) => QueueService.jerusalemDateKey(row.date) === clock.key);
        if (todays.length > 0) {
          const nowMinutes = clock.hour * 60 + clock.minute;
          const inProgress = todays.find((row) => {
            const startMin = clockMinutes(row.startTime);
            const endMin = clockMinutes(row.endTime, true);
            return !Number.isNaN(startMin) && !Number.isNaN(endMin) && startMin <= nowMinutes && nowMinutes < endMin;
          });
          const upcoming = todays.find((row) => {
            const startMin = clockMinutes(row.startTime);
            return !Number.isNaN(startMin) && startMin >= nowMinutes;
          });
          const chosen = inProgress || upcoming || todays[todays.length - 1];
          const parts = QueueService.parseIsoDate(clock.key);
          const updated = await prisma.$transaction(async (tx) => {
            let queueTicketNumber = chosen.queueTicketNumber;
            if (!queueTicketNumber && parts) {
              queueTicketNumber = await QueueService.nextDailyTicket(tx, business.id, parts.year, parts.month, parts.day);
            }
            return tx.appointment.update({
              where: { id: chosen.id },
              data: {
                arrivedAt: new Date(),
                status: chosen.status === 'PENDING' ? 'CONFIRMED' : chosen.status,
                ...(queueTicketNumber ? { queueTicketNumber } : {}),
              },
            });
          });

          res.status(200).json({
            mode: 'appointment',
            ticket: ticketPayload({
              id: updated.id,
              queueTicketNumber: updated.queueTicketNumber,
              firstName,
              serviceName: chosen.service?.name || '',
              startTime: updated.startTime,
              date: updated.date,
              businessName: business.name,
            }),
          });
          return;
        }
      }

      const checkInToken = signCheckInToken({
        businessId: business.id,
        phone,
        userId: user?.id || null,
        firstName,
      });
      if (!checkInToken) {
        res.status(500).json({ error: 'לא הצלחנו לאמת את הכניסה.' });
        return;
      }
      res.status(200).json({ mode: 'walkin', checkInToken, firstName });
    } catch (error) {
      next(error);
    }
  }

  /**
   * אורח בלי תור להיום נכנס למשבצת הפנויה המוקדמת ומקבל כרטיס.
   * POST /api/queue/kiosk/:businessId/walk-in
   */
  public static async bookKioskWalkIn(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const serviceId = Number(req.body?.serviceId);
      const session = readCheckInToken(String(req.body?.checkInToken || ''), businessId);
      if (!businessId || Number.isNaN(businessId) || !serviceId || Number.isNaN(serviceId) || !session) {
        res.status(400).json({ error: 'יש לאמת את הנייד ולבחור שירות.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, ownerId: true, name: true, hasKioskAddon: true, subscriptionStatus: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasKioskAddon || business.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({ error: 'עמדת הכניסה אינה פעילה לעסק זה.' });
        return;
      }
      if (!(await authorizeDisplay(req, business))) {
        res.status(403).json({ locked: true, error: 'יש להזין קוד גישה בן 4 ספרות.' });
        return;
      }

      try {
        const booked = await QueueService.bookEarliestWalkIn({
          businessId: business.id,
          serviceId,
          clientId: session.userId,
          firstName: session.firstName,
        });
        res.status(201).json({
          message: 'התור נקבע והכרטיס הונפק.',
          ticket: ticketPayload({
            id: booked.id,
            queueTicketNumber: booked.queueTicketNumber,
            firstName: booked.firstName,
            serviceName: booked.serviceName,
            startTime: booked.startTime,
            date: booked.date,
            businessName: business.name,
          }),
        });
      } catch (bookError: any) {
        if (bookError?.message === 'BUSINESS_CLOSED_TODAY') {
          res.status(409).json({ error: 'העסק סגור היום. אין משבצת פנויה.' });
          return;
        }
        if (bookError?.message === 'NO_SLOT' || bookError?.message === 'SERVICE_NOT_FOUND') {
          res.status(409).json({ error: bookError.message === 'SERVICE_NOT_FOUND' ? 'השירות לא נמצא בעסק זה.' : 'אין משבצת פנויה להיום.' });
          return;
        }
        throw bookError;
      }
    } catch (error) {
      next(error);
    }
  }
}
