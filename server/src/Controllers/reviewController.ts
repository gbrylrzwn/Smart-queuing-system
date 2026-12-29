import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';

const MAX_COMMENT_LENGTH = 500;

export type BusinessReviewStats = {
  averageRating: number | null;
  totalReviews: number;
};

export async function getReviewStatsByBusinessIds(
  businessIds: number[]
): Promise<Map<number, BusinessReviewStats>> {
  const stats = new Map<number, BusinessReviewStats>();
  const ids = [...new Set(businessIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) return stats;

  const rows = await prisma.review.groupBy({
    by: ['businessId'],
    where: { businessId: { in: ids } },
    _avg: { rating: true },
    _count: { id: true },
  });

  for (const row of rows) {
    const totalReviews = row._count.id;
    stats.set(row.businessId, {
      totalReviews,
      averageRating: totalReviews > 0 ? Number((row._avg.rating || 0).toFixed(1)) : null,
    });
  }

  return stats;
}

export async function attachReviewStats<T extends { id: number }>(
  businesses: T[]
): Promise<Array<T & BusinessReviewStats>> {
  const stats = await getReviewStatsByBusinessIds(businesses.map((business) => business.id));
  return businesses.map((business) => {
    const row = stats.get(business.id);
    return {
      ...business,
      averageRating: row?.averageRating ?? null,
      totalReviews: row?.totalReviews ?? 0,
    };
  });
}

const parseRating = (value: unknown): number | null => {
  const numericRating = Number(value);
  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) return null;
  return numericRating;
};

const parseComment = (value: unknown): string | null => {
  if (value == null) return null;
  const comment = String(value).trim();
  if (!comment) return null;
  return comment.slice(0, MAX_COMMENT_LENGTH);
};

export class ReviewController {
  /**
   * יצירת דירוג לתור שבוצע ושולם של הלקוח המחובר
   * POST /api/reviews
   * POST /api/business/:id/reviews
   */
  public static async createReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const clientId = Number((req as any).user?.id || (req as any).user?.userId);
      const appointmentId = Number(req.body?.appointmentId);
      const numericRating = parseRating(req.body?.rating);
      const comment = parseComment(req.body?.comment);
      const routeBusinessId = Number(req.params.id);

      if (!Number.isInteger(clientId) || clientId <= 0) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
        res.status(400).json({ error: 'יש לבחור תור לדירוג.' });
        return;
      }

      if (numericRating == null) {
        res.status(400).json({ error: 'יש לבחור דירוג תקין בין 1 ל-5 כוכבים.' });
        return;
      }

      const appointment = await prisma.appointment.findUnique({
        where: { id: appointmentId },
        include: { review: true },
      });

      if (!appointment || appointment.clientId !== clientId) {
        res.status(403).json({ error: 'לא נמצא תור תואם לדירוג.' });
        return;
      }

      if (Number.isInteger(routeBusinessId) && routeBusinessId > 0 && appointment.businessId !== routeBusinessId) {
        res.status(403).json({ error: 'לא נמצא תור תואם לדירוג.' });
        return;
      }

      if (appointment.status !== 'PAID') {
        res.status(400).json({ error: 'ניתן לדרג רק תור שבוצע ושולם.' });
        return;
      }

      if (appointment.review) {
        res.status(409).json({ error: 'כבר דירגת את התור הזה.' });
        return;
      }

      try {
        const review = await prisma.review.create({
          data: {
            rating: numericRating,
            comment,
            clientId,
            businessId: appointment.businessId,
            appointmentId: appointment.id,
          },
          include: {
            client: { select: { id: true, name: true } },
          },
        });

        res.status(201).json({ message: 'תודה! הדירוג שלך נשמר בהצלחה.', review });
      } catch (error: any) {
        if (error?.code === 'P2002') {
          res.status(409).json({ error: 'כבר דירגת את התור הזה.' });
          return;
        }
        throw error;
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * שליפת חוות הדעת והציון הממוצע של עסק
   * GET /api/reviews?businessId=
   * GET /api/business/:id/reviews
   */
  public static async getBusinessReviews(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id || req.query.businessId);
      if (!Number.isInteger(businessId) || businessId <= 0) {
        res.status(400).json({ error: 'מזהה עסק לא חוקי.' });
        return;
      }

      const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
      const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit) || 100)));
      const skip = (page - 1) * limit;

      const [aggregate, reviews] = await Promise.all([
        prisma.review.aggregate({
          where: { businessId },
          _avg: { rating: true },
          _count: { id: true },
        }),
        prisma.review.findMany({
          where: { businessId },
          include: {
            client: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
      ]);

      const totalReviews = aggregate._count.id;
      const averageRating = totalReviews > 0 ? Number((aggregate._avg.rating || 0).toFixed(1)) : 0;

      res.status(200).json({
        averageRating,
        totalReviews,
        reviews,
        pagination: {
          page,
          limit,
          total: totalReviews,
          hasMore: skip + reviews.length < totalReviews,
        },
      });
    } catch (error) {
      next(error);
    }
  }
}
