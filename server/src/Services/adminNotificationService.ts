import prisma from '../Config/db';
import { NotificationService } from './notificationService';

export type AdminNotificationType = 'SMS_DEMAND' | 'PAYMENT' | 'REGISTRATION' | 'SUPPORT' | 'INFO';

export function resolveAdminNotificationLink(notification: {
  type?: string | null;
  title?: string | null;
  message?: string | null;
  link?: string | null;
}): string {
  const stored = String(notification.link || '').trim();
  if (stored.startsWith('/admin')) return stored;

  const type = String(notification.type || '').toUpperCase();
  if (type === 'SMS_DEMAND') return '/admin?tab=links';
  if (type === 'PAYMENT') return '/admin/billing';
  if (type === 'REGISTRATION') return '/admin';
  if (type === 'SUPPORT') return '/admin?tab=support';

  const text = `${notification.title || ''} ${notification.message || ''}`;
  if (/ביקוש|מלאי SMS|מאגר המרכזי|חבילת SMS/.test(text)) return '/admin?tab=links';
  if (/פנייה|תמיכה/.test(text)) return '/admin?tab=support';
  if (/תשלום|עסקה|מנוי|נסלק/.test(text)) return '/admin/billing';
  if (/הרשמת עסק|עסק חדש/.test(text)) return '/admin';
  return '/admin';
}

export async function notifySuperAdmins(params: {
  title: string;
  message: string;
  type: AdminNotificationType;
  link: string;
  skipExternal?: boolean;
  sendSms?: boolean;
  dedupeMinutes?: number;
}): Promise<void> {
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'SUPER_ADMIN' },
      select: { id: true, email: true, secondaryEmail: true, phone: true, secondaryPhone: true },
    });
    if (admins.length === 0) return;

    const dedupeMinutes = params.dedupeMinutes ?? 10;
    const since = new Date(Date.now() - Math.max(1, dedupeMinutes) * 60 * 1000);
    const skipExternal = params.skipExternal !== false;
    const sendSms = Boolean(params.sendSms) && !skipExternal;

    await Promise.all(
      admins.map(async (admin) => {
        const duplicate = await prisma.notification.findFirst({
          where: {
            userId: admin.id,
            type: params.type,
            title: params.title,
            message: params.message,
            createdAt: { gte: since },
          },
          select: { id: true },
        });
        if (duplicate) return;

        await NotificationService.notifyUser({
          userId: admin.id,
          title: params.title,
          message: params.message,
          type: params.type,
          link: params.link,
          skipExternal,
          email: skipExternal ? undefined : admin.secondaryEmail || admin.email,
          phone: sendSms ? admin.secondaryPhone || admin.phone : undefined,
        });
      }),
    );
  } catch (error) {
    console.error('notifySuperAdmins error:', error);
  }
}

export async function listAdminNotifications(userId: number) {
  const notifications = await prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });

  const mapped = notifications.map((notification) => ({
    ...notification,
    link: resolveAdminNotificationLink(notification),
  }));

  return {
    notifications: mapped,
    unreadCount: mapped.filter((notification) => !notification.isRead).length,
  };
}

export async function markAdminNotificationRead(userId: number, notificationId: number) {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true },
  });
  if (!existing) return false;

  await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true },
  });
  return true;
}

export async function markAllAdminNotificationsRead(userId: number) {
  await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
}
