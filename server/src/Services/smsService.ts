import prisma from '../Config/db';
import { ensureRuntimeColumns } from './schemaEnsure';

const QUOTA_HINT = /quota|balance|credit|trial|insufficient|no credit|out of|יתרה|מכסה|נגמר|אזל|אין קרדיט|חריגה/i;

export class SmsService {
  static looksLikeQuotaFailure(message: string, httpStatus?: number): boolean {
    if (httpStatus === 402) return true;
    return QUOTA_HINT.test(String(message || ''));
  }

  static async markProviderExhausted(reason: string): Promise<void> {
    try {
      await ensureRuntimeColumns();
      await prisma.systemSettings.upsert({
        where: { id: 1 },
        update: {
          smsProviderExhausted: true,
          smsProviderExhaustedAt: new Date(),
        },
        create: {
          id: 1,
          supportPhone: '972500000000',
          smsProviderExhausted: true,
          smsProviderExhaustedAt: new Date(),
        },
      });
      console.error(`⛔ [ספק SMS חיצוני]: ${reason}`);
    } catch (error) {
      console.error('sms provider alert skipped:', error);
    }
  }

  static async getProviderAlert(): Promise<{ exhausted: boolean; exhaustedAt: string | null }> {
    await ensureRuntimeColumns();
    const settings = await prisma.systemSettings.findUnique({
      where: { id: 1 },
      select: { smsProviderExhausted: true, smsProviderExhaustedAt: true },
    });
    return {
      exhausted: Boolean(settings?.smsProviderExhausted),
      exhaustedAt: settings?.smsProviderExhaustedAt ? settings.smsProviderExhaustedAt.toISOString() : null,
    };
  }

  static async clearProviderAlert(): Promise<void> {
    await ensureRuntimeColumns();
    await prisma.systemSettings.upsert({
      where: { id: 1 },
      update: { smsProviderExhausted: false, smsProviderExhaustedAt: null },
      create: { id: 1, supportPhone: '972500000000', smsProviderExhausted: false },
    });
  }

  /**
   * שליחה לספק ה-SMS החיצוני. true רק אחרי אישור הספק.
   * כשל מכסה/יתרה מדליק התראה למנהל המערכת ולא נספר כשליחה שחויבה לעסק.
   */
  static async send(phone: string, text: string): Promise<boolean> {
    if (!phone || !text.trim()) return false;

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
      console.warn(`⚠️ [SMS לא נשלח אל ${localPhone}]: חסרים משתני סביבה של ספק ה-SMS.`);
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
      const providerMessage = String(data?.message || data?.error || data?.err || resp.statusText || '');
      const balanceRaw = data?.balance ?? data?.credit ?? data?.remaining ?? data?.quota;
      const balance = balanceRaw === undefined || balanceRaw === null || balanceRaw === '' ? null : Number(balanceRaw);
      const sent = resp.ok && Number(data?.status) > 0;
      const quotaFailure = this.looksLikeQuotaFailure(providerMessage, resp.status)
        || (balance !== null && Number.isFinite(balance) && balance <= 0);

      if (quotaFailure) {
        await this.markProviderExhausted(providerMessage || 'יתרת ספק ה-SMS החיצוני הגיעה ל-0');
      }

      if (sent) {
        console.log(`✅ [SMS נשלח בהצלחה אל ${localPhone} | נמענים: ${data.status}]`);
        return true;
      }

      console.error(`❌ שגיאת ספק SMS (קוד ${data?.status ?? resp.status}):`, providerMessage || resp.statusText);
      return false;
    } catch (err) {
      console.error('❌ שגיאת תקשורת מול ספק ה-SMS:', err);
      return false;
    }
  }
}
