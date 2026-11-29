import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import prisma from '../Config/db';

export class StaffAuthController {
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
    } catch (error) {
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
          business: { select: { id: true, name: true, address: true, category: true } },
          services: { select: { id: true, name: true, durationMinutes: true } },
          workingHours: true,
          breaks: true,
        },
      });

      if (!staffProfile) {
        res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא או שגישתו הוסרה.' });
        return;
      }

      const appointments = await prisma.appointment.findMany({
        where: {
          businessId: staffProfile.businessId,
          staffId: staffProfile.id,
        },
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          clientConfirmed: true,
          client: { select: { id: true, name: true, phone: true } },
          service: { select: { id: true, name: true, durationMinutes: true } },
          clientPackage: { select: { id: true, title: true } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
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
      const { status } = req.body;

      if (!['CONFIRMED', 'COMPLETED'].includes(status)) {
        res.status(400).json({ error: 'סטטוס לא מורשה לעדכון ע"י איש צוות.' });
        return;
      }

      const staffProfile = await prisma.staff.findUnique({ where: { userId } });
      if (!staffProfile) {
        res.status(403).json({ error: 'פרופיל עובד לא נמצא.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId } });
      if (!appointment || appointment.staffId !== staffProfile.id || appointment.businessId !== staffProfile.businessId) {
        res.status(403).json({ error: 'אין הרשאה לעדכן תור זה.' });
        return;
      }

      const updated = await prisma.appointment.update({
        where: { id: appointmentId },
        data: { status },
      });

      res.status(200).json({ appointment: updated });
    } catch (error) {
      next(error);
    }
  }
}
