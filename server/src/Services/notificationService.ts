import crypto from 'crypto';
import nodemailer from 'nodemailer';
import prisma from '../Config/db';

export class NotificationService {
  /**
   * שליחת הודעת SMS אמיתית לסמארטפון של הלקוח ומחזירה true רק אם הספק אישר שליחה
   */
  private static verifyIsraeliProviderResponse(rawBody: string): boolean {
    const trimmed = rawBody.trim();
    if (!trimmed) return false;
    try {
      const json = JSON.parse(trimmed);
      if (json.status !== undefined && Number(json.status) !== 0 && Number(json.status) !== 200 && json.status !== 'ok' && json.status !== 'success') return false;
      if (json.error || json.err || json.success === false) return false;
      return true;
    } catch {
      const lower = trimmed.toLowerCase();
      if (lower.includes('<status>-') || lower.includes('error') || lower.includes('invalid')) return false;
      return true;
    }
  }
  //שליחת הודעה חיצונית
  public static async sendExternalMessage(phone: string, text: string): Promise<boolean> {
    if (!phone || !text.trim()) return false;

    // SMS4FREE מקבל 05X, 9725X ו-+9725X, ומנרמל בעצמו לפורמט מקומי.
    // 9725XXXXXXXX הופך ל-05XXXXXXXX. אם כבר יש 0 אחרי 972 (97205…) אסור להוסיף 0 נוסף — אחרת יוצא 005… והספק דוחה את הנמען.
    let localPhone = phone.replace(/[^0-9]/g, '');
    if (localPhone.startsWith('00972')) {
      localPhone = localPhone.slice(2);
    }
    if (localPhone.startsWith('972')) {
      localPhone = localPhone.slice(3);
    }
    if (!localPhone.startsWith('0') && localPhone.startsWith('5') && localPhone.length === 9) {
      localPhone = `0${localPhone}`;
    }
    if (localPhone.length < 9) return false;
    const senderName = process.env.SMS4FREE_SENDER || process.env.SMS_SENDER_NAME || 'SmartQueue';

    const apiKey = process.env.SMS4FREE_API_KEY;
    const apiUser = process.env.SMS4FREE_USER;
    const apiPass = process.env.SMS4FREE_PASS;

    if (!apiKey || !apiUser || !apiPass) {
      console.warn(`⚠️ [SMS לא נשלח אל ${localPhone}]: חסרים משתני סביבה של SMS4FREE.`);
      return false;
    }

    try {
      const endpoint = ['https:/', 'api.sms4free.co.il', 'ApiSMS', 'v2', 'SendSMS'].join('/');
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: apiKey,
          user: apiUser,
          pass: apiPass,
          sender: senderName,
          recipient: localPhone,
          msg: text,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const data: any = await resp.json().catch(() => null);
      if (resp.ok && Number(data?.status) > 0) {
        console.log(`✅ [SMS4FREE נשלח בהצלחה אל ${localPhone} | נמענים: ${data.status}]`);
        return true;
      }

      console.error(`❌ שגיאת SMS4FREE (קוד ${data?.status ?? resp.status}):`, data?.message || resp.statusText);
      return false;
    } catch (err) {
      console.error('❌ שגיאת תקשורת מול SMS4FREE:', err);
      return false;
    }
  }


  private static async sendEmailMessage(toEmail: string, subject: string, text: string): Promise<boolean> {
    if (!toEmail) return false;

    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;

    if (!smtpHost || !smtpUser || !smtpPass) {
      console.log(`📧 [הדמיית אימייל אל ${toEmail}] | נושא: ${subject}\n   תוכן: ${text}`);
      return false;
    }

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      await transporter.sendMail({
        from: `"SmartQueue" <${smtpUser}>`,
        to: toEmail,
        subject,
        text,
      });
      console.log(`✅ [אימייל נשלח בהצלחה אל ${toEmail}]`);
      return true;
    } catch (err) {
      console.error('❌ שגיאה בשליחת אימייל:', err);
      return false;
    }
  }

  /** שליחת אימייל ישירה (למשל קוד אימות). true רק כשההודעה נמסרה בפועל. */
  public static async sendUserEmail(toEmail: string, subject: string, text: string): Promise<boolean> {
    return this.sendEmailMessage(toEmail, subject, text);
  }
  public static async notifyUser(params: {
    userId: number;
    businessId?: number | null;
    phone?: string | null;
    email?: string | null;
    title: string;
    message: string;
    type?: 'BOOKING' | 'CANCEL' | 'REMINDER' | 'WAITLIST' | 'INFO';
    skipExternal?: boolean;
  }): Promise<void> {
    try {
      const { userId, businessId, phone, email, title, message, type = 'INFO', skipExternal = false } = params;

      console.log(`\n🔔 [התראה חדשה למשתמש #${userId} | טלפון: ${phone || 'ללא'}]\n   כותרת: ${title}\n   תוכן: ${message}\n`);

      await prisma.notification.create({
        data: { userId, title, message, type },
      });

      let targetEmail = email;
      if (!targetEmail) {
        const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
        targetEmail = u?.email || null;
      }
      if (targetEmail && targetEmail.endsWith('@manual.smartqueue.local')) {
        targetEmail = null;
      }
      if (targetEmail && !skipExternal) {
        await this.sendEmailMessage(targetEmail, title, message);
      }

      if (!phone || skipExternal) return;

      if (businessId) {
        const biz = await prisma.business.findUnique({ where: { id: businessId } });
        if (!biz) return;

        if (biz.subscriptionStatus === 'SUSPENDED') {
          console.log(`⛔ [SMS נחסם]: המנוי של עסק #${businessId} מושעה.`);
          return;
        }

        if (biz.smsUsedThisMonth >= biz.smsQuota) {
          console.log(`⚠️ [מכסת SMS מוצתה]: עסק #${businessId} ניצל ${biz.smsUsedThisMonth}/${biz.smsQuota} הודעות החודש.`);
          return;
        }

        const sent = await this.sendExternalMessage(phone, `${title}\n${message}`);
        if (sent) {
          await prisma.business.update({
            where: { id: businessId },
            data: { smsUsedThisMonth: { increment: 1 } },
          });
        }
      } else {
        await this.sendExternalMessage(phone, `${title}\n${message}`);
      }
    } catch (err) {
      console.error('NotificationService.notifyUser error:', err);
    }
  }
  /**
   * מוחק התראות ותזכורות שמועד התור שלהן כבר עבר.
   * הודעה בלי תאריך/שעת תור נשארת — לא מוחקים התראות כלליות.
   */
  public static async purgeExpiredNotifications(userId?: number): Promise<number> {
    const rows = await prisma.notification.findMany({
      where: userId ? { userId } : {},
      select: { id: true, title: true, message: true },
    });

    const now = new Date();
    const expiredIds = rows
      .filter((row) => NotificationService.isNotificationExpired(row.title, row.message, now))
      .map((row) => row.id);

    if (expiredIds.length === 0) return 0;

    await prisma.notification.deleteMany({
      where: { id: { in: expiredIds } },
    });

    return expiredIds.length;
  }

  public static isNotificationExpired(title: string, message: string, now: Date = new Date()): boolean {
    const when = NotificationService.appointmentMomentFromText(title, message, now);
    if (!when) return false;
    return when.getTime() <= now.getTime();
  }

  private static appointmentMomentFromText(title: string, message: string, now: Date): Date | null {
    const text = `${title || ''} ${message || ''}`.replace(/[\u200e\u200f]/g, '');
    const timeMatch = text.match(/בשעה\s*(\d{1,2}):(\d{2})/);
    const dateMatch = text.match(/(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);

    let year: number;
    let month: number;
    let day: number;

    if (dateMatch) {
      day = Number(dateMatch[1]);
      month = Number(dateMatch[2]) - 1;
      const rawYear = dateMatch[3];
      year = rawYear.length === 2 ? 2000 + Number(rawYear) : Number(rawYear);
    } else if (timeMatch && text.includes('היום')) {
      year = now.getFullYear();
      month = now.getMonth();
      day = now.getDate();
    } else {
      return null;
    }

    if (month < 0 || month > 11 || day < 1 || day > 31) return null;

    const hour = timeMatch ? Number(timeMatch[1]) : 23;
    const minute = timeMatch ? Number(timeMatch[2]) : 59;
    if (hour > 23 || minute > 59) return null;

    const moment = new Date(year, month, day, hour, minute, timeMatch ? 0 : 59, timeMatch ? 0 : 999);
    if (
      Number.isNaN(moment.getTime()) ||
      moment.getFullYear() !== year ||
      moment.getMonth() !== month ||
      moment.getDate() !== day
    ) {
      return null;
    }

    return moment;
  }

  public static startReminderScheduler(): void {
    const clientBaseUrl = (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

    const runCheck = async () => {
      try {
        await this.purgeExpiredNotifications();
        try {
          const { WaitlistService } = await import('./waitlistService');
          await WaitlistService.processAll();
        } catch (waitlistError) {
          console.error('Waitlist processor error:', waitlistError);
        }
        const now = new Date();
        const todayStart = new Date(now);
        todayStart.setHours(0, 0, 0, 0);

        const twoDaysAhead = new Date(todayStart);
        twoDaysAhead.setDate(twoDaysAhead.getDate() + 2);

        const upcomingApps = await prisma.appointment.findMany({
          where: {
            status: 'CONFIRMED',
            date: { gte: todayStart, lte: twoDaysAhead },
            OR: [{ reminder24hSent: false }, { reminder2hSent: false }],
          },
          include: { client: true, business: true, service: true },
        });

        for (const app of upcomingApps) {
          const appDate = new Date(app.date);
          const [h, m] = app.startTime.split(':').map(Number);
          appDate.setHours(h, m, 0, 0);

          const diffHours = (appDate.getTime() - now.getTime()) / (1000 * 60 * 60);
          if (diffHours <= 0) continue;

          const staffText = app.staffName ? ` אצל ${app.staffName}` : '';
          const dateLabel = `${String(appDate.getDate()).padStart(2, '0')}.${String(appDate.getMonth() + 1).padStart(2, '0')}.${appDate.getFullYear()}`;
          const configuredLead = Number(app.business.reminderLeadHours);
          const leadHours = [1, 2, 3, 24].includes(configuredLead) ? configuredLead : 2;
          const alreadySent = leadHours >= 24 ? app.reminder24hSent : app.reminder2hSent;
          const slackHours = leadHours >= 24 ? 1 : 0.5;
          if (alreadySent || diffHours > leadHours + slackHours) continue;

          const token = app.confirmToken || crypto.randomBytes(24).toString('hex');
          const confirmLink = `${clientBaseUrl}/confirm-appointment/${token}`;
          const leadText = leadHours >= 24 ? 'ליום המחר' : leadHours === 1 ? 'לשעה הקרובה' : `לעוד כ-${leadHours} שעות`;

          await this.notifyUser({
            userId: app.clientId,
            businessId: app.businessId,
            phone: app.client?.phone,
            email: app.client?.email,
            title: `⏰ תזכורת לתור ${leadText}`,
            message: `שלום ${app.client?.name}, תזכורת לתור שלך ב-${app.business.name}${staffText} בתאריך ${dateLabel} בשעה ${app.startTime} (${app.service.name}).\nלאישור הגעה מהיר בלחיצה: ${confirmLink}`,
            type: 'REMINDER',
          });

          if (!app.business.muteNotifications) {
            await this.notifyUser({
              userId: app.business.ownerId,
              businessId: app.businessId,
              title: '⏰ תזכורת נשלחה ללקוח',
              message: `נשלחה תזכורת אל ${app.client?.name || 'הלקוח'} לתור ב-${app.business.name} בתאריך ${dateLabel} בשעה ${app.startTime}.`,
              type: 'REMINDER',
              skipExternal: true,
            });
          }

          await prisma.appointment.update({
            where: { id: app.id },
            data: {
              reminder24hSent: true,
              reminder2hSent: true,
              confirmToken: token,
            },
          });
        }
      } catch (err) {
        console.error('ReminderScheduler error:', err);
      }
    };

    setTimeout(runCheck, 10 * 1000);
    setInterval(runCheck, 10 * 60 * 1000);
  }
}
