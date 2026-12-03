import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';
import { QueueService } from '../Services/queueService';

const dayWindow = (key: string) => {
  const start = new Date(key);
  start.setHours(0, 0, 0, 0);
  const end = new Date(key);
  end.setHours(23, 59, 59, 999);
  return { start, end };
};

const displayName = (row: { walkInName?: string | null; client?: { name?: string | null } | null }) =>
  row.walkInName || row.client?.name || 'לקוח';

export class QueueAddonController {
  /**
   * מסך המתנה ציבורי לטלוויזיה. נמשך כל 3 שניות בלי חסימה.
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
        select: { id: true, name: true, hasWaitingRoomAddon: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasWaitingRoomAddon) {
        res.status(200).json({ enabled: false, businessName: business.name, nowServing: null, queue: [] });
        return;
      }

      const today = QueueService.jerusalemTodayKey();
      const { start, end } = dayWindow(today);
      const rows = await prisma.appointment.findMany({
        where: {
          businessId: business.id,
          date: { gte: start, lte: end },
          status: { in: ['CONFIRMED', 'PENDING'] },
        },
        include: {
          client: { select: { name: true } },
          service: { select: { name: true } },
        },
        orderBy: [{ queueTicketNumber: 'asc' }, { startTime: 'asc' }],
      });

      const queue = rows.map((row) => ({
        id: row.id,
        queueTicketNumber: row.queueTicketNumber,
        name: displayName(row),
        serviceName: row.service?.name || '',
        startTime: row.startTime,
        status: row.status,
        calledAt: row.calledAt,
        isWalkIn: row.isWalkIn,
      }));
      const nowServing = [...queue]
        .filter((item) => item.calledAt)
        .sort((a, b) => new Date(b.calledAt as Date).getTime() - new Date(a.calledAt as Date).getTime())[0] || null;

      res.status(200).json({
        enabled: true,
        businessName: business.name,
        nowServing,
        queue,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * רשימת השירותים לעמדת הכניסה.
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

      res.status(200).json({
        enabled: Boolean(business.hasKioskAddon) && business.subscriptionStatus !== 'SUSPENDED',
        businessName: business.name,
        services: business.hasKioskAddon ? business.services : [],
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * הנפקת מספר תור מיידית לאורח שנכנס מהעמדה.
   * POST /api/queue/kiosk/:businessId/ticket
   */
  public static async issueKioskTicket(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const serviceId = Number(req.body?.serviceId);
      if (!businessId || Number.isNaN(businessId) || !serviceId || Number.isNaN(serviceId)) {
        res.status(400).json({ error: 'יש לבחור שירות.' });
        return;
      }

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, name: true, hasKioskAddon: true, subscriptionStatus: true },
      });
      if (!business) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (!business.hasKioskAddon || business.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({ error: 'עמדת הכניסה אינה פעילה לעסק זה.' });
        return;
      }

      const service = await prisma.service.findFirst({
        where: { id: serviceId, businessId: business.id },
      });
      if (!service) {
        res.status(404).json({ error: 'השירות לא נמצא בעסק זה.' });
        return;
      }

      const clock = QueueService.jerusalemClock();
      const parts = QueueService.parseIsoDate(clock.key);
      if (!parts) {
        res.status(500).json({ error: 'לא הצלחנו לקבוע את תאריך היום.' });
        return;
      }

      const date = new Date(parts.year, parts.month - 1, parts.day);
      date.setHours(0, 0, 0, 0);
      const startTime = `${String(clock.hour).padStart(2, '0')}:${String(clock.minute).padStart(2, '0')}`;
      const endTotal = clock.hour * 60 + clock.minute + Math.max(1, service.durationMinutes || 15);
      const endTime = endTotal >= 1440
        ? '23:59'
        : `${String(Math.floor(endTotal / 60)).padStart(2, '0')}:${String(endTotal % 60).padStart(2, '0')}`;
      const walkInName = String(req.body?.visitorName || '').replace(/[\u0000-\u001F]/g, '').trim().slice(0, 40) || 'לקוח מזדמן';

      const created = await prisma.$transaction(async (tx) => {
        const queueTicketNumber = await QueueService.nextDailyTicket(tx, business.id, parts.year, parts.month, parts.day);
        return tx.appointment.create({
          data: {
            businessId: business.id,
            serviceId: service.id,
            date,
            startTime,
            endTime,
            status: 'CONFIRMED',
            isWalkIn: true,
            walkInName,
            queueTicketNumber,
          },
        });
      });

      res.status(201).json({
        message: 'המספר נכנס לתור.',
        ticket: {
          id: created.id,
          queueTicketNumber: created.queueTicketNumber,
          name: created.walkInName,
          serviceName: service.name,
          startTime: created.startTime,
          businessName: business.name,
        },
      });
    } catch (error) {
      next(error);
    }
  }
}
