import prisma from '../Config/db';
import { NotificationService } from './notificationService';

export async function maybeSendSms80PercentAlert(businessId: number): Promise<void> {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    include: { owner: { select: { id: true, name: true, email: true, phone: true } } },
  });
  if (!business) return;
  const quota = Math.max(Number(business.smsQuota || 0), Number(business.paidMonthlySmsQuota || 0));
  if (quota <= 0) return;
  const used = Number(business.smsUsedThisMonth || 0);
  if (used / quota < 0.8) return;
  if (business.sms80PercentAlertSent) return;

  const claimed = await prisma.business.updateMany({
    where: { id: businessId, sms80PercentAlertSent: false },
    data: { sms80PercentAlertSent: true },
  });
  if (claimed.count === 0) return;

  const remaining = Math.max(0, quota - used);
  const percent = Math.min(100, Math.round((used / quota) * 100));
  const title = 'ניצלתם 80% ממכסת ה-SMS';
  const message = `שלום ${business.owner?.name || ''}, העסק "${business.name}" ניצל ${used} מתוך ${quota} הודעות SMS (${percent}%). נותרו ${remaining} הודעות. מומלץ לטעון חבילת SMS חדשה בעמוד המנוי כדי שהתזכורות ללקוחות לא ייעצרו.`;

  await NotificationService.notifyUser({
    userId: business.ownerId,
    title,
    message,
    type: 'INFO',
    email: business.owner?.email,
    skipExternal: true,
  });
  if (business.owner?.email) {
    await NotificationService.sendUserEmail(business.owner.email, title, message);
  }
}
