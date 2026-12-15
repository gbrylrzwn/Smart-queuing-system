import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import prisma from '../Config/db';
import { NotificationService } from '../Services/notificationService';
import { emailError, mobilePhoneError } from '../Utils/inputValidation';
import { sessionExpiresIn } from '../Utils/sessionExpiry';
import { recordPlatformActivity } from '../Services/activityLog';
import { BoundedCache } from '../Utils/boundedCache';

const OTP_TTL_MS = 5 * 60 * 1000;
const ACCOUNT_DELETION_OTP_TTL_MS = 10 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
const AUTH_STORE_MAX = 2000;

// זיכרון זמני לקודי אימות חד-פעמיים (טלפון -> קוד ותוקף)
const otpStore = new BoundedCache<string, { code: string; name: string; expiresAt: number }>({
  maxEntries: AUTH_STORE_MAX,
  defaultTtlMs: OTP_TTL_MS,
});

// קוד אימות למחיקת חשבון: נשמר עם תוקף ומספר ניסיונות, לפי מזהה המשתמש
const accountDeletionOtpStore = new BoundedCache<number, { code: string; expiresAt: number; attempts: number }>({
  maxEntries: AUTH_STORE_MAX,
  defaultTtlMs: ACCOUNT_DELETION_OTP_TTL_MS,
});

const normalizePhone = (raw: string): string => raw.replace(/[^0-9]/g, '');

const israeliNationalDigits = (raw: string): string => {
  let digits = normalizePhone(raw);
  if (digits.startsWith('00972')) digits = digits.slice(5);
  else if (digits.startsWith('972')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return digits;
};

const phoneLookupCandidates = (raw: string): string[] => {
  const trimmed = String(raw || '').trim();
  const digits = normalizePhone(trimmed);
  const candidates = new Set<string>();
  if (trimmed) candidates.add(trimmed);
  if (digits) candidates.add(digits);
  const national = israeliNationalDigits(trimmed);
  if (national.length >= 8) {
    const local = `0${national}`;
    const intl = `972${national}`;
    candidates.add(national);
    candidates.add(local);
    candidates.add(intl);
    candidates.add(`+${intl}`);
    candidates.add(`00${intl}`);
  }
  return Array.from(candidates);
};

const phoneDigitKeys = (raw: string): string[] => {
  const national = israeliNationalDigits(raw);
  if (national.length < 8) return [];
  const intl = `972${national}`;
  return Array.from(new Set([national, `0${national}`, intl, `00${intl}`]));
};

const maskEmailAddress = (email: string): string => {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  return `${local.slice(0, 1)}***@${domain}`;
};

export const sendOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cleanName = String(req.body.name || '').trim();
    const cleanPhone = String(req.body.phone || '').trim();
    const digits = normalizePhone(cleanPhone);

    if (!cleanName || digits.length < 9) {
      res.status(400).json({ error: 'יש להזין שם מלא ומספר טלפון נייד תקין.' });
      return;
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    otpStore.set(digits, {
      code,
      name: cleanName,
      expiresAt: Date.now() + OTP_TTL_MS,
    }, OTP_TTL_MS);

    console.log(`\n🔐 [קוד אימות SMS עבור ${cleanName} (${cleanPhone})]: ${code}\n`);
    await NotificationService.sendExternalMessage(cleanPhone, `קוד האימות שלך ל-SmartQueue הוא: ${code}`);

    const isSmsConfigured = Boolean(process.env.SMS_WEBHOOK_URL || process.env.CALLMEBOT_APIKEY);
    res.status(200).json({
      message: isSmsConfigured
        ? 'קוד אימות בן 4 ספרות נשלח אליך ב-SMS.'
        : `מצב בדיקה: קוד האימות שלך הוא ${code}`
    });


  } catch (error) {
    next(error);
  }
};

export const verifyOtp = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cleanPhone = String(req.body.phone || '').trim();
    const inputCode = String(req.body.code || '').trim();
    const digits = normalizePhone(cleanPhone);

    const record = otpStore.get(digits);
    if (!record || Date.now() > record.expiresAt) {
      res.status(400).json({ error: 'קוד האימות פג תוקף או שלא נשלח. אנא בקש קוד חדש.' });
      return;
    }

    if (record.code !== inputCode) {
      res.status(400).json({ error: 'קוד האימות שהוזן שגוי. אנא נסה שנית.' });
      return;
    }

    otpStore.delete(digits);

    let user = await prisma.user.findFirst({
      where: {
        OR: [{ phone: cleanPhone }, { phone: digits }]
      }
    });
    if (user && user.role !== 'CLIENT') {
      res.status(403).json({
        error: 'מספר טלפון זה משויך לחשבון ניהול. אנא התחבר דרך טאב "טלפון וסיסמה".'
      });
      return;
    }


    if (!user) {
      const randomPass = await bcrypt.hash(`OTP_${digits}_${Date.now()}`, 10);
      user = await prisma.user.create({
        data: {
          name: record.name,
          phone: cleanPhone,
          password: randomPass,
          role: 'CLIENT'
        }
      });
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is missing from the environment variables.');
    }

    const token = jwt.sign(
      { userId: user.id, role: user.role },
      jwtSecret,
      { expiresIn: sessionExpiresIn(user.role) }
    );

    const businessProfile = await prisma.business.findFirst({ where: { ownerId: user.id } });

    res.status(200).json({
      message: 'התחברת בהצלחה!',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        secondaryPhone: user.secondaryPhone || null,
        secondaryEmail: user.secondaryEmail || null,
        role: user.role,
        businessId: businessProfile ? businessProfile.id : null
      }
    });
  } catch (error) {
    next(error);
  }
};
export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { name, email, password, phone, role } = req.body;

    if (!name || !password || !phone) {
      res.status(400).json({ error: 'שם מלא, מספר טלפון וסיסמה הם שדות חובה.' });
      return;
    }

    const cleanPhone = String(phone).trim();
    const cleanEmail = email && String(email).trim() !== '' ? String(email).trim().toLowerCase() : null;

    const existingPhone = await prisma.user.findUnique({ where: { phone: cleanPhone } });
    if (existingPhone) {
      if (existingPhone.role === 'CLIENT' && !existingPhone.email) {
        if (cleanEmail) {
          const existingEmail = await prisma.user.findUnique({ where: { email: cleanEmail } });
          if (existingEmail && existingEmail.id !== existingPhone.id) {
            res.status(400).json({ error: 'כתובת אימייל זו כבר רשומה במערכת.' });
            return;
          }
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const upgradedUser = await prisma.user.update({
          where: { id: existingPhone.id },
          data: {
            name: String(name).trim(),
            email: cleanEmail,
            password: hashedPassword,
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            createdAt: true
          }
        });

        res.status(200).json({ message: 'החשבון שודרג לחשבון קבוע בהצלחה!', user: upgradedUser });
        return;
      }

      res.status(400).json({ error: 'מספר טלפון זה כבר רשום במערכת.' });
      return;
    }


    if (cleanEmail) {
      const existingEmail = await prisma.user.findUnique({ where: { email: cleanEmail } });
      if (existingEmail) {
        res.status(400).json({ error: 'כתובת אימייל זו כבר רשומה במערכת.' });
        return;
      }
    }

    const requestedRole = String(role || 'CLIENT').trim().toUpperCase();
    if (requestedRole === 'SUPER_ADMIN' || requestedRole === 'ADMIN' || requestedRole === 'STAFF') {
      res.status(403).json({ error: 'אין הרשאה להרשמה עצמית לתפקיד זה.' });
      return;
    }
    const safeRole = requestedRole === 'BUSINESS_OWNER' ? 'BUSINESS_OWNER' : 'CLIENT';

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = await prisma.user.create({
      data: {
        name: String(name).trim(),
        email: cleanEmail,
        password: hashedPassword,
        phone: cleanPhone,
        role: safeRole,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        createdAt: true
      }
    });

    res.status(201).json({ message: 'ההרשמה הושלמה בהצלחה!', user: newUser });
  } catch (error) {
    next(error);
  }
};

export const login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const identifier = String(req.body.phone || req.body.email || '').trim();
    const { password } = req.body;

    if (!identifier || !password) {
      res.status(400).json({ error: 'יש להזין מספר טלפון (או אימייל) וסיסמה.' });
      return;
    }

    const email = identifier.includes('@') ? identifier.toLowerCase() : '';
    const phoneCandidates = phoneLookupCandidates(identifier);
    const digitKeys = phoneDigitKeys(identifier);
    const filters: Prisma.UserWhereInput[] = [];
    if (email) {
      filters.push({ email: { equals: email, mode: 'insensitive' } });
      filters.push({ secondaryEmail: { equals: email, mode: 'insensitive' } });
    }
    if (phoneCandidates.length) {
      filters.push({ phone: { in: phoneCandidates } });
      filters.push({ secondaryPhone: { in: phoneCandidates } });
    }
    if (digitKeys.length) {
      const digitRows = await prisma.$queryRaw<Array<{ id: number }>>(Prisma.sql`
        SELECT id FROM "User"
        WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') IN (${Prisma.join(digitKeys)})
           OR regexp_replace(COALESCE("secondaryPhone", ''), '[^0-9]', '', 'g') IN (${Prisma.join(digitKeys)})
      `);
      const digitIds = digitRows
        .map((row) => Number(row.id))
        .filter((id) => Number.isInteger(id) && id > 0);
      if (digitIds.length) filters.push({ id: { in: digitIds } });
    }

    const accounts = filters.length
      ? await prisma.user.findMany({ where: { OR: filters } })
      : [];

    const passwordMatches: typeof accounts = [];
    for (const account of accounts) {
      let passwordOk = false;
      try {
        passwordOk = await bcrypt.compare(password, account.password);
      } catch {
        passwordOk = false;
      }
      if (passwordOk) passwordMatches.push(account);
    }

    if (!passwordMatches.length) {
      if (!accounts.length) {
        res.status(404).json({
          error: 'לא נמצא חשבון עם פרטים אלו. נראה שעדיין לא נרשמת למערכת.',
          notRegistered: true
        });
        return;
      }
      res.status(401).json({ error: 'הסיסמה שהוזנה שגויה. אנא נסה שנית.' });
      return;
    }

    const rankAccount = (account: (typeof passwordMatches)[number]) => {
      let rank = account.updatedAt.getTime() / 1e15;
      if (email && account.email?.toLowerCase() === email) rank += 8;
      if (email && account.secondaryEmail?.toLowerCase() === email) rank += 4;
      if (account.phone === identifier || account.secondaryPhone === identifier) rank += 3;
      const primaryDigits = normalizePhone(account.phone || '');
      const secondaryDigits = normalizePhone(account.secondaryPhone || '');
      if (digitKeys.includes(primaryDigits)) rank += 2;
      if (digitKeys.includes(secondaryDigits)) rank += 1;
      return rank;
    };
    passwordMatches.sort((left, right) => rankAccount(right) - rankAccount(left));
    const user = passwordMatches[0];

    if (user.role === 'STAFF') {
      const staffAccount = await prisma.staff.findUnique({
        where: { userId: user.id },
        select: { business: { select: { subscriptionStatus: true } } },
      });
      if (staffAccount?.business?.subscriptionStatus === 'SUSPENDED') {
        res.status(403).json({
          error: 'הגישה לאזור הצוות הושעתה זמנית עקב השעיית חשבון העסק על ידי הנהלת המערכת',
          code: 'BUSINESS_SUSPENDED',
        });
        return;
      }
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is missing from the environment variables.');
    }

    const token = jwt.sign(
      { userId: user.id, role: user.role },
      jwtSecret,
      { expiresIn: sessionExpiresIn(user.role) }
    );

    const businessProfile = await prisma.business.findFirst({ where: { ownerId: user.id } });

    res.status(200).json({
      message: 'Login successful.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        secondaryPhone: user.secondaryPhone || null,
        secondaryEmail: user.secondaryEmail || null,
        role: user.role,
        businessId: businessProfile ? businessProfile.id : null
      }
    });
  } catch (error) {
    next(error);
  }
};

export const requestAccountDeletionOtp = async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
  try {
    const userId = Number((req as any).user?.userId || (req as any).user?.id);
    if (!userId || isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, email: true, role: true },
    });
    if (!user) {
      res.status(404).json({ error: 'משתמש זה אינו קיים עוד במערכת.' });
      return;
    }

    if (user.role === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'לא ניתן למחוק את חשבון מנהל המערכת. יש להעביר את הבעלות על המערכת לבעלים חדש.' });
      return;
    }

    const code = String(Math.floor(1000 + Math.random() * 9000));
    accountDeletionOtpStore.set(userId, {
      code,
      attempts: 0,
      expiresAt: Date.now() + ACCOUNT_DELETION_OTP_TTL_MS,
    }, ACCOUNT_DELETION_OTP_TTL_MS);

    const otpText = `קוד האימות למחיקת החשבון ב-SmartQueue הוא: ${code}. הקוד תקף ל-10 דקות.`;

    // אותו מסלול כמו קוד ההרשמה ואיפוס הסיסמה: המספר נמסר כפי שנשמר,
    // ו-sendExternalMessage ממיר 972 ל-05X. false = אין הרשאות SMS4FREE או שהספק דחה.
    const smsSent = await NotificationService.sendExternalMessage(user.phone, otpText);

    if (smsSent) {
      const tail = user.phone.replace(/\D/g, '').slice(-4);
      const maskedPhone = tail ? `***-***-${tail}` : 'הרשום בחשבון';
      res.status(200).json({
        message: `קוד אימות בן 4 ספרות נשלח ב-SMS למספר ${maskedPhone}. הקוד תקף ל-10 דקות.`,
      });
      return;
    }

    const email = String(user.email || '').trim();
    if (!email) {
      accountDeletionOtpStore.delete(userId);
      res.status(502).json({
        error: 'שליחת קוד האימות ב-SMS נכשלה, ולא נמצאה כתובת אימייל רשומה בחשבון.',
      });
      return;
    }

    const emailSent = await NotificationService.sendUserEmail(
      email,
      'קוד אימות למחיקת חשבון ב-SmartQueue',
      `שלום ${user.name || ''},\n${otpText}\nאם לא ביקשת למחוק את החשבון, התעלם מהודעה זו.`
    );

    if (!emailSent) {
      accountDeletionOtpStore.delete(userId);
      res.status(502).json({
        error: 'שליחת קוד האימות ב-SMS ובאימייל נכשלה. נסה שנית.',
      });
      return;
    }

    const maskedEmail = maskEmailAddress(email);
    res.status(200).json({
      message: `לא ניתן היה לשלוח את הקוד ב-SMS, ולכן קוד אימות בן 4 ספרות נשלח לכתובת האימייל הרשומה (${maskedEmail}). הקוד תקף ל-10 דקות.`,
    });
  } catch (error) {
    console.error('requestAccountDeletionOtp failed:', error);
    res.status(500).json({ error: 'שליחת קוד האימות נכשלה. נסה שנית.' });
  }
};

export const deleteMyAccount = async (req: Request, res: Response, _next: NextFunction): Promise<void> => {
  try {
    const parsedId = (req as any).user?.userId || (req as any).user?.id;
    const userId = Number(parsedId);

    if (!userId || isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    const inputCode = String(req.body?.code || '').trim();
    if (!/^\d{4}$/.test(inputCode)) {
      res.status(400).json({ error: 'יש להזין קוד אימות בן 4 ספרות שנשלח אליך ב-SMS או באימייל.' });
      return;
    }

    const otpRecord = accountDeletionOtpStore.get(userId);
    if (!otpRecord || Date.now() > otpRecord.expiresAt) {
      accountDeletionOtpStore.delete(userId);
      res.status(400).json({ error: 'קוד האימות פג תוקף או שלא נשלח. אנא בקש קוד חדש.' });
      return;
    }

    if (otpRecord.attempts >= 5) {
      accountDeletionOtpStore.delete(userId);
      res.status(429).json({ error: 'חרגת ממספר הניסיונות המותר. אנא בקש קוד אימות חדש.' });
      return;
    }

    if (otpRecord.code !== inputCode) {
      otpRecord.attempts += 1;
      res.status(400).json({ error: 'קוד האימות שהוזן שגוי. אנא נסה שנית.' });
      return;
    }

    const userExists = await prisma.user.findUnique({ where: { id: userId } });
    if (!userExists) {
      accountDeletionOtpStore.delete(userId);
      res.status(404).json({ error: 'משתמש זה אינו קיים עוד במערכת.' });
      return;
    }

    if (userExists.role === 'SUPER_ADMIN') {
      res.status(403).json({ error: 'לא ניתן למחוק את חשבון מנהל המערכת. יש להעביר את הבעלות על המערכת לבעלים חדש.' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      const ownedBusinesses = await tx.business.findMany({
        where: { ownerId: userId },
        select: { id: true },
      });
      const businessIds = ownedBusinesses.map((business) => business.id);

      const ownedServices = businessIds.length
        ? await tx.service.findMany({
            where: { businessId: { in: businessIds } },
            select: { id: true },
          })
        : [];
      const serviceIds = ownedServices.map((service) => service.id);

      const ownedStaff = businessIds.length
        ? await tx.staff.findMany({
            where: { businessId: { in: businessIds } },
            select: { id: true },
          })
        : [];
      const staffIds = ownedStaff.map((member) => member.id);

      const appointmentFilters = [
        { clientId: userId },
        ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
        ...(serviceIds.length ? [{ serviceId: { in: serviceIds } }] : []),
        ...(staffIds.length ? [{ staffId: { in: staffIds } }] : []),
      ];

      const doomedAppointments = await tx.appointment.findMany({
        where: { OR: appointmentFilters },
        select: { id: true },
      });
      const appointmentIds = doomedAppointments.map((appointment) => appointment.id);

      if (appointmentIds.length) {
        await tx.review.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
      }
      await tx.review.deleteMany({
        where: {
          OR: [
            { clientId: userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
      });

      const txAny = tx as any;
      if (typeof txAny.waitlist?.deleteMany === 'function') {
        await txAny.waitlist.deleteMany({
          where: {
            OR: [
              { clientId: userId },
              ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
            ],
          },
        });
      }

      if (appointmentIds.length) {
        await tx.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
      }

      const doomedPackages = await tx.clientPackage.findMany({
        where: {
          OR: [
            { clientId: userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
        select: { id: true },
      });
      const packageIds = doomedPackages.map((pkg) => pkg.id);
      if (packageIds.length) {
        await tx.appointment.updateMany({
          where: { clientPackageId: { in: packageIds } },
          data: { clientPackageId: null },
        });
        await tx.clientPackage.deleteMany({ where: { id: { in: packageIds } } });
      }

      await tx.clientNote.deleteMany({
        where: {
          OR: [
            { clientId: userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
      });
      await tx.signedForm.deleteMany({
        where: {
          OR: [
            { clientId: userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
      });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.favorite.deleteMany({
        where: {
          OR: [
            { userId },
            ...(businessIds.length ? [{ businessId: { in: businessIds } }] : []),
          ],
        },
      });
      await tx.passkey.deleteMany({ where: { userId } });

      if (businessIds.length) {
        await tx.invoice.deleteMany({ where: { businessId: { in: businessIds } } });
        await tx.platformPayment.deleteMany({ where: { businessId: { in: businessIds } } });
        await tx.blockedTime.deleteMany({
          where: {
            OR: [
              { businessId: { in: businessIds } },
              ...(staffIds.length ? [{ staffId: { in: staffIds } }] : []),
            ],
          },
        });

        if (serviceIds.length) {
          await tx.review.deleteMany({
            where: { appointment: { serviceId: { in: serviceIds } } },
          });
          await tx.appointment.deleteMany({ where: { serviceId: { in: serviceIds } } });
          await tx.clientPackage.updateMany({
            where: { serviceId: { in: serviceIds } },
            data: { serviceId: null },
          });
          await tx.servicePackage.updateMany({
            where: { serviceId: { in: serviceIds } },
            data: { serviceId: null },
          });
          for (const serviceId of serviceIds) {
            await tx.service.update({
              where: { id: serviceId },
              data: { staff: { set: [] } },
            });
          }
        }

        await tx.clientPackage.updateMany({
          where: { servicePackage: { businessId: { in: businessIds } } },
          data: { servicePackageId: null },
        });
        await tx.servicePackage.deleteMany({ where: { businessId: { in: businessIds } } });

        if (staffIds.length) {
          await tx.appointment.updateMany({
            where: { staffId: { in: staffIds } },
            data: { staffId: null },
          });
          await tx.staffWorkingHours.deleteMany({ where: { staffId: { in: staffIds } } });
          await tx.staffBreak.deleteMany({ where: { staffId: { in: staffIds } } });
          await tx.staff.deleteMany({ where: { id: { in: staffIds } } });
        }

        await tx.service.deleteMany({ where: { businessId: { in: businessIds } } });
        await tx.workingHours.deleteMany({ where: { businessId: { in: businessIds } } });
        await tx.business.deleteMany({ where: { id: { in: businessIds } } });
      }

      await tx.staff.updateMany({
        where: { userId },
        data: { userId: null },
      });

      await tx.user.delete({ where: { id: userId } });
    }, { timeout: 20000 });

    accountDeletionOtpStore.delete(userId);
    res.status(200).json({ message: 'החשבון והמידע נמחקו לצמיתות בהצלחה.' });
  } catch (error) {
    console.error('deleteMyAccount failed:', error);
    res.status(500).json({ error: 'מחיקת החשבון נכשלה. הנתונים לא הוסרו. נסה שנית.' });
  }
};

export const getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = Number((req as any).user?.userId || (req as any).user?.id);
    if (!userId || Number.isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        secondaryPhone: true,
        secondaryEmail: true,
        role: true,
        createdAt: true,
      },
    });
    if (!user) {
      res.status(404).json({ error: 'החשבון לא נמצא.' });
      return;
    }

    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = Number((req as any).user?.userId || (req as any).user?.id);
    const { name, phone, email } = req.body;
    const role = String((req as any).user?.role || '');

    if (!userId || isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    if (!name || !phone) {
      res.status(400).json({ error: 'שם ומספר טלפון הם שדות חובה.' });
      return;
    }

    const phoneProblem = mobilePhoneError(String(phone));
    if (phoneProblem) {
      res.status(400).json({ error: phoneProblem });
      return;
    }
    const dataToUpdate: any = { name: String(name).trim(), phone: String(phone).trim() };
    if (email !== undefined && email && String(email).trim() !== '') {
      const profileEmailProblem = emailError(String(email), true);
      if (profileEmailProblem) {
        res.status(400).json({ error: profileEmailProblem });
        return;
      }
      dataToUpdate.email = String(email).trim().toLowerCase();
    } else if (email !== undefined) {
      dataToUpdate.email = null;
    }

    if (role === 'SUPER_ADMIN' && Object.prototype.hasOwnProperty.call(req.body, 'secondaryPhone')) {
      const trimmed = String(req.body.secondaryPhone || '').trim();
      if (!trimmed) {
        dataToUpdate.secondaryPhone = null;
      } else {
        const secondaryPhoneProblem = mobilePhoneError(trimmed);
        if (secondaryPhoneProblem) {
          res.status(400).json({ error: secondaryPhoneProblem });
          return;
        }
        dataToUpdate.secondaryPhone = trimmed.slice(0, 20);
      }
    }

    if (role === 'SUPER_ADMIN' && Object.prototype.hasOwnProperty.call(req.body, 'secondaryEmail')) {
      const trimmedEmail = String(req.body.secondaryEmail || '').trim().toLowerCase();
      if (!trimmedEmail) {
        dataToUpdate.secondaryEmail = null;
      } else {
        const secondaryEmailProblem = emailError(trimmedEmail, true);
        if (secondaryEmailProblem) {
          res.status(400).json({ error: secondaryEmailProblem });
          return;
        }
        dataToUpdate.secondaryEmail = trimmedEmail;
      }
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: dataToUpdate,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        secondaryPhone: true,
        secondaryEmail: true,
        role: true
      }
    });

    if (updatedUser.role === 'STAFF') {
      await prisma.staff.updateMany({
        where: { userId: updatedUser.id },
        data: { name: updatedUser.name },
      });
    }

    if (updatedUser.role === 'SUPER_ADMIN') {
      try {
        const { resolvePlatformSupportContact } = await import('../Utils/supportDesk');
        const contact = await resolvePlatformSupportContact();
        if (contact.phone) {
          await prisma.systemSettings.upsert({
            where: { id: 1 },
            update: { supportPhone: contact.phone },
            create: { id: 1, supportPhone: contact.phone },
          });
        }
      } catch (syncError) {
        console.error('support phone sync failed:', syncError);
      }
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error('JWT_SECRET is missing from the environment variables.');
    }

    const token = jwt.sign(
      { userId: updatedUser.id, role: updatedUser.role },
      jwtSecret,
      { expiresIn: sessionExpiresIn(updatedUser.role) }
    );

    res.status(200).json({
      message: 'הפרופיל עודכן בהצלחה',
      user: updatedUser,
      token
    });
  } catch (error) {
    next(error);
  }
  
};

export const updatePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = Number((req as any).user?.userId || (req as any).user?.id);
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');

    if (!userId || isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'יש להזין את הסיסמה הנוכחית ואת הסיסמה החדשה.' });
      return;
    }

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'הסיסמה החדשה חייבת להכיל לפחות 6 תווים.' });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      res.status(404).json({ error: 'החשבון לא נמצא.' });
      return;
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, user.password);
    if (!isCurrentValid) {
      res.status(400).json({ error: 'הסיסמה הנוכחית שגויה.' });
      return;
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    res.status(200).json({ message: 'הסיסמה עודכנה בהצלחה.' });
  } catch (error) {
    next(error);
  }
};

export const transferSystemOwnership = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userId = Number((req as any).user?.userId || (req as any).user?.id);
    if (!userId || Number.isNaN(userId)) {
      res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
      return;
    }

    if (req.body?.confirmTransfer !== true) {
      res.status(400).json({ error: 'יש לאשר במפורש את העברת הבעלות על המערכת.' });
      return;
    }

    const newOwnerName = String(req.body?.newOwnerName || '').trim();
    const newOwnerPhone = String(req.body?.newOwnerPhone || '').trim();
    const newOwnerEmail = String(req.body?.newOwnerEmail || '').trim().toLowerCase();
    const newOwnerPassword = String(req.body?.newOwnerPassword || '');
    const currentPassword = String(req.body?.currentPassword || '');
    const phoneDigits = normalizePhone(newOwnerPhone);

    if (newOwnerName.length < 2) {
      res.status(400).json({ error: 'יש להזין את השם המלא של הבעלים החדש.' });
      return;
    }
    if (phoneDigits.length < 9 || phoneDigits.length > 15) {
      res.status(400).json({ error: 'מספר הטלפון הנייד של הבעלים החדש אינו תקין.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newOwnerEmail)) {
      res.status(400).json({ error: 'כתובת האימייל של הבעלים החדש אינה תקינה.' });
      return;
    }
    if (newOwnerPassword.length < 6) {
      res.status(400).json({ error: 'הסיסמה החדשה חייבת להכיל לפחות 6 תווים.' });
      return;
    }
    if (!currentPassword) {
      res.status(400).json({ error: 'יש להזין את הסיסמה הנוכחית של מנהל המערכת.' });
      return;
    }

    const current = await prisma.user.findUnique({ where: { id: userId } });
    if (!current || current.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'רק מנהל המערכת הראשי יכול להעביר בעלות.' });
      return;
    }

    const passwordMatches = await bcrypt.compare(currentPassword, current.password);
    if (!passwordMatches) {
      res.status(400).json({ error: 'הסיסמה הנוכחית שגויה.' });
      return;
    }

    const phoneOwner = await prisma.user.findFirst({
      where: { phone: { in: phoneLookupCandidates(newOwnerPhone) } },
      select: { id: true },
    });
    const emailOwner = await prisma.user.findUnique({
      where: { email: newOwnerEmail },
      select: { id: true },
    });
    if ((phoneOwner && phoneOwner.id === current.id) || (emailOwner && emailOwner.id === current.id)) {
      res.status(400).json({ error: 'לא ניתן להעביר את הבעלות אל החשבון הנוכחי.' });
      return;
    }
    if (phoneOwner || emailOwner) {
      res.status(400).json({ error: 'הטלפון או האימייל כבר רשומים במערכת. יש לבחור פרטים חדשים לבעלים החדש.' });
      return;
    }

    const hashedPassword = await bcrypt.hash(newOwnerPassword, 10);
    await prisma.$transaction(async (tx) => {
      await tx.user.create({
        data: {
          name: newOwnerName.slice(0, 80),
          email: newOwnerEmail,
          phone: newOwnerPhone.slice(0, 20),
          password: hashedPassword,
          role: 'SUPER_ADMIN',
          secondaryPhone: current.secondaryPhone,
          secondaryEmail: current.secondaryEmail,
        },
      });
      await tx.user.update({
        where: { id: current.id },
        data: {
          role: 'CLIENT',
          secondaryPhone: null,
          secondaryEmail: null,
        },
      });
    });

    try {
      const { resolvePlatformSupportContact } = await import('../Utils/supportDesk');
      const contact = await resolvePlatformSupportContact();
      if (contact.phone) {
        await prisma.systemSettings.upsert({
          where: { id: 1 },
          update: { supportPhone: contact.phone },
          create: { id: 1, supportPhone: contact.phone },
        });
      }
    } catch (syncError) {
      console.error('support contact sync after ownership transfer failed:', syncError);
    }

    void recordPlatformActivity({
      sourceKey: `ownership-transfer:${current.id}:${Date.now()}`,
      eventType: 'TRANSFER',
      title: 'העברת בעלות על המערכת',
      detail: `הבעלות הועברה אל ${newOwnerName}`,
    });

    res.status(200).json({
      message: 'הבעלות על המערכת הועברה בהצלחה. העסקים, המנויים ונתוני הפלטפורמה נשמרו. יש להתחבר עם חשבון הבעלים החדש.',
    });
  } catch (error) {
    next(error);
  }
};

const passwordResetStore = new BoundedCache<string, { code: string; userId: number; attempts: number; expiresAt: number }>({
  maxEntries: AUTH_STORE_MAX,
  defaultTtlMs: PASSWORD_RESET_TTL_MS,
});

export const requestPasswordReset = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const identifier = String(req.body.identifier || '').trim();
    if (!identifier) {
      res.status(400).json({ error: 'יש להזין מספר טלפון נייד או כתובת אימייל.' });
      return;
    }

    const digits = normalizePhone(identifier);
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { phone: identifier },
          ...(digits.length >= 9 ? [{ phone: digits }] : []),
          { email: identifier.toLowerCase() },
        ],
      },
    });

    if (!user) {
      res.status(404).json({ error: 'לא נמצא חשבון התואם לפרטים שהוזנו במערכת.' });
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const storeKey = String(user.id);
    passwordResetStore.set(storeKey, {
      code,
      userId: user.id,
      attempts: 0,
      expiresAt: Date.now() + PASSWORD_RESET_TTL_MS,
    }, PASSWORD_RESET_TTL_MS);

    await NotificationService.sendExternalMessage(
      user.phone,
      `קוד אימות לאיפוס סיסמה ב-SmartQueue: ${code} (תקף ל-10 דקות)`
    );

    const isSmsConfigured = Boolean(process.env.SMS_WEBHOOK_URL || process.env.CALLMEBOT_APIKEY);
    const maskedPhone = user.phone.length >= 4 ? `***-***-${user.phone.slice(-4)}` : user.phone;

    res.status(200).json({
      resetTokenKey: storeKey,
      message: isSmsConfigured
        ? `קוד אימות בן 6 ספרות נשלח למספר הטלפון הרשום (${maskedPhone}).`
        : `מצב בדיקה (${maskedPhone}): קוד האיפוס שלך הוא ${code}`,
    });
  } catch (error) {
    next(error);
  }
};
export const confirmPasswordReset = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const resetTokenKey = String(req.body.resetTokenKey || '').trim();
    const inputCode = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');

    if (!resetTokenKey || !inputCode || !newPassword) {
      res.status(400).json({ error: 'יש למלא את קוד האימות ואת הסיסמה החדשה.' });
      return;
    }

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'הסיסמה החדשה חייבת להכיל לפחות 6 תווים.' });
      return;
    }

    const record = passwordResetStore.get(resetTokenKey);
    if (!record || Date.now() > record.expiresAt) {
      passwordResetStore.delete(resetTokenKey);
      res.status(400).json({ error: 'קוד האימות פג תוקף או לא נמצא. אנא בקש קוד חדש.' });
      return;
    }

    if (record.attempts >= 5) {
      passwordResetStore.delete(resetTokenKey);
      res.status(429).json({ error: 'חרגת ממספר הניסיונות המותר. אנא בקש קוד איפוס חדש.' });
      return;
    }

    if (record.code !== inputCode) {
      record.attempts += 1;
      res.status(400).json({ error: `קוד האימות שגוי (ניסיון ${record.attempts} מתוך 5).` });
      return;
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: record.userId },
      data: { password: hashedPassword },
    });

    passwordResetStore.delete(resetTokenKey);
    res.status(200).json({ message: 'הסיסמה עודכנה בהצלחה! כעת ניתן להתחבר עם הסיסמה החדשה.' });
  } catch (error) {
    next(error);
  }
};
