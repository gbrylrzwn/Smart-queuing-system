import crypto from 'crypto';
import prisma from '../Config/db';
import { NotificationService } from './notificationService';
import { BoundedCache } from '../Utils/boundedCache';

const ALLOWLIST_TTL_MS = 15_000;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 30_000;
const MAX_PHONES = 10;
const MAX_DEVICES = 20;
const MAX_OTP_SENDS = 3;
const MAX_OTP_ATTEMPTS = 5;

type ApprovedPhone = {
  id: string;
  phone: string;
  label: string;
  createdAt: string;
};

type ApprovedDevice = {
  id: string;
  deviceId: string;
  label: string;
  phoneId: string | null;
  createdAt: string;
  lastSeenAt: string;
};

type Allowlist = {
  phones: ApprovedPhone[];
  devices: ApprovedDevice[];
};

type DeviceChallenge = {
  userId: number;
  sendCount: number;
  lastSentAt: number;
  otp: { phone: string; code: string; expiresAt: number; attempts: number } | null;
};

type Deny = { action: 'deny'; status: number; body: Record<string, unknown> };

const allowlistCache = new BoundedCache<string, Allowlist>({
  maxEntries: 4,
  defaultTtlMs: ALLOWLIST_TTL_MS,
});

const challenges = new BoundedCache<string, DeviceChallenge>({
  maxEntries: 200,
  defaultTtlMs: CHALLENGE_TTL_MS,
});

let mutationChain: Promise<unknown> = Promise.resolve();

const DEVICE_NOT_ALLOWED = {
  error: 'המכשיר או מספר הטלפון אינם מורשים להתחברות לחשבון מנהל המערכת.',
  code: 'DEVICE_NOT_ALLOWED',
};

export function normalizeDeviceId(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const text = String(raw || '').trim();
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(text)) return '';
  return text;
}

export function readDeviceId(req: { body?: { deviceId?: unknown }; headers?: { [key: string]: unknown } }): string {
  return normalizeDeviceId(req.body?.deviceId) || normalizeDeviceId(req.headers?.['x-device-id']);
}

export function canonicalIsraeliMobile(raw: string): string | null {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00972')) digits = digits.slice(5);
  else if (digits.startsWith('972')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  if (!/^5\d{8}$/.test(digits)) return null;
  return `0${digits}`;
}

/** אותו מספר בפורמט מקומי 05XXXXXXXX ובפורמט בינלאומי +9725XXXXXXXX. */
export function israeliMobileForms(raw: string): { local: string; intl: string } | null {
  const local = canonicalIsraeliMobile(raw);
  if (!local) return null;
  return { local, intl: `+972${local.slice(1)}` };
}

function phonesMatch(left: string, right: string): boolean {
  const a = israeliMobileForms(left);
  const b = israeliMobileForms(right);
  return Boolean(a && b && a.local === b.local);
}

export function maskIsraeliMobile(canonical: string): string {
  return `05X-***-XX${canonical.slice(-2)}`;
}

function isMobileUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

function emptyAllowlist(): Allowlist {
  return { phones: [], devices: [] };
}

function parseAllowlist(raw: string | null | undefined): Allowlist {
  if (!raw) return emptyAllowlist();
  try {
    const parsed = JSON.parse(raw) as Partial<Allowlist>;
    const phones = Array.isArray(parsed.phones) ? parsed.phones : [];
    const devices = Array.isArray(parsed.devices) ? parsed.devices : [];
    return {
      phones: phones
        .filter((item) => item && typeof item.phone === 'string' && typeof item.id === 'string')
        .map((item) => ({
          id: String(item.id),
          phone: String(item.phone),
          label: String(item.label || 'מכשיר מורשה').slice(0, 40),
          createdAt: String(item.createdAt || new Date().toISOString()),
        })),
      devices: devices
        .filter((item) => item && typeof item.deviceId === 'string' && typeof item.id === 'string')
        .map((item) => ({
          id: String(item.id),
          deviceId: String(item.deviceId),
          label: String(item.label || 'מכשיר מורשה').slice(0, 40),
          phoneId: item.phoneId ? String(item.phoneId) : null,
          createdAt: String(item.createdAt || new Date().toISOString()),
          lastSeenAt: String(item.lastSeenAt || item.createdAt || new Date().toISOString()),
        })),
    };
  } catch {
    return emptyAllowlist();
  }
}

async function readAllowlistFromDb(): Promise<Allowlist> {
  const settings = await prisma.systemSettings.findUnique({
    where: { id: 1 },
    select: { superAdminAllowlist: true },
  });
  return parseAllowlist(settings?.superAdminAllowlist);
}

async function readTablePhones(): Promise<ApprovedPhone[]> {
  const rows = await prisma.adminAuthorizedPhone.findMany({ orderBy: { createdAt: 'asc' } });
  return rows.map((row) => ({
    id: row.id,
    phone: row.phoneLocal,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
  }));
}

async function syncJsonPhonesToTable(phones: ApprovedPhone[]): Promise<void> {
  const existing = await prisma.adminAuthorizedPhone.count();
  if (existing > 0) return;
  for (const phone of phones) {
    const forms = israeliMobileForms(phone.phone);
    if (!forms) continue;
    await prisma.adminAuthorizedPhone.create({
      data: {
        id: phone.id || crypto.randomUUID(),
        phoneLocal: forms.local,
        phoneIntl: forms.intl,
        label: phone.label || 'מכשיר מורשה',
      },
    }).catch(() => undefined);
  }
}

async function saveAuthorizedPhone(rawPhone: string, label: string, id?: string): Promise<void> {
  const forms = israeliMobileForms(rawPhone);
  if (!forms) return;
  await prisma.adminAuthorizedPhone.upsert({
    where: { phoneLocal: forms.local },
    update: { phoneIntl: forms.intl, label },
    create: {
      id: id || crypto.randomUUID(),
      phoneLocal: forms.local,
      phoneIntl: forms.intl,
      label,
    },
  });
}

async function loadAllowlist(): Promise<Allowlist> {
  const cached = allowlistCache.get('root');
  const base = cached || await readAllowlistFromDb();
  if (!cached) allowlistCache.set('root', base, ALLOWLIST_TTL_MS);
  if (base.phones.length) await syncJsonPhonesToTable(base.phones);
  const tablePhones = await readTablePhones();
  if (tablePhones.length) return { ...base, phones: tablePhones };
  return base;
}

async function matchingAuthorizedPhone(raws: Array<string | null | undefined>): Promise<ApprovedPhone | null> {
  const list = await loadAllowlist();
  for (const raw of raws) {
    if (!raw) continue;
    const hit = list.phones.find((phone) => phonesMatch(phone.phone, raw));
    if (hit) return hit;
  }
  return null;
}

async function writeAllowlist(list: Allowlist): Promise<void> {
  const superAdminAllowlist = JSON.stringify(list);
  await prisma.systemSettings.upsert({
    where: { id: 1 },
    update: { superAdminAllowlist },
    create: { id: 1, supportPhone: '972500000000', superAdminAllowlist },
  });
  allowlistCache.set('root', list, ALLOWLIST_TTL_MS);
}

function mutateAllowlist<T>(updater: (list: Allowlist) => Promise<{ list: Allowlist; result: T }> | { list: Allowlist; result: T }): Promise<T> {
  const run = mutationChain.then(async () => {
    const current = await readAllowlistFromDb();
    const updated = await updater(current);
    await writeAllowlist(updated.list);
    return updated.result;
  });
  mutationChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function knownDevice(list: Allowlist, deviceId: string): boolean {
  return Boolean(deviceId) && list.devices.some((device) => device.deviceId === deviceId);
}

async function touchDevice(deviceId: string): Promise<void> {
  await mutateAllowlist((list) => {
    const now = new Date().toISOString();
    return {
      list: {
        ...list,
        devices: list.devices.map((device) => (
          device.deviceId === deviceId ? { ...device, lastSeenAt: now } : device
        )),
      },
      result: undefined,
    };
  });
}

async function bindDevice(deviceId: string, label: string, phoneId: string | null): Promise<boolean> {
  return mutateAllowlist((list) => {
    if (list.devices.some((device) => device.deviceId === deviceId)) {
      return { list, result: true };
    }
    if (list.devices.length >= MAX_DEVICES) return { list, result: false };
    const now = new Date().toISOString();
    return {
      list: {
        ...list,
        devices: [
          ...list.devices,
          {
            id: crypto.randomUUID(),
            deviceId,
            label: label.slice(0, 40),
            phoneId,
            createdAt: now,
            lastSeenAt: now,
          },
        ],
      },
      result: true,
    };
  });
}

function maskedPhones(list: Allowlist) {
  return list.phones.map((phone) => ({
    id: phone.id,
    masked: maskIsraeliMobile(phone.phone),
    label: phone.label,
  }));
}

export async function evaluateSuperAdminLoginDevice(input: {
  deviceId: string;
  userId: number;
  userAgent: string;
  accountPhones?: Array<string | null | undefined>;
}): Promise<{ action: 'allow' } | Deny> {
  const list = await loadAllowlist();
  const mobile = isMobileUserAgent(input.userAgent);

  if (knownDevice(list, input.deviceId)) {
    await touchDevice(input.deviceId);
    return { action: 'allow' };
  }

  const matchedPhone = await matchingAuthorizedPhone(input.accountPhones || []);
  if (matchedPhone) {
    if (input.deviceId) {
      await bindDevice(input.deviceId, matchedPhone.label || 'מכשיר מורשה', matchedPhone.id);
    }
    return { action: 'allow' };
  }

  // רשימת מכשירים ריקה: הכניסה הראשונה (גם מדומיין חדש בלי מזהה שמור, וגם מנייד)
  // רושמת את המכשיר הנוכחי כמכשיר הראשי. בלי מזהה עדיין מאפשרים כניסה מלאה.
  if (list.devices.length === 0) {
    if (input.deviceId) {
      await bindDevice(input.deviceId, mobile ? 'מכשיר ראשי' : 'מחשב ראשי', null);
    }
    return { action: 'allow' };
  }

  if (!input.deviceId || list.phones.length === 0) {
    return {
      action: 'deny',
      status: 403,
      body: {
        ...DEVICE_NOT_ALLOWED,
        error: list.phones.length === 0
          ? 'המכשיר אינו מורשה. יש להוסיף מספר טלפון מורשה מהמחשב הראשי לפני חיבור מכשיר נוסף.'
          : DEVICE_NOT_ALLOWED.error,
      },
    };
  }

  const approvalToken = crypto.randomBytes(32).toString('hex');
  challenges.set(approvalToken, {
    userId: input.userId,
    sendCount: 0,
    lastSentAt: 0,
    otp: null,
  }, CHALLENGE_TTL_MS);

  return {
    action: 'deny',
    status: 403,
    body: {
      error: 'המכשיר אינו מזוהה. יש לאמת מספר טלפון מורשה בקוד SMS.',
      code: 'DEVICE_APPROVAL_REQUIRED',
      approvalToken,
      phones: maskedPhones(list),
    },
  };
}

export async function evaluateSuperAdminPasskeyDevice(deviceId: string): Promise<{ ok: true } | { ok: false; body: Record<string, unknown> }> {
  const list = await loadAllowlist();
  if (!knownDevice(list, deviceId)) {
    return {
      ok: false,
      body: {
        ...DEVICE_NOT_ALLOWED,
        error: 'התחברות ביומטרית למנהל המערכת מותרת רק ממכשיר שכבר אושר. ממכשיר חדש יש להזין אימייל, סיסמה ומספר טלפון מורשה.',
      },
    };
  }
  await touchDevice(deviceId);
  return { ok: true };
}

export async function enforceSuperAdminSessionDevice(input: {
  deviceId: string;
  userAgent: string;
  userId?: number;
}): Promise<{ ok: true } | { ok: false; body: Record<string, unknown> }> {
  const list = await loadAllowlist();
  if (knownDevice(list, input.deviceId)) return { ok: true };

  if (input.userId) {
    const account = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { phone: true, secondaryPhone: true, role: true },
    });
    if (account?.role === 'SUPER_ADMIN') {
      const matchedPhone = await matchingAuthorizedPhone([account.phone, account.secondaryPhone]);
      if (matchedPhone) {
        if (input.deviceId) {
          await bindDevice(input.deviceId, matchedPhone.label || 'מכשיר מורשה', matchedPhone.id);
        }
        return { ok: true };
      }
    }
  }

  if (list.devices.length === 0) {
    if (input.deviceId) {
      await bindDevice(input.deviceId, isMobileUserAgent(input.userAgent) ? 'מכשיר ראשי' : 'מחשב ראשי', null);
    }
    return { ok: true };
  }

  return {
    ok: false,
    body: {
      ...DEVICE_NOT_ALLOWED,
      error: 'המכשיר אינו מורשה לחשבון מנהל המערכת. יש להתחבר מחדש ולאמת מספר טלפון מורשה.',
    },
  };
}

function resolvePhone(list: Allowlist, phoneId?: string, rawPhone?: string): ApprovedPhone | null | 'missing' {
  if (phoneId) {
    return list.phones.find((phone) => phone.id === phoneId) || null;
  }
  const typed = String(rawPhone || '').trim();
  if (!typed) return 'missing';
  const forms = israeliMobileForms(typed);
  if (!forms) return null;
  return list.phones.find((phone) => phonesMatch(phone.phone, forms.local)) || null;
}

export async function sendSuperAdminDeviceOtp(input: {
  approvalToken: string;
  phoneId?: string;
  phone?: string;
}): Promise<{ ok: true; masked: string; devCode?: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  const token = String(input.approvalToken || '').trim();
  const challenge = token ? challenges.get(token) : undefined;
  if (!challenge) {
    return { ok: false, status: 403, body: { ...DEVICE_NOT_ALLOWED, error: 'פג תוקף אימות המכשיר. יש להתחבר מחדש עם האימייל והסיסמה.' } };
  }
  if (challenge.sendCount >= MAX_OTP_SENDS) {
    return { ok: false, status: 429, body: { error: 'נשלחו יותר מדי קודי אימות. יש להתחבר מחדש.', code: 'DEVICE_NOT_ALLOWED' } };
  }
  if (challenge.lastSentAt && Date.now() - challenge.lastSentAt < OTP_RESEND_MS) {
    return { ok: false, status: 429, body: { error: 'יש להמתין חצי דקה לפני שליחת קוד נוסף.' } };
  }

  const list = await loadAllowlist();
  const phone = resolvePhone(list, input.phoneId, input.phone);
  if (phone === 'missing') {
    return { ok: false, status: 400, body: { error: 'יש לבחור או להזין מספר טלפון מורשה.' } };
  }
  if (!phone) {
    return { ok: false, status: 403, body: DEVICE_NOT_ALLOWED };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  challenge.sendCount += 1;
  challenge.lastSentAt = Date.now();
  challenge.otp = { phone: phone.phone, code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0 };
  challenges.set(token, challenge, CHALLENGE_TTL_MS);

  const smsConfigured = Boolean(process.env.SMS4FREE_API_KEY && process.env.SMS4FREE_USER && process.env.SMS4FREE_PASS);
  const masked = maskIsraeliMobile(phone.phone);
  if (!smsConfigured && process.env.NODE_ENV !== 'production') {
    return { ok: true, masked, devCode: code };
  }

  const sent = await NotificationService.sendExternalMessage(
    phone.phone,
    `קוד האימות לאישור מכשיר מנהל המערכת ב-SmartQueue הוא: ${code}. הקוד תקף ל-5 דקות.`,
  );
  if (!sent) {
    return { ok: false, status: 502, body: { error: 'שליחת קוד האימות ב-SMS נכשלה. נסה שנית בעוד רגע.' } };
  }
  return { ok: true, masked };
}

export async function verifySuperAdminDeviceOtp(input: {
  approvalToken: string;
  phoneId?: string;
  phone?: string;
  code: string;
  deviceId: string;
}): Promise<{ ok: true; userId: number } | { ok: false; status: number; body: Record<string, unknown> }> {
  const token = String(input.approvalToken || '').trim();
  const challenge = token ? challenges.get(token) : undefined;
  if (!challenge || !challenge.otp || Date.now() > challenge.otp.expiresAt) {
    return { ok: false, status: 400, body: { error: 'קוד האימות פג תוקף או שלא נשלח. יש לבקש קוד חדש.' } };
  }
  if (!input.deviceId) {
    return { ok: false, status: 400, body: { error: 'מזהה המכשיר חסר. רענן את הדף ונסה שנית.' } };
  }

  const list = await loadAllowlist();
  const phone = resolvePhone(list, input.phoneId, input.phone);
  if (!phone || phone === 'missing' || phone.phone !== challenge.otp.phone) {
    return { ok: false, status: 403, body: DEVICE_NOT_ALLOWED };
  }

  if (challenge.otp.attempts >= MAX_OTP_ATTEMPTS) {
    challenges.delete(token);
    return { ok: false, status: 429, body: { error: 'חרגת ממספר הניסיונות. יש להתחבר מחדש עם האימייל והסיסמה.', code: 'DEVICE_NOT_ALLOWED' } };
  }
  if (challenge.otp.code !== String(input.code || '').trim()) {
    challenge.otp.attempts += 1;
    challenges.set(token, challenge, CHALLENGE_TTL_MS);
    return { ok: false, status: 400, body: { error: 'קוד האימות שהוזן שגוי.' } };
  }

  const bound = await bindDevice(input.deviceId, phone.label || 'מכשיר מורשה', phone.id);
  challenges.delete(token);
  if (!bound) {
    return { ok: false, status: 403, body: { ...DEVICE_NOT_ALLOWED, error: 'לא ניתן לאשר מכשיר נוסף. יש להסיר מכשיר ישן מהמחשב הראשי.' } };
  }
  return { ok: true, userId: challenge.userId };
}

export async function listSuperAdminAccess(currentDeviceId: string) {
  const list = await loadAllowlist();
  return {
    phones: list.phones.map((phone) => {
      const forms = israeliMobileForms(phone.phone);
      return {
        id: phone.id,
        phone: forms?.local || phone.phone,
        phoneIntl: forms?.intl || '',
        masked: maskIsraeliMobile(forms?.local || phone.phone),
        label: phone.label,
        createdAt: phone.createdAt,
      };
    }),
    devices: list.devices.map((device) => ({
      id: device.id,
      label: device.label,
      createdAt: device.createdAt,
      lastSeenAt: device.lastSeenAt,
      isCurrent: Boolean(currentDeviceId) && device.deviceId === currentDeviceId,
      phoneLabel: list.phones.find((phone) => phone.id === device.phoneId)?.label || null,
    })),
  };
}

async function persistSuperAdminPhone(phone: string, label: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  return mutateAllowlist((list): { list: Allowlist; result: { ok: true; id: string } | { ok: false; error: string } } => {
    if (list.phones.some((item) => phonesMatch(item.phone, phone))) {
      return { list, result: { ok: false, error: 'מספר הטלפון הזה כבר מורשה.' } };
    }
    if (list.phones.length >= MAX_PHONES) {
      return { list, result: { ok: false, error: 'ניתן לשמור עד 10 מספרי טלפון מורשים.' } };
    }
    const id = crypto.randomUUID();
    return {
      list: {
        ...list,
        phones: [
          ...list.phones,
          { id, phone, label, createdAt: new Date().toISOString() },
        ],
      },
      result: { ok: true, id },
    };
  });
}

export async function addSuperAdminPhone(rawPhone: string, rawLabel: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const phone = canonicalIsraeliMobile(rawPhone);
  if (!phone) return { ok: false, error: 'יש להזין מספר נייד ישראלי תקין (05XXXXXXXX או +9725XXXXXXXX).' };
  const label = String(rawLabel || '').trim();
  if (label.length < 2 || label.length > 40) {
    return { ok: false, error: 'יש להזין תווית למכשיר, למשל "סמארטפון אישי".' };
  }

  if (await matchingAuthorizedPhone([phone])) {
    return { ok: false, error: 'מספר הטלפון הזה כבר מורשה.' };
  }
  const saved = await persistSuperAdminPhone(phone, label);
  if (!saved.ok) return saved;
  await saveAuthorizedPhone(phone, label, saved.id);
  return { ok: true };
}

const SELF_LOCK_ERROR = 'לא ניתן לבטל את המכשיר הפעיל כל עוד אין ברשימה מכשיר או מספר טלפון מורשה נוסף.';

function leavesCurrentDeviceLockedOut(before: Allowlist, after: Allowlist, currentDeviceId: string): boolean {
  if (!currentDeviceId) return false;
  const wasCurrent = before.devices.some((device) => device.deviceId === currentDeviceId);
  if (!wasCurrent) return false;
  const stillCurrent = after.devices.some((device) => device.deviceId === currentDeviceId);
  if (stillCurrent) return false;
  return after.devices.length === 0 && after.phones.length === 0;
}

export async function revokeSuperAdminEntry(
  kind: 'phone' | 'device',
  id: string,
  currentDeviceId = '',
): Promise<{ ok: true } | { ok: false; error: string; status?: number }> {
  const entryId = String(id || '').trim();
  if (!entryId) return { ok: false, error: 'מזהה לא תקין.' };

  return mutateAllowlist(async (list): Promise<{ list: Allowlist; result: { ok: true } | { ok: false; error: string; status?: number } }> => {
    if (kind === 'phone') {
      const target = list.phones.find((phone) => phone.id === entryId);
      if (!target) {
        return { list, result: { ok: false, error: 'מספר הטלפון לא נמצא ברשימה.' } };
      }
      const next = {
        phones: list.phones.filter((phone) => phone.id !== entryId),
        devices: list.devices.filter((device) => device.phoneId !== entryId),
      };
      if (leavesCurrentDeviceLockedOut(list, next, currentDeviceId)) {
        return { list, result: { ok: false, error: SELF_LOCK_ERROR, status: 409 } };
      }
      const local = canonicalIsraeliMobile(target.phone);
      await prisma.adminAuthorizedPhone.deleteMany({
        where: {
          OR: [
            { id: entryId },
            ...(local ? [{ phoneLocal: local }] : []),
          ],
        },
      });
      return { list: next, result: { ok: true } };
    }
    if (!list.devices.some((device) => device.id === entryId)) {
      return { list, result: { ok: false, error: 'המכשיר לא נמצא ברשימה.' } };
    }
    const next = {
      ...list,
      devices: list.devices.filter((device) => device.id !== entryId),
    };
    if (leavesCurrentDeviceLockedOut(list, next, currentDeviceId)) {
      return { list, result: { ok: false, error: SELF_LOCK_ERROR, status: 409 } };
    }
    return { list: next, result: { ok: true } };
  });
}

export async function clearSuperAdminAllowlist(): Promise<void> {
  await writeAllowlist(emptyAllowlist());
  await prisma.adminAuthorizedPhone.deleteMany();
  for (const key of Array.from(challenges.keys())) challenges.delete(key);
}
