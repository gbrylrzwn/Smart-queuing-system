import crypto from 'crypto';
import nodemailer from 'nodemailer';
import prisma from '../Config/db';
import { QueueService } from './queueService';

type NoticeSchedule = {
  id: number;
  name: string;
  owned?: boolean;
  workingHours: Array<{ day: number; isOpen: boolean; openTime: string; closeTime: string }>;
};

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
    type?: 'BOOKING' | 'CANCEL' | 'REMINDER' | 'WAITLIST' | 'INFO' | 'SUPPORT';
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
      if (targetEmail && /@([a-z0-9-]+\.)*smartqueue\.local$/i.test(targetEmail)) {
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
   * הודעה עם תאריך בלי שעת תור (למשל רשימת המתנה) פגה בשעת סגירת העסק באותו יום לפי Asia/Jerusalem,
   * או בסוף היום אם העסק סגור. הודעה בלי תאריך נשארת.
   */
  public static async purgeExpiredNotifications(userId?: number): Promise<number> {
    const rows = await prisma.notification.findMany({
      where: userId ? { userId } : {},
      select: { id: true, userId: true, title: true, message: true, type: true, createdAt: true },
    });

    const now = new Date();
    const expired = new Set<number>();
    const scheduleMap = await NotificationService.businessesForNoticeExpiry(
      Array.from(new Set(rows.map((row) => row.userId)))
    );

    for (const row of rows) {
      const when = NotificationService.appointmentMomentFromText(
        row.title,
        row.message,
        now,
        scheduleMap.get(row.userId) || []
      );
      if (when && when.getTime() <= now.getTime()) {
        expired.add(row.id);
        continue;
      }
      if (!when && row.type === 'REMINDER') {
        const created = new Date(row.createdAt).getTime();
        if (Number.isFinite(created) && now.getTime() - created > 4 * 60 * 60 * 1000) {
          expired.add(row.id);
        }
      }
    }

    const since = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000);
    const appointments = await prisma.appointment.findMany({
      where: {
        date: { gte: since },
        ...(userId
          ? { OR: [{ clientId: userId }, { business: { ownerId: userId } }] }
          : {}),
      },
      select: {
        date: true,
        startTime: true,
        endTime: true,
        clientId: true,
        business: { select: { ownerId: true } },
      },
    });

    const needles: Array<{ userIds: number[]; dates: string[]; times: string[] }> = [];
    for (const app of appointments) {
      const key = QueueService.jerusalemDateKey(new Date(app.date));
      const parts = QueueService.parseIsoDate(key);
      if (!parts) continue;
      const [startHour, startMinute] = String(app.startTime || '00:00').split(':').map(Number);
      const [endHour, endMinute] = String(app.endTime || app.startTime || '23:59').split(':').map(Number);
      const startAt = QueueService.zonedWallTime(parts.year, parts.month, parts.day, startHour || 0, startMinute || 0);
      const endAt = QueueService.zonedWallTime(parts.year, parts.month, parts.day, endHour || 0, endMinute || 0);
      if (startAt.getTime() > now.getTime() && endAt.getTime() > now.getTime()) continue;
      const day = parts.day;
      const month = parts.month;
      const year = parts.year;
      const clock = (hour: number, minute: number) => [
        `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        `${hour}:${String(minute).padStart(2, '0')}`,
      ];
      needles.push({
        userIds: [app.clientId, app.business.ownerId].filter((id): id is number => typeof id === 'number'),
        dates: [
          `${day}.${month}.${year}`,
          `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${year}`,
          `${day}/${month}/${year}`,
          `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
        ],
        times: Array.from(new Set([
          ...clock(startHour || 0, startMinute || 0),
          ...clock(endHour || 0, endMinute || 0),
          String(app.startTime || ''),
          String(app.endTime || ''),
        ])),
      });
    }

    for (const row of rows) {
      if (expired.has(row.id)) continue;
      const text = `${row.title || ''} ${row.message || ''}`.replace(/[\u200e\u200f\u202a-\u202e]/g, '');
      for (const needle of needles) {
        if (!needle.userIds.includes(row.userId)) continue;
        const timeHit = needle.times.some((time) => time && new RegExp(`(^|[^\\d])${time.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\d]|$)`).test(text));
        const dateHit = needle.dates.some((date) => new RegExp(`(^|[^\\d])${date.replace(/\./g, '\\.')}([^\\d]|$)`).test(text));
        if (timeHit && dateHit) {
          expired.add(row.id);
          break;
        }
      }
    }

    if (expired.size === 0) return 0;

    await prisma.notification.deleteMany({
      where: { id: { in: Array.from(expired) } },
    });

    return expired.size;
  }

  public static isNotificationExpired(title: string, message: string, now: Date = new Date()): boolean {
    const when = NotificationService.appointmentMomentFromText(title, message, now);
    if (!when) return false;
    return when.getTime() <= now.getTime();
  }

  public static async noticeSchedulesForUser(userId: number): Promise<NoticeSchedule[]> {
    const map = await NotificationService.businessesForNoticeExpiry([userId]);
    return map.get(userId) || [];
  }

  private static async businessesForNoticeExpiry(userIds: number[]): Promise<Map<number, NoticeSchedule[]>> {
    const map = new Map<number, NoticeSchedule[]>();
    const ids = Array.from(new Set(userIds.filter((id) => Number.isFinite(id))));
    if (ids.length === 0) return map;

    const hoursSelect = { day: true, isOpen: true, openTime: true, closeTime: true } as const;
    const add = (userId: number, business: { id: number; name: string; workingHours: NoticeSchedule['workingHours'] } | null | undefined, owned: boolean) => {
      if (!userId || !business) return;
      const list = map.get(userId) || [];
      const existing = list.find((item) => item.id === business.id);
      if (existing) {
        if (owned) existing.owned = true;
        map.set(userId, list);
        return;
      }
      list.push({
        id: business.id,
        name: business.name,
        owned,
        workingHours: business.workingHours || [],
      });
      map.set(userId, list);
    };

    const owned = await prisma.business.findMany({
      where: { ownerId: { in: ids } },
      select: { id: true, name: true, ownerId: true, workingHours: { select: hoursSelect } },
    });
    for (const business of owned) add(business.ownerId, business, true);

    const waits = await prisma.waitlist.findMany({
      where: { clientId: { in: ids } },
      select: {
        clientId: true,
        business: { select: { id: true, name: true, workingHours: { select: hoursSelect } } },
      },
    });
    for (const row of waits) add(row.clientId, row.business, false);

    const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const appointments = await prisma.appointment.findMany({
      where: { clientId: { in: ids }, date: { gte: since } },
      select: {
        clientId: true,
        business: { select: { id: true, name: true, workingHours: { select: hoursSelect } } },
      },
    });
    for (const row of appointments) {
      if (row.clientId) add(row.clientId, row.business, false);
    }

    return map;
  }

  private static closingMinutesForDate(
    text: string,
    year: number,
    monthIndex: number,
    day: number,
    schedules: NoticeSchedule[]
  ): number | null {
    if (!schedules.length) return null;
    const weekday = QueueService.weekdayIndex(year, monthIndex + 1, day);
    const named = schedules.filter((item) => item.name && text.includes(item.name));
    const owned = schedules.filter((item) => item.owned);
    const pool = named.length > 0 ? named : (owned.length > 0 ? owned : schedules);
    const closes: number[] = [];
    for (const business of pool) {
      const hours = (business.workingHours || []).find((item) => Number(item.day) === weekday);
      if (!hours?.isOpen) continue;
      const close = QueueService.clockToMinutes(String(hours.closeTime || ''), true);
      if (!Number.isNaN(close)) closes.push(close);
    }
    if (closes.length > 0) return Math.max(...closes);
    return 1440;
  }

  private static appointmentMomentFromText(title: string, message: string, now: Date, schedules: NoticeSchedule[] = []): Date | null {
    const text = `${title || ''} ${message || ''}`
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
      .replace(/[\u2024\uFF0E]/g, '.');
    const hebrewMonths: Record<string, number> = {
      ינואר: 0, פברואר: 1, מרץ: 2, אפריל: 3, מאי: 4, יוני: 5,
      יולי: 6, אוגוסט: 7, ספטמבר: 8, אוקטובר: 9, נובמבר: 10, דצמבר: 11,
    };
    const timeMatch = text.match(/(?:בשעה|שעה)\s*(\d{1,2})[:.](\d{2})/);
    const labeled = text.match(/תאריך\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const labeledIso = text.match(/תאריך\s*(\d{4})-(\d{2})-(\d{2})/);
    const hebrew = text.match(/(\d{1,2})\s+ב?([א-ת]{3,10})[׳']?\s+(\d{4})/);
    const numeric = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);

    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;

    // תאריכים בהודעות עבריות הם תמיד יום.חודש.שנה, לא חודש.יום.שנה.
    const applyNumeric = (dayRaw: string, monthRaw: string, yearRaw: string) => {
      day = Number(dayRaw);
      month = Number(monthRaw) - 1;
      year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw);
    };

    if (labeled) {
      applyNumeric(labeled[1], labeled[2], labeled[3]);
    } else if (labeledIso) {
      year = Number(labeledIso[1]);
      month = Number(labeledIso[2]) - 1;
      day = Number(labeledIso[3]);
    } else if (hebrew && hebrewMonths[hebrew[2]] !== undefined) {
      day = Number(hebrew[1]);
      month = hebrewMonths[hebrew[2]];
      year = Number(hebrew[3]);
    } else if (numeric) {
      applyNumeric(numeric[1], numeric[2], numeric[3]);
    } else if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]) - 1;
      day = Number(iso[3]);
    } else if (timeMatch && text.includes('היום')) {
      year = now.getFullYear();
      month = now.getMonth();
      day = now.getDate();
    } else {
      return null;
    }

    if (year === null || month === null || day === null) return null;
    if (month < 0 || month > 11 || day < 1 || day > 31) return null;

    let hour = timeMatch ? Number(timeMatch[1]) : 23;
    let minute = timeMatch ? Number(timeMatch[2]) : 59;
    let expiresAtEndOfDay = !timeMatch;
    if (!timeMatch) {
      const closeMinutes = NotificationService.closingMinutesForDate(text, year, month, day, schedules);
      if (closeMinutes != null && closeMinutes < 1440) {
        hour = Math.floor(closeMinutes / 60);
        minute = closeMinutes % 60;
        expiresAtEndOfDay = false;
      }
    }
    if (hour > 23 || minute > 59) return null;

    if (month === 1 && day > 29) return null;
    if ([3, 5, 8, 10].includes(month) && day > 30) return null;

    const moment = QueueService.zonedWallTime(year, month + 1, day, hour, minute);
    if (expiresAtEndOfDay) moment.setTime(moment.getTime() + (59 * 1000) + 999);
    if (Number.isNaN(moment.getTime())) return null;
    if (QueueService.jerusalemDateKey(moment) !== `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`) {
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
          const { AppointmentController } = await import('../Controllers/appointmentController');
          await AppointmentController.autoCompletePastAppointments();
        } catch (completeError) {
          console.error('Auto-complete appointments error:', completeError);
        }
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
          const visitKey = QueueService.jerusalemDateKey(new Date(app.date));
          const visitParts = QueueService.parseIsoDate(visitKey);
          const [h, m] = app.startTime.split(':').map(Number);
          const appDate = visitParts
            ? QueueService.zonedWallTime(visitParts.year, visitParts.month, visitParts.day, h || 0, m || 0)
            : new Date(app.date);

          const diffHours = (appDate.getTime() - now.getTime()) / (1000 * 60 * 60);
          if (diffHours <= 0) continue;

          const staffText = app.staffName ? ` אצל ${app.staffName}` : '';
          const dateLabel = QueueService.formatJerusalemDotted(appDate);
          const configuredLead = Number(app.business.reminderLeadHours);
          const leadHours = [1, 2, 3].includes(configuredLead) ? configuredLead : 2;
          const alreadySent = app.reminder2hSent || app.reminder24hSent;
          const slackHours = 0.5;
          if (alreadySent || diffHours > leadHours + slackHours) continue;

          if (!app.clientId) continue;
          const token = app.confirmToken || crypto.randomBytes(24).toString('hex');
          const confirmLink = `${clientBaseUrl}/confirm-appointment/${token}`;
          const leadText = leadHours === 1 ? 'לשעה הקרובה' : `לעוד כ-${leadHours} שעות`;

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
