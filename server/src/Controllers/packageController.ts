import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';

export class PackageController {
  // שליפת כל תבניות הכרטיסיות של עסק (ציבורי ללקוחות ולבעל העסק)
  public static async getBusinessPackages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.businessId);
      if (!businessId || isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      const packages = await prisma.servicePackage.findMany({
        where: { businessId, isActive: true },
        include: { service: { select: { id: true, name: true, price: true } } },
        orderBy: { createdAt: 'desc' },
      });

      res.status(200).json({ packages });
    } catch (error) {
      next(error);
    }
  }

  // יצירת תבנית כרטיסייה חדשה ע"י בעל העסק בלבד
  public static async createServicePackage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { businessId, serviceId, name, totalSessions, price, validityDays } = req.body;

      const business = await prisma.business.findUnique({ where: { id: Number(businessId) } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין הרשאה ליצור כרטיסייה לעסק זה.' });
        return;
      }

      if (!String(name || '').trim() || Number(totalSessions) < 1 || Number(price) < 0) {
        res.status(400).json({ error: 'יש להזין שם כרטיסייה, כמות טיפולים תקינה ומחיר.' });
        return;
      }

      let verifiedServiceId: number | null = null;
      if (serviceId) {
        const ownedService = await prisma.service.findFirst({
          where: { id: Number(serviceId), businessId: business.id },
          select: { id: true },
        });
        if (!ownedService) {
          res.status(403).json({ error: 'השירות שנבחר אינו שייך לעסק זה.' });
          return;
        }
        verifiedServiceId = ownedService.id;
      }

      const created = await prisma.servicePackage.create({
        data: {
          businessId: business.id,
          serviceId: verifiedServiceId,
          name: String(name).trim(),
          totalSessions: Number(totalSessions),
          price: Number(price),
          validityDays: validityDays && Number(validityDays) > 0 ? Number(validityDays) : null,
        },
        include: { service: { select: { id: true, name: true, price: true } } },
      });

      res.status(201).json({ package: created });
    } catch (error) {
      next(error);
    }
  }

  // מחיקת/השבתת תבנית כרטיסייה ע"י בעל העסק בלבד
  public static async deleteServicePackage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const id = Number(req.params.id);

      const pkg = await prisma.servicePackage.findUnique({
        where: { id },
        include: { business: true },
      });

      if (!pkg || pkg.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין הרשאה למחוק כרטיסייה זו.' });
        return;
      }

      await prisma.servicePackage.update({
        where: { id },
        data: { isActive: false },
      });

      res.status(200).json({ message: 'הכרטיסייה הוסרה בהצלחה.' });
    } catch (error) {
      next(error);
    }
  }

  // שיוך / מכירת כרטיסייה ללקוח ספציפי ע"י בעל העסק מתוך תיק הלקוח
  public static async assignClientPackage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { businessId, clientId, servicePackageId, title, totalSessions, pricePaid, validityDays, serviceId } = req.body;

      const business = await prisma.business.findUnique({ where: { id: Number(businessId) } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אין הרשאה לשייך כרטיסייה בעסק זה.' });
        return;
      }

      const client = await prisma.user.findUnique({ where: { id: Number(clientId) } });
      if (!client) {
        res.status(404).json({ error: 'הלקוח לא נמצא במערכת.' });
        return;
      }

      let finalTitle = String(title || '').trim();
      let finalSessions = Number(totalSessions || 0);
      let finalPrice = Number(pricePaid || 0);
      let finalServiceId: number | null = serviceId ? Number(serviceId) : null;
      let finalValidity: number | null = validityDays && Number(validityDays) > 0 ? Number(validityDays) : null;

      if (servicePackageId) {
        const template = await prisma.servicePackage.findFirst({
          where: { id: Number(servicePackageId), businessId: business.id },
        });
        if (!template) {
          res.status(404).json({ error: 'תבנית הכרטיסייה לא נמצאה בעסק זה.' });
          return;
        }
        finalTitle = template.name;
        finalSessions = template.totalSessions;
        finalPrice = template.price;
        finalServiceId = template.serviceId;
        finalValidity = template.validityDays;
      }

      if (!finalTitle || finalSessions < 1) {
        res.status(400).json({ error: 'נתוני הכרטיסייה אינם תקינים.' });
        return;
      }

      if (finalServiceId && !servicePackageId) {
        const ownedService = await prisma.service.findFirst({
          where: { id: finalServiceId, businessId: business.id },
          select: { id: true },
        });
        if (!ownedService) {
          res.status(403).json({ error: 'השירות שנבחר אינו שייך לעסק זה.' });
          return;
        }
      }

      const expiresAt = finalValidity
        ? new Date(Date.now() + finalValidity * 24 * 60 * 60 * 1000)
        : null;

      const clientPkg = await prisma.clientPackage.create({
        data: {
          clientId: client.id,
          businessId: business.id,
          servicePackageId: servicePackageId ? Number(servicePackageId) : null,
          serviceId: finalServiceId,
          title: finalTitle,
          totalSessions: finalSessions,
          remainingSessions: finalSessions,
          pricePaid: finalPrice,
          expiresAt,
        },
      });

      res.status(201).json({ clientPackage: clientPkg });
    } catch (error) {
      next(error);
    }
  }

  // שליפת הכרטיסיות הפעילות של הלקוח המחובר (כללי או לעסק ספציפי)
  public static async getMyActivePackages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.userId || (req as any).user?.id);
      const businessId = req.query.businessId ? Number(req.query.businessId) : undefined;
      const now = new Date();

      const packages = await prisma.clientPackage.findMany({
        where: {
          clientId,
          ...(businessId ? { businessId } : {}),
          remainingSessions: { gt: 0 },
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        include: {
          business: { select: { id: true, name: true } },
          service: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      });

      res.status(200).json({ packages });
    } catch (error) {
      next(error);
    }
  }
}
