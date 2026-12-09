import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';

const statusCache = new Map<number, { at: number; status: string | null }>();
const subscriptionStatus = async (businessId: number): Promise<string | null> => {
  const hit = statusCache.get(businessId);
  if (hit && Date.now() - hit.at < 15000) return hit.status;
  const row = await prisma.business.findUnique({
    where: { id: businessId },
    select: { subscriptionStatus: true },
  });
  const status = row?.subscriptionStatus || null;
  statusCache.set(businessId, { at: Date.now(), status });
  return status;
};

export const checkActiveSubscription = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = (req as any).user;

    if (user && user.role === 'BUSINESS_OWNER') {
      const ownerId = Number(user.userId || user.id);
      const business = await prisma.business.findFirst({
        where: { ownerId },
        select: { subscriptionStatus: true }
      });

      if (business && business.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({
          error: 'חשבון העסק מושעה זמנית. לא ניתן לבצע פעולות ניהול במערכת.'
        });
        return;
      }
    }

    const rawBusinessId = req.params.id || req.body?.businessId || req.query?.businessId;
    if (rawBusinessId && !isNaN(Number(rawBusinessId))) {
      const businessId = Number(rawBusinessId);
      const status = await subscriptionStatus(businessId);

      if (status === 'SUSPENDED') {
        res.status(403).json({
          error: 'עסק זה אינו זמין כרגע לקבלת תורים.'
        });
        return;
      }
    }

    next();
  } catch (error) {
    next(error);
  }
};
