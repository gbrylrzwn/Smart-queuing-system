import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';

export class CrmController {
  /**
   * שליפת תיק לקוח דיגיטלי מלא (פרטים, היסטוריית ביקורים, הערות מטפל וטפסים חתומים)
   * GET /api/crm/business/:businessId/client/:clientId
   */
  public static async getClientFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      const clientId = Number(req.params.clientId);
      const userId = Number((req as any).user?.userId || (req as any).user?.id);

      const business = await prisma.business.findUnique({
        where: { id: businessId },
        select: { id: true, ownerId: true },
      });
      if (!business || business.ownerId !== userId) {
        res.status(403).json({ error: 'אין לך הרשאה לצפות בתיק לקוח של עסק זה.' });
        return;
      }

      const [client, appointments, notes, forms, clientPackages, servicePackages] = await Promise.all([
        prisma.user.findUnique({
          where: { id: clientId },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            createdAt: true,
            reliabilityScore: true,
            noShowCount: true,
          },
        }),
        prisma.appointment.findMany({
          where: { businessId, clientId },
          select: {
            id: true,
            date: true,
            startTime: true,
            endTime: true,
            status: true,
            staffName: true,
            isUnpaid: true,
            clientPackageId: true,
            service: { select: { id: true, name: true, price: true, durationMinutes: true } },
            staff: { select: { id: true, name: true } },
            clientPackage: { select: { id: true, title: true, remainingSessions: true, totalSessions: true } },
          },
          orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
          take: 200,
        }),
        prisma.clientNote.findMany({
          where: { businessId, clientId },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.signedForm.findMany({
          where: { businessId, clientId },
          orderBy: { signedAt: 'desc' },
          take: 100,
        }),
        prisma.clientPackage.findMany({
          where: { businessId, clientId },
          include: { service: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.servicePackage.findMany({
          where: { businessId, isActive: true },
          include: { service: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const belongsToBusiness =
        appointments.length > 0 ||
        notes.length > 0 ||
        forms.length > 0 ||
        clientPackages.length > 0;

      if (!client || !belongsToBusiness) {
        res.status(404).json({ error: 'הלקוח אינו לקוח של העסק הזה.' });
        return;
      }

      const paidRevenue = appointments.reduce((sum, appointment) => {
        if (appointment.status !== 'PAID' || appointment.clientPackageId) return sum;
        return sum + Number(appointment.service?.price || 0);
      }, 0);

      res.status(200).json({
        client,
        appointments,
        notes,
        forms,
        clientPackages,
        servicePackages,
        paidRevenue,
      });
    } catch (error) {
      next(error);
    }
  }


  /**
   * הוספת הערת מטפל פרטית לתיק הלקוח
   * POST /api/crm/notes
   */
  public static async addClientNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const { businessId, clientId, content } = req.body;

      if (!businessId || !clientId || !content?.trim()) {
        res.status(400).json({ error: 'יש להזין תוכן להערה.' });
        return;
      }

      const business = await prisma.business.findUnique({ where: { id: Number(businessId) } });
      if (!business || business.ownerId !== userId) {
        res.status(403).json({ error: 'אין לך הרשאה להוסיף הערה לעסק זה.' });
        return;
      }

      const note = await prisma.clientNote.create({
        data: {
          businessId: Number(businessId),
          clientId: Number(clientId),
          content: content.trim(),
        },
      });

      res.status(201).json({ message: 'ההערה נשמרה בתיק הלקוח.', note });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מחיקת הערת מטפל
   * DELETE /api/crm/notes/:id
   */
  public static async deleteClientNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const noteId = Number(req.params.id);

      const note = await prisma.clientNote.findUnique({
        where: { id: noteId },
        select: { id: true, business: { select: { ownerId: true } } },
      });

      if (!note || note.business.ownerId !== userId) {
        res.status(403).json({ error: 'אין הרשאה למחוק הערה זו.' });
        return;
      }

      await prisma.clientNote.delete({ where: { id: noteId } });
      res.status(200).json({ message: 'ההערה נמחקה.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * שליחת הצהרת בריאות וטופס חתום דיגיטלית ע"י הלקוח
   * POST /api/crm/forms
   */
  public static async submitSignedForm(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = (req as any).user?.id;
      const { businessId, formTitle, answersJson, signatureDataUrl } = req.body;

      if (!businessId || !signatureDataUrl) {
        res.status(400).json({ error: 'חסרה חתימה דיגיטלית או פרטי עסק.' });
        return;
      }

      const form = await prisma.signedForm.create({
        data: {
          businessId: Number(businessId),
          clientId: Number(clientId),
          formTitle: formTitle || 'הצהרת בריאות והסכמה לטיפול',
          answersJson: typeof answersJson === 'string' ? answersJson : JSON.stringify(answersJson || {}),
          signatureDataUrl,
        },
      });

      res.status(201).json({ message: 'הצהרת הבריאות החתומה נשמרה בהצלחה בתיקך האישי!', form });
    } catch (error) {
      next(error);
    }
  }
}
