import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';
import { emailDigitalReceipt, serializeReceipt } from '../Services/digitalReceiptService';

const canViewReceipt = async (req: Request, receipt: { businessId: number; viewToken: string }) => {
  const token = String(req.query.token || req.body?.token || '').trim();
  if (token && token === receipt.viewToken) return true;
  const userId = Number((req as any).user?.userId || (req as any).user?.id);
  const role = String((req as any).user?.role || '');
  if (!userId) return false;
  if (role === 'SUPER_ADMIN') return true;
  if (role !== 'BUSINESS_OWNER') return false;
  const business = await prisma.business.findFirst({
    where: { id: receipt.businessId, ownerId: userId },
    select: { id: true },
  });
  return Boolean(business);
};

export class ReceiptController {
  public static async getReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receiptNumber = String(req.params.receiptNumber || '').trim();
      const receipt = await prisma.digitalReceipt.findUnique({
        where: { receiptNumber },
        include: { business: { select: { subscriptionPaidUntil: true, ownerId: true } } },
      });
      if (!receipt) {
        res.status(404).json({ error: 'הקבלה לא נמצאה.' });
        return;
      }
      const allowed = await canViewReceipt(req, receipt);
      if (!allowed) {
        res.status(403).json({ error: 'אין הרשאה לצפות בקבלה זו.' });
        return;
      }
      if (String(req.query.format || '') === 'html') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(200).send(receipt.htmlSnapshot);
        return;
      }
      res.status(200).json({ receipt: serializeReceipt(receipt, receipt.business) });
    } catch (error) {
      next(error);
    }
  }

  public static async downloadReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receiptNumber = String(req.params.receiptNumber || '').trim();
      const receipt = await prisma.digitalReceipt.findUnique({ where: { receiptNumber } });
      if (!receipt) {
        res.status(404).json({ error: 'הקבלה לא נמצאה.' });
        return;
      }
      const allowed = await canViewReceipt(req, receipt);
      if (!allowed) {
        res.status(403).json({ error: 'אין הרשאה להוריד קבלה זו.' });
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="receipt-${receipt.receiptNumber}.html"`);
      res.status(200).send(receipt.htmlSnapshot);
    } catch (error) {
      next(error);
    }
  }

  public static async resendEmail(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const receiptNumber = String(req.params.receiptNumber || '').trim();
      const receipt = await prisma.digitalReceipt.findUnique({ where: { receiptNumber } });
      if (!receipt) {
        res.status(404).json({ error: 'הקבלה לא נמצאה.' });
        return;
      }
      const allowed = await canViewReceipt(req, receipt);
      if (!allowed) {
        res.status(403).json({ error: 'אין הרשאה לשלוח קבלה זו.' });
        return;
      }
      const sent = await emailDigitalReceipt(receipt);
      res.status(200).json({
        message: sent ? 'הקבלה נשלחה מחדש לאימייל של בעל העסק.' : 'הקבלה מוכנה, אך שליחת האימייל לא הושלמה. אפשר לשתף בוואטסאפ.',
        sent,
      });
    } catch (error) {
      next(error);
    }
  }
}
