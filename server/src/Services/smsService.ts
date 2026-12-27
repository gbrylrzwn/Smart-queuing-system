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

  /** מאגר הודעות שנרכש ידנית, גם לפני שמפתחות Twilio מחוברים. */
  static async getManualSmsPool(): Promise<number> {
    await ensureRuntimeColumns();
    const rows = await prisma.$queryRawUnsafe<Array<{ platformSmsPool: number | null }>>(
      `SELECT "platformSmsPool" FROM "SystemSettings" WHERE id = 1`,
    );
    const value = Number(rows[0]?.platformSmsPool ?? 0);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  static async getAvailableInventory(): Promise<number> {
    const manual = await this.getManualSmsPool();
    try {
      const live = await this.getExternalProviderBalance();
      const estimated = Number(live.estimatedRemainingSms);
      if (live.configured && Number.isFinite(estimated) && estimated > 0) {
        return Math.max(manual, Math.floor(estimated));
      }
    } catch {
      /* המאגר הידני נשאר מקור האמת אם קריאת הספק נכשלה */
    }
    return manual;
  }

  static async setManualSmsPool(count: number): Promise<number> {
    await ensureRuntimeColumns();
    const pool = Math.max(0, Math.floor(count));
    const existing = await prisma.systemSettings.findUnique({ where: { id: 1 }, select: { id: true } });
    if (!existing) {
      await prisma.systemSettings.create({ data: { id: 1, supportPhone: '972500000000' } });
    }
    await prisma.$executeRawUnsafe(
      `UPDATE "SystemSettings" SET "platformSmsPool" = $1 WHERE id = 1`,
      pool,
    );
    return pool;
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

  /**
   * יתרה חיה מחשבון Twilio ומספר הודעות יוצאות משוער לפי מחיר ההודעה של הפלטפורמה.
   * לא זורק — כשל ספק חוזר כשדה error כדי שמסך הגבייה ימשיך לעבוד.
   */
  static async getExternalProviderBalance(): Promise<{
    configured: boolean;
    awaitingKeys: boolean;
    manualSmsPool: number;
    balance: number | null;
    currency: string | null;
    estimatedRemainingSms: number | null;
    unitPrice: number | null;
    estimateBasis: string | null;
    fetchedAt: string | null;
    error: string | null;
  }> {
    const manualSmsPool = await this.getManualSmsPool().catch(() => 0);
    const empty = {
      configured: false,
      awaitingKeys: false,
      manualSmsPool,
      balance: null as number | null,
      currency: null as string | null,
      estimatedRemainingSms: null as number | null,
      unitPrice: null as number | null,
      estimateBasis: null as string | null,
      fetchedAt: null as string | null,
      error: null as string | null,
    };

    try {
      await ensureRuntimeColumns();
      const settings = await prisma.systemSettings.findUnique({
        where: { id: 1 },
        select: { smsUnitPrice: true },
      });
      const settingsUnit = Number(settings?.smsUnitPrice ?? 0.29);
      const accountSid = String(process.env.TWILIO_ACCOUNT_SID || '').trim();
      const authToken = String(process.env.TWILIO_AUTH_TOKEN || '').trim();

      if (!accountSid || !authToken) {
        return {
          ...empty,
          awaitingKeys: true,
          manualSmsPool,
          unitPrice: Number.isFinite(settingsUnit) ? settingsUnit : null,
          error: null,
        };
      }

      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Balance.json`;
      const response = await fetch(endpoint, {
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await response.json().catch(() => null);
      if (!response.ok) {
        return {
          ...empty,
          configured: true,
          manualSmsPool,
          unitPrice: Number.isFinite(settingsUnit) ? settingsUnit : null,
          error: 'לא הצלחנו לקרוא את היתרה החיה מספק ה-SMS.',
        };
      }

      const balance = Number(data?.balance);
      const currency = String(data?.currency || 'USD').toUpperCase();
      const overrideUnit = Number(process.env.TWILIO_OUTBOUND_SMS_PRICE || '');
      const ilsCurrency = currency === 'ILS' || currency === 'NIS';
      const unitPrice = ilsCurrency || !(Number.isFinite(overrideUnit) && overrideUnit > 0)
        ? settingsUnit
        : overrideUnit;
      const estimatedRemainingSms = Number.isFinite(balance) && Number.isFinite(unitPrice) && unitPrice > 0
        ? Math.max(0, Math.floor(balance / unitPrice))
        : null;

      return {
        configured: true,
        awaitingKeys: false,
        manualSmsPool,
        balance: Number.isFinite(balance) ? balance : null,
        currency,
        estimatedRemainingSms,
        unitPrice: Number.isFinite(unitPrice) ? unitPrice : null,
        estimateBasis: Number.isFinite(unitPrice)
          ? `אומדן לפי ${unitPrice} ${currency} להודעה יוצאת`
          : null,
        fetchedAt: new Date().toISOString(),
        error: Number.isFinite(balance) ? null : 'תשובת הספק לא כללה יתרה תקינה.',
      };
    } catch (error) {
      console.error('sms provider balance skipped:', error);
      return { ...empty, configured: true, manualSmsPool, error: 'לא הצלחנו לקרוא את היתרה החיה מספק ה-SMS.' };
    }
  }
}
