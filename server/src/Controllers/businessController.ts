// server/src/Controllers/businessController.ts — חלק 1 מתוך 2
import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import prisma from '../Config/db';
import { createPlatformSubscriptionLink, getGatewayPricing, hasOwnClearing, tierMonthlyPrice } from '../Services/paymentGatewayService';
import {
  buildPaymentReceipt,
  buildSubscriptionQuote,
  isPaidCycleActive,
  jerusalemMonthKey,
  packPaymentNotes,
  parsePendingDowngrade,
  parseSmsBundle,
  purchasedSmsQuantity,
  settleExpiredPaidCycle,
  type QuoteSelection,
} from '../Services/subscriptionCycle';
import {
  assertSmsInventoryOrAlert,
  inspectSmsInventory,
  listBusinessReceipts,
  settleSuccessfulPayment,
} from '../Services/platformBillingService';
import { serializeReceipt } from '../Services/digitalReceiptService';
import { CloudinaryService } from '../Services/cloudinaryService';
import { attachReviewStats } from './reviewController';
import { ensureRuntimeColumns } from '../Services/schemaEnsure';
import { NotificationService } from '../Services/notificationService';
import { notifySuperAdmins } from '../Services/adminNotificationService';
import { AvailabilityCache } from '../Services/availabilityCache';
import { QueueService } from '../Services/queueService';
import {
  appendOwnerMessage,
  loadBusinessConversation,
  markOwnerSupportRead,
  createOwnerSupportAutoReply,
  publicSupportContact,
  resolvePlatformSupportContact,
} from '../Utils/supportDesk';
import { resolveIncomingSupportImage, SupportImageError, supportTextError } from '../Utils/supportImage';
import {
  bankAccountError,
  bankBranchError,
  cardNumberError,
  checkNumberError,
  cvvError,
  expiryError,
  israeliIdError,
  mobilePhoneError,
} from '../Utils/inputValidation';

const JERUSALEM_DATE_KEY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export class BusinessController {


  /**
   * 2. הוספת שירות חדש לעסק
   * POST /api/business/:id/services
   */
  public static async addService(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const { name, price, durationMinutes } = req.body;
      const ownerId = Number((req as any).user?.userId);
      const minutes = Math.round(Number(durationMinutes));

      if (!name || !price || !Number.isFinite(minutes) || minutes < 5 || minutes > 480) {
        res.status(400).json({ error: 'יש להזין שם, מחיר ומשך שירות בין 5 ל-480 דקות.' });
        return;
      }

      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'Access denied. You are not the owner of this business.' });
        return;
      }

      const newService = await prisma.service.create({
        data: {
          name,
          price: Number(price),
          durationMinutes: minutes,
          businessId
        }
      });

      res.status(201).json({ message: 'New custom service registered successfully.', service: newService });
    } catch (error) {
      next(error);
    }
  }
  // server/src/Controllers/businessController.ts — חלק 2 מתוך 2 (המשך ישיר לחלק 1)
  /**
   * 3. שליפת פרטי העסק יחד עם כל השירותים ושעות הפעילות שלו
   * GET /api/business/:id
   */
  /**
 * 3. שליפת פרטי העסק יחד עם כל השירותים, שעות הפעילות והצוות הדינמי שלו
 * GET /api/business/:id
 */
  public static async getBusinessProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);

      if (!businessId || isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא חוקי.' });
        return;
      }

      let businessProfile = null;

      try {
        // ניסיון ראשון: שליפת העסק כולל כל הישויות והצוות הדינמי החדש
        businessProfile = await prisma.business.findUnique({
          where: { id: businessId },
          include: {
            owner: { select: { phone: true } },
            services: true,
            workingHours: true,
            staff: {
              include: {
                workingHours: true,
                breaks: true,
                services: { select: { id: true, name: true, price: true, durationMinutes: true } }
              }
            }
          }
        });
      } catch (prismaError) {

        // הגנה מפני קריסה: אם טבלת ה-staff עדיין לא סונכרנה פיזית, נבצע שליפה בסיסית ללא קריסה
        const basicProfile = await prisma.business.findUnique({
          where: { id: businessId },
          include: {
            owner: { select: { phone: true } },
            services: true,
            workingHours: true
          }
        });

        if (basicProfile) {
          businessProfile = {
            ...basicProfile,
            staff: [] // החזרת מערך ריק זמני כדי לא לקרוס
          };
        }
      }

      if (!businessProfile) {
        res.status(404).json({ error: 'פרופיל העסק המבוקש לא נמצא במערכת.' });
        return;
      }

      const ownerPhone = String((businessProfile as any).owner?.phone || '').trim();
      const contactPhone = String(businessProfile.contactPhone || '').trim() || ownerPhone;

      const publicBusiness = { ...businessProfile, contactPhone: contactPhone || null } as any;
      delete publicBusiness.owner;
      delete publicBusiness.clearingApiKey;
      delete publicBusiness.clearingPageCode;
      delete publicBusiness.googleRefreshToken;
      delete publicBusiness.kioskDisplayPin;
      if (Array.isArray(publicBusiness.staff)) {
        publicBusiness.staff = publicBusiness.staff.map((member: any) => {
          const { googleRefreshToken: _hiddenToken, ...safeMember } = member;
          void _hiddenToken;
          return safeMember;
        });
      }
      const [businessWithRatings] = await attachReviewStats([publicBusiness]);
      res.status(200).json({ business: businessWithRatings });
    } catch (error) {
      next(error); // העברה בטוחה ל-Middleware המרכזי
    }
  }

  public static async getMyBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'Unauthorized. Missing authentication token.' });
        return;
      }

      let businessProfile: any = null;

      try {
        businessProfile = await prisma.business.findFirst({
          where: { ownerId },
          include: {
            services: true,
            workingHours: true,
            staff: {
              include: {
                workingHours: true,
                breaks: true,
                services: true
              }
            }
          }
        });
      } catch (prismaErr) {
        console.error('Full staff include failed, falling back to basic staff:', prismaErr);
        businessProfile = await prisma.business.findFirst({
          where: { ownerId },
          include: {
            services: true,
            workingHours: true,
            staff: true
          }
        });
      }

      if (!businessProfile) {
        res.status(404).json({ error: 'No business found for this user.', hasBusiness: false });
        return;
      }

      const addonOn = Boolean(businessProfile.hasWaitingRoomAddon || businessProfile.hasKioskAddon);
      if (addonOn && !/^\d{4}$/.test(String(businessProfile.kioskDisplayPin || ''))) {
        const kioskDisplayPin = String(crypto.randomInt(0, 10000)).padStart(4, '0');
        await prisma.business.update({
          where: { id: businessProfile.id },
          data: { kioskDisplayPin },
        });
        businessProfile.kioskDisplayPin = kioskDisplayPin;
      }

      if (
        businessProfile?.id &&
        businessProfile.subscriptionPaidUntil &&
        businessProfile.pendingDowngradeJson &&
        new Date(businessProfile.subscriptionPaidUntil).getTime() <= Date.now()
      ) {
        const settled = await settleExpiredPaidCycle(businessProfile.id);
        if (settled) businessProfile = { ...businessProfile, ...settled };
      }
      const safeOwnerBusiness: any = {
        ...businessProfile,
        googleConnected: Boolean(businessProfile.googleRefreshToken),
        hasOwnClearing: Boolean(
          String(businessProfile.clearingApiKey || '').trim() &&
          String(businessProfile.clearingPageCode || '').trim()
        ),
      };
      delete safeOwnerBusiness.googleRefreshToken;
      delete safeOwnerBusiness.clearingApiKey;
      if (Array.isArray(safeOwnerBusiness.staff)) {
        safeOwnerBusiness.staff = safeOwnerBusiness.staff.map((member: any) => {
          const { googleRefreshToken: staffToken, ...safeMember } = member;
          return { ...safeMember, googleConnected: Boolean(staffToken) };
        });
      }
      res.status(200).json({
        business: safeOwnerBusiness,
        hasBusiness: true,
        addonPrices: {
          waitingRoomAddonPrice: 0,
          kioskAddonPrice: 0,
        },
      });
    } catch (error) {
      next(error);
    }
  }



  /**
   * 5. מחיקת פרופיל העסק וכל הנתונים המקושרים אליו (ביטול רישום)
   * DELETE /api/business/delete-my-business
   */
  /**
  * 5. מחיקת פרופיל העסק וכל הנתונים המקושרים אליו (ביטול רישום)
  * DELETE /api/business/delete-my-business
  */
  public static async deleteBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // 🔥 התיקון: חילוץ המזהה המדויק לפי ה-userId המסונכרן מהטוקן
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'Unauthorized. Missing authentication token.' });
        return;
      }

      // מציאת העסק השייך למנהל המחובר
      const business = await prisma.business.findFirst({ where: { ownerId } });
      if (!business) {
        res.status(404).json({ error: 'No business profile found for this user.' });
        return;
      }

      // ביצוע מחיקה מדורגת ובטוחה של כל התלויות למניעת שגיאות קשרי ישויות בפריזמה
      await prisma.$transaction(async (tx) => {
        await tx.workingHours.deleteMany({ where: { businessId: business.id } });
        await tx.service.deleteMany({ where: { businessId: business.id } });
        await tx.appointment.deleteMany({ where: { businessId: business.id } });
        await tx.business.delete({ where: { id: business.id } });
      });

      res.status(200).json({ message: 'Business profile and all associated data deleted successfully.' });
    } catch (error) {
      next(error);
    }
  }


  /**
 * שליפת כל העסקים כולל תמונת פרופיל ושירותים לדף הבית
 * GET /api/business
 */
  public static async getAllBusinesses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const now = new Date();
      const businesses = await prisma.business.findMany({
        where: {
          subscriptionStatus: { not: 'SUSPENDED' },
          NOT: {
            AND: [
              { subscriptionStatus: 'TRIAL' },
              { trialEndsAt: { lt: now } },
            ],
          },
        },
        select: {
          id: true,
          name: true,
          address: true,
          contactPhone: true,
          category: true,
          imageUrl: true,
          latitude: true,
          longitude: true,
          services: {
            select: {
              id: true,
              name: true,
              price: true,
            },
          },
          owner: { select: { phone: true } },
        },
      });

      const publicBusinesses = businesses.map(({ owner, contactPhone, ...business }) => ({
        ...business,
        contactPhone: String(contactPhone || '').trim() || String(owner?.phone || '').trim() || null,
      }));
      const businessesWithRatings = await attachReviewStats(publicBusinesses);

      res.status(200).json({ businesses: businessesWithRatings });
    } catch (error) {
      next(error);
    }
  }


  private static async geocodeAddress(address: string): Promise<{ latitude: number | null; longitude: number | null }> {
    try {
      if (!address || address.trim() === '') return { latitude: null, longitude: null };
      const encoded = encodeURIComponent(`${address}, Israel`);
      const url = `https://openstreetmap.org{encoded}&limit=1`;

      const response = await fetch(url, {
        headers: { 'User-Agent': 'SmartQueueApp/1.0' }
      });
      const data = await response.json();

      if (Array.isArray(data) && data.length > 0) {
        return {
          latitude: parseFloat(data[0].lat),
          longitude: parseFloat(data[0].lon)
        };
      }
      return { latitude: null, longitude: null };
    } catch (err) {
      console.error('Geocoding failed:', err);
      return { latitude: null, longitude: null };
    }
  }


  /**
   * 7. עדכון פרטי ותמונת העסק של המנהל המחובר + עדכון קואורדינטות GPS לפי הכתובת
   * PUT /api/business/update-my-business
   */
  public static async updateBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { name, category, address, imageUrl, cancellationHours, reminderLeadHours, smartBiEnabled, smsEnabled, maxNoShowsAllowed, flashDiscountPercent, minAdvanceMinutes, maxAdvanceDays, bookingOpenUntil, waitlistCutoffMinutes, contactPhone } = req.body;

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'Unauthorized. Missing authentication token.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId } });
      if (!business) {
        res.status(404).json({ error: 'No business profile found for this user.' });
        return;
      }

      let coords = { latitude: business.latitude, longitude: business.longitude };
      if (address && (address !== business.address || !business.latitude || !business.longitude)) {
        coords = await BusinessController.geocodeAddress(address);
      }
      const uploadedBusinessImage = await CloudinaryService.uploadImageIfNeeded(imageUrl, 'smart-queue/businesses');

      const dataToUpdate: any = {
        name,
        category,
        address,
        imageUrl: uploadedBusinessImage,

        latitude: coords.latitude,
        longitude: coords.longitude
      };

      if (typeof cancellationHours === 'number' && cancellationHours >= 0) {
        dataToUpdate.cancellationHours = cancellationHours;
      }

      const leadHours = Number(reminderLeadHours);
      if ([1, 2, 3].includes(leadHours)) {
        dataToUpdate.reminderLeadHours = leadHours;
      }

      if (typeof smartBiEnabled === 'boolean') {
        dataToUpdate.smartBiEnabled = smartBiEnabled;
      }

      if (typeof smsEnabled === 'boolean') {
        dataToUpdate.smsEnabled = smsEnabled;
      }

      const noShowLimit = Number(maxNoShowsAllowed);
      if ([1, 2, 3, 5].includes(noShowLimit)) {
        dataToUpdate.maxNoShowsAllowed = noShowLimit;
      }

      const flashDiscount = Number(flashDiscountPercent);
      if ([0, 10, 15, 20, 25].includes(flashDiscount)) {
        dataToUpdate.flashDiscountPercent = flashDiscount;
      }

      const advanceMinutes = Number(minAdvanceMinutes);
      if ([0, 30, 60, 120, 180].includes(advanceMinutes)) {
        dataToUpdate.minAdvanceMinutes = advanceMinutes;
      }

      if (maxAdvanceDays !== undefined && maxAdvanceDays !== null && maxAdvanceDays !== '') {
        const advanceDays = Number(maxAdvanceDays);
        if ([14, 30, 60, 90].includes(advanceDays)) {
          dataToUpdate.maxAdvanceDays = advanceDays;
        }
      }

      if (bookingOpenUntil !== undefined && bookingOpenUntil !== null && String(bookingOpenUntil).trim() !== '') {
        const openUntil = QueueService.normalizeIsoDate(bookingOpenUntil);
        if (!openUntil) {
          res.status(400).json({ error: 'תאריך פתיחת היומן אינו תקין.' });
          return;
        }
        dataToUpdate.bookingOpenUntil = openUntil;
      }

      const cutoffMinutes = Number(waitlistCutoffMinutes);
      if ([30, 60, 120, 180].includes(cutoffMinutes)) {
        dataToUpdate.waitlistCutoffMinutes = cutoffMinutes;
      }

      if (req.body?.revenueCalculationMode !== undefined) {
        const mode = String(req.body.revenueCalculationMode || '');
        if (mode !== 'TIME_PASSED' && mode !== 'INVOICES_ONLY') {
          res.status(400).json({ error: 'אופן חישוב ההכנסות אינו תקין.' });
          return;
        }
        dataToUpdate.revenueCalculationMode = mode;
      }

      if (typeof contactPhone === 'string') {
        const trimmedPhone = contactPhone.trim();
        if (!trimmedPhone) {
          dataToUpdate.contactPhone = null;
        } else {
          const phoneDigits = trimmedPhone.replace(/\D/g, '');
          if (phoneDigits.length < 9 || phoneDigits.length > 15) {
            res.status(400).json({ error: 'מספר הטלפון של העסק אינו תקין.' });
            return;
          }
          dataToUpdate.contactPhone = trimmedPhone.slice(0, 20);
        }
      }

      const updatedBusiness = await prisma.business.update({
        where: { id: business.id },
        data: dataToUpdate,
        include: { services: true, workingHours: true }
      });

      res.status(200).json({ message: 'Business profile updated successfully.', business: updatedBusiness });
    } catch (error) {
      next(error);
    }
  }


  public static async createBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { name, category, address, imageUrl, workingHours } = req.body;

      const ownerId = Number((req as any).user?.userId);

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'Unauthorized. Invalid or missing user authentication.' });
        return;
      }

      if (!name || !category || !address) {
        res.status(400).json({ error: 'Missing business information: name, category, and address are required.' });
        return;
      }

      // תרגום אוטומטי של כתובת העסק לקואורדינטות GPS בעת ההקמה
      const coords = await BusinessController.geocodeAddress(address);
      const uploadedBusinessImage = await CloudinaryService.uploadImageIfNeeded(imageUrl, 'smart-queue/businesses');
      const sysSettings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
      const normalizedDefault = String(sysSettings?.defaultBusinessStatus || 'TRIAL').trim().toUpperCase();
      const initialStatus = normalizedDefault === 'SUSPENDED' ? 'SUSPENDED' : 'TRIAL';
      const trialDays = sysSettings?.defaultTrialDays ?? 14;
      const trialEndsAt =
        initialStatus === 'TRIAL'
          ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000)
          : null;

      const defaultHours = workingHours || Array.from({ length: 7 }, (_, day) => ({
        day,
        isOpen: day !== 6,
        openTime: '09:00',
        closeTime: '17:00',
        breakStart: '13:00',
        breakEnd: '14:00'
      }));

      const result = await prisma.$transaction(async (tx) => {
        const newBusiness = await tx.business.create({
          data: {
            name,
            category,
            address,
            imageUrl: uploadedBusinessImage,
            subscriptionStatus: initialStatus,
            trialEndsAt,

            ownerId,
            latitude: coords.latitude,
            longitude: coords.longitude
          }
        });

        await tx.workingHours.createMany({
          data: defaultHours.map((hours: { day: number; isOpen: boolean; openTime: string; closeTime: string; breakStart: string; breakEnd: string }) => ({
            day: Number(hours.day),
            isOpen: Boolean(hours.isOpen),
            openTime: hours.openTime,
            closeTime: hours.closeTime,
            breakStart: hours.breakStart,
            breakEnd: hours.breakEnd,
            businessId: newBusiness.id,
          })),
        });

        return await tx.business.findUnique({
          where: { id: newBusiness.id },
          include: { services: true, workingHours: true }
        });
      }, { timeout: 20000 });

      const updatedUser = await prisma.user.findUnique({
        where: { id: ownerId },
        select: { id: true, name: true, email: true, phone: true, role: true }
      });

      if (result?.name) {
        void notifySuperAdmins({
          title: 'עסק חדש נרשם לפלטפורמה',
          message: `העסק "${result.name}" נרשם למערכת.`,
          type: 'REGISTRATION',
          link: '/admin',
          skipExternal: true,
          dedupeMinutes: 30,
        });
      }

      res.status(201).json({
        message: 'Business profile created successfully with working hours constraints.',
        business: result,
        user: updatedUser,
        hasBusiness: true
      });
    } catch (error) {
      next(error);
    }
  }

  /**
 * 8. הוספת איש צוות/עובד חדש לעסק בצורה חסינה (כולל שיוך שירותים)
 * POST /api/business/:id/staff
 */
  public static async addStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const { name, imageUrl, serviceIds = [] } = req.body;
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!businessId || isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      if (!name || name.trim() === '') {
        res.status(400).json({ error: 'שם העובד הוא שדה חובה.' });
        return;
      }

      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לבצע פעולה זו.' });
        return;
      }
      const uploadedStaffImage = await CloudinaryService.uploadImageIfNeeded(imageUrl, 'smart-queue/staff');

      let verifiedServiceIds: number[] = [];
      if (Array.isArray(serviceIds) && serviceIds.length > 0) {
        const requestedIds = Array.from(new Set(serviceIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)));
        if (requestedIds.length > 0) {
          const ownedServices = await prisma.service.findMany({
            where: { id: { in: requestedIds }, businessId },
            select: { id: true },
          });
          if (ownedServices.length !== requestedIds.length) {
            res.status(403).json({ error: 'אחד או יותר מהשירותים שנבחרו אינם שייכים לעסק זה.' });
            return;
          }
          verifiedServiceIds = ownedServices.map((s) => s.id);
        }
      }

      const newStaff = await prisma.staff.create({
        data: {
          name: name.trim(),
          imageUrl: uploadedStaffImage,

          businessId: businessId,
          ...(verifiedServiceIds.length > 0 && {
            services: {
              connect: verifiedServiceIds.map((id) => ({ id }))
            }
          })
        },
        include: { services: true }
      });

      res.status(201).json({ message: 'העובד התווסף בהצלחה לעסק', staff: newStaff });
    } catch (error) {
      next(error);
    }
  }

  private static minutesToClock(totalMinutes: number): string {
    if (totalMinutes >= 1440) return '00:00';
    const safe = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
    return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
  }

  /**
   * מצמצם משמרות והפסקות של כל אנשי הצוות אל תוך שעות העסק החדשות.
   * 00:00 כשעת סיום נחשב ל-1440 (סוף היום). משמרת ביום סגור, או משמרת שאורכה 0 אחרי הכיווץ, נכבית.
   */
  private static async clampStaffSchedulesToBusinessHours(
    tx: {
      staff: { findMany: (args: any) => Promise<any[]> };
      staffWorkingHours: { update: (args: any) => Promise<any> };
      staffBreak: { update: (args: any) => Promise<any>; delete: (args: any) => Promise<any> };
    },
    businessId: number,
    workingHours: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>
  ): Promise<void> {
    const staffMembers = await tx.staff.findMany({
      where: { businessId },
      include: { workingHours: true, breaks: true },
    });

    for (const member of staffMembers) {
      const openWindows = new Map<number, { open: number; close: number }>();

      for (const shift of member.workingHours || []) {
        const dayNum = Number(shift.day);
        if (!shift.isOpen) continue;

        const businessDay = workingHours.find((hours) => Number(hours.day) === dayNum);
        const deactivate = async () => {
          await tx.staffWorkingHours.update({
            where: { id: shift.id },
            data: { isOpen: false },
          });
        };

        if (!businessDay || !businessDay.isOpen) {
          await deactivate();
          continue;
        }

        const bizOpen = QueueService.clockToMinutes(String(businessDay.openTime || ''));
        const bizClose = QueueService.clockToMinutes(String(businessDay.closeTime || ''), true);
        if (Number.isNaN(bizOpen) || Number.isNaN(bizClose) || bizOpen >= bizClose) {
          await deactivate();
          continue;
        }

        let openMin = QueueService.clockToMinutes(String(shift.openTime || ''));
        let closeMin = QueueService.clockToMinutes(String(shift.closeTime || ''), true);
        if (Number.isNaN(openMin)) openMin = bizOpen;
        if (Number.isNaN(closeMin)) closeMin = bizClose;
        if (openMin < bizOpen) openMin = bizOpen;
        if (closeMin > bizClose) closeMin = bizClose;

        if (openMin >= closeMin) {
          await deactivate();
          continue;
        }

        openWindows.set(dayNum, { open: openMin, close: closeMin });
        await tx.staffWorkingHours.update({
          where: { id: shift.id },
          data: {
            isOpen: true,
            openTime: BusinessController.minutesToClock(openMin),
            closeTime: BusinessController.minutesToClock(closeMin),
          },
        });
      }

      for (const brk of member.breaks || []) {
        const window = openWindows.get(Number(brk.day));
        if (!window) {
          await tx.staffBreak.delete({ where: { id: brk.id } });
          continue;
        }

        let start = QueueService.clockToMinutes(String(brk.startTime || ''));
        let end = QueueService.clockToMinutes(String(brk.endTime || ''), true);
        if (Number.isNaN(start) || Number.isNaN(end)) {
          await tx.staffBreak.delete({ where: { id: brk.id } });
          continue;
        }
        if (start < window.open) start = window.open;
        if (end > window.close) end = window.close;
        if (start >= end) {
          await tx.staffBreak.delete({ where: { id: brk.id } });
          continue;
        }

        await tx.staffBreak.update({
          where: { id: brk.id },
          data: {
            startTime: BusinessController.minutesToClock(start),
            endTime: BusinessController.minutesToClock(end),
          },
        });
      }
    }
  }

  /**
* 9. עדכון מערך שעות הפעילות והאילוצים של העסק
* PUT /api/business/:id/working-hours
*/
  public static async updateWorkingHours(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const { workingHours } = req.body;
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!businessId || isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      // אימות בעלות על העסק
      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך מורשה לעדכן את שעות הפעילות של עסק זה.' });
        return;
      }

      const daysNames = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
      if (Array.isArray(workingHours)) {
        for (const hours of workingHours) {
          if (!hours?.isOpen) continue;
          const dayNum = Number(hours.day);
          const openMin = QueueService.clockToMinutes(String(hours.openTime || ''));
          const closeMin = QueueService.clockToMinutes(String(hours.closeTime || ''), true);
          if (Number.isNaN(openMin) || Number.isNaN(closeMin) || openMin >= closeMin) {
            res.status(400).json({ error: `שעת הסיום חייבת להיות מאוחרת משעת ההתחלה ביום ${daysNames[dayNum]}.` });
            return;
          }
        }
      }

      // עדכון בתוך טרנזקציה: מחיקת השעות הישנות, הזרקת החדשות, וכיווץ משמרות העובדים לטווח החדש
      await prisma.$transaction(async (tx) => {
        await tx.workingHours.deleteMany({ where: { businessId } });

        for (const hours of workingHours) {
          await tx.workingHours.create({
            data: {
              day: Number(hours.day),
              isOpen: Boolean(hours.isOpen),
              openTime: hours.openTime,
              closeTime: hours.closeTime,
              breakStart: hours.breakStart || null,
              breakEnd: hours.breakEnd || null,
              businessId
            }
          });
        }

        await BusinessController.clampStaffSchedulesToBusinessHours(tx, businessId, workingHours);
      });

      AvailabilityCache.invalidate(businessId);
      res.status(200).json({
        message: 'שעות הפעילות עודכנו בהצלחה במערכת.',
        scheduleRevision: AvailabilityCache.current(businessId),
      });
    } catch (error) {
      next(error);
    }
  }
  /**
  * 10. עדכון שירות קיים במחירון העסק
  * PUT /api/business/services/:serviceId
  */
  public static async updateService(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const serviceId = Number(req.params.serviceId);
      const { name, price, durationMinutes } = req.body;
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const service = await prisma.service.findUnique({
        where: { id: serviceId },
        include: { business: true }
      });

      if (!service || service.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לעדכן שירות זה.' });
        return;
      }

      const nextDuration = durationMinutes !== undefined ? Math.round(Number(durationMinutes)) : service.durationMinutes;
      if (!Number.isFinite(nextDuration) || nextDuration < 5 || nextDuration > 480) {
        res.status(400).json({ error: 'משך השירות חייב להיות בין 5 ל-480 דקות.' });
        return;
      }

      const updated = await prisma.service.update({
        where: { id: serviceId },
        data: {
          name: name || service.name,
          price: price !== undefined ? Number(price) : service.price,
          durationMinutes: nextDuration
        }
      });

      res.status(200).json({ message: 'השירות עודכן בהצלחה במחירון.', service: updated });
    } catch (error) {
      next(error);
    }
  }

  /**
 * 11. מחיקת שירות ממחירון העסק בצורה אחראית (חסימה אם קיימים תורים פעילים)
 * DELETE /api/business/services/:serviceId
 */
  public static async deleteService(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const serviceId = Number(req.params.serviceId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!serviceId || isNaN(serviceId)) {
        res.status(400).json({ error: 'מזהה שירות לא תקין.' });
        return;
      }

      // 1. שליפת השירות לבדיקת בעלות
      const service = await prisma.service.findUnique({
        where: { id: serviceId },
        include: { business: true }
      });

      if (!service || service.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה למחוק שירות זה.' });
        return;
      }

      // 2. 🔥 הבדיקה העסקית: האם קיימים תורים פעילים (שאינם מבוטלים) המשויכים לשירות זה?
      const activeAppointments = await prisma.appointment.findFirst({
        where: {
          serviceId: serviceId,
          status: { notIn: ['CANCELED', 'NO_SHOW'] }
        }
      });

      if (activeAppointments) {
        res.status(400).json({
          error: 'לא ניתן למחוק את השירות מכיוון שקיימים תורים פעילים המשויכים אליו. באחריותך לבטל או להעביר את התורים של הלקוחות לפני הסרת השירות מהמערכת.'
        });
        return;
      }

      // 3. אם אין תורים פעילים, מוחקים בבטחה (כולל ניקוי היסטוריית תורים מבוטלים במידה ויש)
      await prisma.$transaction(async (tx) => {
        await tx.appointment.deleteMany({ where: { serviceId: serviceId } });
        await tx.service.delete({ where: { id: serviceId } });
      });

      res.status(200).json({ message: 'השירות הוסר בהצלחה מהמחירון.' });
    } catch (error) {
      next(error);
    }
  }
  public static async updateStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const staffId = Number(req.params.staffId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { name, imageUrl, serviceIds } = req.body;

      if (!staffId || Number.isNaN(staffId)) {
        res.status(400).json({ error: 'מזהה עובד לא תקין.' });
        return;
      }

      const existingStaff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { business: { select: { id: true, ownerId: true } } },
      });
      if (!existingStaff || existingStaff.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לעדכן עובד זה.' });
        return;
      }

      let verifiedServiceIds: number[] | undefined;
      if (Array.isArray(serviceIds)) {
        const requestedIds = Array.from(new Set(serviceIds.map(Number).filter((id) => Number.isFinite(id) && id > 0)));
        if (requestedIds.length > 0) {
          const ownedServices = await prisma.service.findMany({
            where: { id: { in: requestedIds }, businessId: existingStaff.businessId },
            select: { id: true },
          });
          if (ownedServices.length !== requestedIds.length) {
            res.status(403).json({ error: 'אחד או יותר מהשירותים שנבחרו אינם שייכים לעסק זה.' });
            return;
          }
          verifiedServiceIds = ownedServices.map((s) => s.id);
        } else {
          verifiedServiceIds = [];
        }
      }

      const uploadedStaffImage = await CloudinaryService.uploadImageIfNeeded(imageUrl, 'smart-queue/staff');

      const updatedStaff = await prisma.staff.update({
        where: { id: staffId },
        data: {
          name,
          imageUrl: uploadedStaffImage,

          ...(verifiedServiceIds !== undefined && {
            services: {
              set: verifiedServiceIds.map((id) => ({ id }))
            }
          })
        },
        include: { services: true }
      });

      const { googleRefreshToken: _hiddenStaffToken, ...safeStaff } = updatedStaff as any;
      void _hiddenStaffToken;
      res.status(200).json({ message: 'Staff member updated successfully', staff: safeStaff });
    } catch (error) {
      next(error);
    }
  }


  /**
   * מחיקת איש צוות מהמערכת
   * DELETE /api/business/staff/:staffId
   */
  public static async deleteStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const staffId = Number(req.params.staffId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!staffId || Number.isNaN(staffId)) {
        res.status(400).json({ error: 'מזהה עובד לא תקין.' });
        return;
      }

      const existingStaff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { business: { select: { ownerId: true } } },
      });
      if (!existingStaff || existingStaff.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה למחוק עובד זה.' });
        return;
      }

      await prisma.staff.delete({
        where: { id: staffId }
      });

      res.status(200).json({ message: 'Staff member deleted successfully' });
    } catch (error) {
      next(error);
    }
  }
  /**
* עדכון משמרות והפסקות לעובד ספציפי (עם אכיפה קשיחה מול שעות הפתיחה של העסק)
* PUT /api/business/staff/:staffId/working-hours
*/
  public static async updateStaffWorkingHours(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const staffId = Number(req.params.staffId);
      const { workingHours, breaks = [] } = req.body;
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!staffId || isNaN(staffId)) {
        res.status(400).json({ error: 'מזהה עובד לא תקין.' });
        return;
      }

      const staffMember = await prisma.staff.findUnique({
        where: { id: staffId },
        include: {
          business: { include: { workingHours: true } }
        }
      });

      if (!staffMember || staffMember.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לעדכן עובד זה.' });
        return;
      }

      const daysNames = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

      // 1. בדיקה ששעות העובד לא חורגות משעות הפתיחה והסגירה של העסק
      for (const hours of workingHours) {
        const dayNum = Number(hours.day);
        const businessDay = staffMember.business.workingHours.find(bh => bh.day === dayNum);

        if (hours.isOpen) {
          if (!businessDay || !businessDay.isOpen) {
            res.status(400).json({ error: `לא ניתן להגדיר משמרת ביום ${daysNames[dayNum]} כי העסק סגור.` });
            return;
          }
          const openMin = QueueService.clockToMinutes(String(hours.openTime || ''));
          const closeMin = QueueService.clockToMinutes(String(hours.closeTime || ''), true);
          const bizOpen = QueueService.clockToMinutes(String(businessDay.openTime || ''));
          const bizClose = QueueService.clockToMinutes(String(businessDay.closeTime || ''), true);
          if (Number.isNaN(openMin) || Number.isNaN(closeMin) || Number.isNaN(bizOpen) || Number.isNaN(bizClose) || openMin < bizOpen || closeMin > bizClose) {
            res.status(400).json({
              error: `שעות העובד ביום ${daysNames[dayNum]} (${hours.openTime}-${hours.closeTime}) חורגות משעות העסק (${businessDay.openTime}-${businessDay.closeTime}).`
            });
            return;
          }
          if (openMin >= closeMin) {
            res.status(400).json({ error: `שעת הסיום חייבת להיות מאוחרת משעת ההתחלה ביום ${daysNames[dayNum]}.` });
            return;
          }
        }
      }

      // 2. בדיקה שכל ההפסקות נמצאות בתוך שעות המשמרת של העובד
      for (const brk of breaks) {
        const dayNum = Number(brk.day);
        const staffDay = workingHours.find((h: any) => Number(h.day) === dayNum);

        if (!staffDay || !staffDay.isOpen) {
          res.status(400).json({ error: `לא ניתן להגדיר הפסקה ביום ${daysNames[dayNum]} שבו העובד אינו עובד.` });
          return;
        }
        const breakStart = QueueService.clockToMinutes(String(brk.startTime || ''));
        const breakEnd = QueueService.clockToMinutes(String(brk.endTime || ''), true);
        const shiftOpen = QueueService.clockToMinutes(String(staffDay.openTime || ''));
        const shiftClose = QueueService.clockToMinutes(String(staffDay.closeTime || ''), true);
        if (Number.isNaN(breakStart) || Number.isNaN(breakEnd) || Number.isNaN(shiftOpen) || Number.isNaN(shiftClose) || breakStart < shiftOpen || breakEnd > shiftClose || breakStart >= breakEnd) {
          res.status(400).json({
            error: `הפסקה (${brk.startTime}-${brk.endTime}) ביום ${daysNames[dayNum]} חייבת להיות בתוך משמרת העובד (${staffDay.openTime}-${staffDay.closeTime}).`
          });
          return;
        }
      }

      // 3. שמירה אטומית של המשמרות וההפסקות
      await prisma.$transaction(async (tx) => {
        await tx.staffWorkingHours.deleteMany({ where: { staffId } });
        await tx.staffBreak.deleteMany({ where: { staffId } });

        for (const hours of workingHours) {
          await tx.staffWorkingHours.create({
            data: {
              staffId,
              day: Number(hours.day),
              isOpen: Boolean(hours.isOpen),
              openTime: hours.openTime || '09:00',
              closeTime: hours.closeTime || '17:00'
            }
          });
        }

        for (const brk of breaks) {
          await tx.staffBreak.create({
            data: {
              staffId,
              day: Number(brk.day),
              startTime: brk.startTime,
              endTime: brk.endTime
            }
          });
        }
      });

      AvailabilityCache.invalidate(staffMember.businessId);
      res.status(200).json({
        message: 'משמרות והפסקות העובד עודכנו בהצלחה.',
        scheduleRevision: AvailabilityCache.current(staffMember.businessId),
      });
    } catch (error) {
      next(error);
    }
  }


  /**
   * Full business cards for Favorites.tsx, plus ids for Home.tsx.
   * Always arrays — an empty list is [] with HTTP 200, never an error.
   */
  private static async loadUserFavorites(userId: number): Promise<{
    favorites: Array<{
      id: number;
      name: string;
      category: string;
      address: string;
      imageUrl: string | null;
      ownerId: number;
      latitude: number | null;
      longitude: number | null;
      createdAt: Date;
      updatedAt: Date;
      averageRating: number | null;
      totalReviews: number;
    }>;
    favoriteIds: number[];
  }> {
    const rows = await prisma.favorite.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        business: {
          select: {
            id: true,
            name: true,
            category: true,
            address: true,
            imageUrl: true,
            ownerId: true,
            latitude: true,
            longitude: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    const favorites = rows
      .map((row) => row.business)
      .filter((business): business is NonNullable<typeof business> => Boolean(business));
    const favoritesWithRatings = await attachReviewStats(favorites);

    return {
      favorites: favoritesWithRatings,
      favoriteIds: favoritesWithRatings.map((business) => business.id),
    };
  }

  /**
 * הוספת עסק לרשימת המועדפים של המשתמש
 * POST /api/business/:id/favorite
 */
  public static async addToFavorites(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // 🔥 תיקון השגיאה: המרה מפורשת למחרוזת חלקה למניעת ts(2345)
      const businessId = parseInt(String(req.params.id), 10);
      const userId = Number((req as any).user?.userId || (req as any).user?.id);

      if (isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      // בדיקה אם העסק כבר קיים במועדפים
      const existing = await prisma.favorite.findUnique({
        where: {
          userId_businessId: { userId, businessId }
        }
      });

      if (existing) {
        res.status(200).json({ message: 'העסק כבר נמצא ברשימת המועדפים שלך.' });
        return;
      }

      // יצירת רשומת מועדף חדשה
      await prisma.favorite.create({
        data: { userId, businessId }
      });

      res.status(201).json({ message: 'העסק הוסף למועדפים בהצלחה!' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * הסרת עסק מרשימת המועדפים של המשתמש
   * DELETE /api/business/:id/favorite
   */
  public static async removeFromFavorites(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // 🔥 תיקון השגיאה: המרה מפורשת למחרוזת חלקה למניעת ts(2345)
      const businessId = parseInt(String(req.params.id), 10);
      const userId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!Number.isInteger(businessId) || businessId <= 0 || !Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }

      await prisma.favorite.deleteMany({
        where: { userId, businessId }
      });

      const { favorites, favoriteIds } = await BusinessController.loadUserFavorites(userId);

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        message: 'העסק הוסר מהמועדפים בהצלחה.',
        favorites,
        favoriteIds
      });
    } catch (error) {
      next(error);
    }
  }

  /**
 * שליפת כל העסקים השמורים במועדפים של הלקוח המחובר (עבור דף הבית)
 * GET /api/business/my-favorites
 */
  public static async getMyFavorites(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      const { favorites, favoriteIds } = await BusinessController.loadUserFavorites(userId);

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ favorites, favoriteIds });
    } catch (error) {
      next(error);
    }
  }
  /**
 * שליפת כל חסימות הזמן וימי החופשה של העסק
 * GET /api/business/:id/blocked-times
 */
  public static async getBlockedTimes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const blockedTimes = await prisma.blockedTime.findMany({
        where: { businessId },
        include: { staff: { select: { id: true, name: true } } },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }]
      });
      res.status(200).json({ blockedTimes });
    } catch (error) {
      next(error);
    }
  }

  /**
   * ביטול תורים פעילים שנופלים על ימי סגירה, בלי לפגוע בציון האמינות, ושליחת הודעה ללקוח.
   */
  private static async cancelAppointmentsClosedByOwner(
    business: { id: number; name: string },
    closureDates: Date[],
    reason: string | null
  ): Promise<number> {
    if (closureDates.length === 0) return 0;

    const keys = new Set(
      closureDates.map((value) => {
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      })
    );

    const sorted = [...closureDates].sort((a, b) => a.getTime() - b.getTime());
    const windowStart = new Date(sorted[0]);
    windowStart.setDate(windowStart.getDate() - 2);
    windowStart.setHours(0, 0, 0, 0);
    const windowEnd = new Date(sorted[sorted.length - 1]);
    windowEnd.setDate(windowEnd.getDate() + 2);
    windowEnd.setHours(23, 59, 59, 999);

    const localKey = (value: Date) => {
      const date = new Date(value);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };

    const appointments = await prisma.appointment.findMany({
      where: {
        businessId: business.id,
        status: { in: ['CONFIRMED', 'PENDING'] },
        date: { gte: windowStart, lte: windowEnd },
      },
      include: {
        client: { select: { id: true, name: true, phone: true, email: true } },
        service: { select: { name: true } },
      },
    });

    const affected = appointments.filter((appointment) => {
      const when = new Date(appointment.date);
      return keys.has(QueueService.jerusalemDateKey(when)) || keys.has(localKey(when));
    });

    if (affected.length === 0) return 0;

    const packageRefunds = new Map<number, number>();
    for (const appointment of affected) {
      if (appointment.clientPackageId) {
        packageRefunds.set(appointment.clientPackageId, (packageRefunds.get(appointment.clientPackageId) || 0) + 1);
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.appointment.updateMany({
        where: { id: { in: affected.map((appointment) => appointment.id) } },
        data: { status: 'CANCELED' },
      });
      if (packageRefunds.size > 0) {
        await Promise.all(
          Array.from(packageRefunds.entries()).map(([packageId, count]) =>
            tx.clientPackage.update({
              where: { id: packageId },
              data: { remainingSessions: { increment: count } },
            }),
          ),
        );
      }
    });

    const reasonLine = reason ? ` סיבת הסגירה: ${reason}.` : '';
    await Promise.allSettled(
      affected
        .filter((appointment) => Boolean(appointment.clientId))
        .map((appointment) => {
          const dateLabel = QueueService.formatJerusalemDotted(new Date(appointment.date));
          const serviceName = appointment.service?.name || 'טיפול';
          return NotificationService.notifyUser({
            userId: appointment.clientId!,
            businessId: business.id,
            phone: appointment.client?.phone,
            email: appointment.client?.email,
            title: 'התור בוטל — העסק סגור',
            message: `שלום ${appointment.client?.name || ''}, התור שלך ב-${business.name} ל-${serviceName} בתאריך ${dateLabel} בשעה ${appointment.startTime} בוטל כי העסק סגור בתאריך זה.${reasonLine} הביטול אינו נספר נגד ציון האמינות שלך.`,
            type: 'CANCEL',
          });
        }),
    );

    return affected.length;
  }

  /**
   * הוספת חסימת זמן / חופשה נקודתית לעסק או לעובד ספציפי
   * POST /api/business/:id/blocked-times
   */
  public static async addBlockedTime(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const { staffId, date, startDate, endDate, startTime, endTime, reason, isFullDay } = req.body;

      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה לבצע פעולה זו.' });
        return;
      }

      const parseDay = (value: unknown): Date | null => {
        const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!match) return null;
        const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        if (Number.isNaN(parsed.getTime())) return null;
        parsed.setHours(0, 0, 0, 0);
        return parsed;
      };

      const rangeRequested = Boolean(startDate || endDate);
      let rangeStart = parseDay(startDate || date);
      let rangeEnd = parseDay(endDate || startDate || date);

      if (!rangeStart || !rangeEnd) {
        res.status(400).json({ error: 'יש לבחור תאריך או טווח תאריכים לסגירה.' });
        return;
      }

      if (rangeEnd < rangeStart) {
        const swap = rangeStart;
        rangeStart = rangeEnd;
        rangeEnd = swap;
      }

      const note = reason ? String(reason).trim() : null;
      const closureDates: Date[] = [];
      if (rangeRequested || isFullDay) {
        const cursor = new Date(rangeStart);
        while (cursor <= rangeEnd && closureDates.length < 120) {
          closureDates.push(new Date(cursor));
          cursor.setDate(cursor.getDate() + 1);
        }
        if (cursor <= rangeEnd) {
          res.status(400).json({ error: 'ניתן לסמן עד 120 ימים ברצף.' });
          return;
        }
      }

      if (closureDates.length > 0) {
        const saved = await prisma.$transaction(async (tx) => {
          const rows = [];
          for (const targetDate of closureDates) {
            const dayEnd = new Date(targetDate);
            dayEnd.setHours(23, 59, 59, 999);
            const existing = await tx.blockedTime.findFirst({
              where: {
                businessId,
                staffId: null,
                startTime: '00:00',
                endTime: '23:59',
                date: { gte: targetDate, lte: dayEnd },
              },
            });
            if (existing) {
              const updated = note
                ? await tx.blockedTime.update({
                    where: { id: existing.id },
                    data: { reason: note },
                    include: { staff: { select: { id: true, name: true } } },
                  })
                : existing;
              rows.push(updated);
              continue;
            }
            rows.push(await tx.blockedTime.create({
              data: {
                businessId,
                staffId: null,
                date: targetDate,
                startTime: '00:00',
                endTime: '23:59',
                reason: note,
              },
              include: { staff: { select: { id: true, name: true } } },
            }));
          }
          return rows;
        });

        AvailabilityCache.invalidate(businessId);
        const canceledAppointments = await BusinessController.cancelAppointmentsClosedByOwner(
          business,
          closureDates,
          note
        );
        res.status(201).json({
          message: canceledAppointments > 0
            ? `ימי הסגירה נשמרו. ${canceledAppointments} תורים בוטלו והלקוחות קיבלו הודעה.`
            : 'ימי הסגירה נשמרו ביומן והתאריכים נחסמו לקביעת תורים.',
          blockedTimes: saved,
          blockedTime: saved[0] || null,
          canceledAppointments,
          scheduleRevision: AvailabilityCache.current(businessId),
        });
        return;
      }

      const finalStart = startTime;
      const finalEnd = endTime;

      if (!finalStart || !finalEnd || finalStart >= finalEnd) {
        res.status(400).json({ error: 'טווח השעות לחסימה אינו תקין.' });
        return;
      }

      let verifiedStaffId: number | null = null;
      if (staffId) {
        const ownedStaff = await prisma.staff.findFirst({
          where: { id: Number(staffId), businessId },
          select: { id: true },
        });
        if (!ownedStaff) {
          res.status(403).json({ error: 'איש הצוות שנבחר אינו שייך לעסק זה.' });
          return;
        }
        verifiedStaffId = ownedStaff.id;
      }

      const created = await prisma.blockedTime.create({
        data: {
          businessId,
          staffId: verifiedStaffId,
          date: rangeStart,
          startTime: finalStart,
          endTime: finalEnd,
          reason: note
        },
        include: { staff: { select: { id: true, name: true } } }
      });

      AvailabilityCache.invalidate(businessId);
      res.status(201).json({
        message: 'החסימה נשמרה בהצלחה ביומן.',
        blockedTime: created,
        scheduleRevision: AvailabilityCache.current(businessId),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מחיקת חסימת זמן קיימת
   * DELETE /api/business/blocked-times/:blockId
   */
  public static async deleteBlockedTime(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const blockId = Number(req.params.blockId);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const block = await prisma.blockedTime.findUnique({
        where: { id: blockId },
        include: { business: true }
      });

      if (!block || block.business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך מורשה למחוק חסימה זו.' });
        return;
      }

      await prisma.blockedTime.delete({ where: { id: blockId } });
      AvailabilityCache.invalidate(block.businessId);
      res.status(200).json({
        message: 'החסימה הוסרה בהצלחה.',
        scheduleRevision: AvailabilityCache.current(block.businessId),
      });
    } catch (error) {
      next(error);
    }
  }
  public static async getMyNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);

      if (!userId || Number.isNaN(userId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }

      await NotificationService.purgeExpiredNotifications(userId);

      const [notifications, schedules] = await Promise.all([
        prisma.notification.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        NotificationService.noticeSchedulesForUser(userId),
      ]);

      res.status(200).json({ notifications, schedules });
    } catch (error) {
      next(error);
    }
  }




  public static async markNotificationsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      await prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true }
      });
      res.status(200).json({ message: 'Notifications marked as read' });
    } catch (error) {
      next(error);
    }
  }
  public static async toggleMuteNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה.' });
        return;
      }

      const updated = await prisma.business.update({
        where: { id: businessId },
        data: { muteNotifications: !business.muteNotifications }
      });

      res.status(200).json({ muteNotifications: updated.muteNotifications });
    } catch (error) {
      next(error);
    }
  }

  public static async toggleSmsEnabled(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const businessId = Number(req.params.id);
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);

      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || business.ownerId !== ownerId) {
        res.status(403).json({ error: 'אינך בעל העסק המורשה.' });
        return;
      }

      const nextSmsEnabled = typeof req.body?.smsEnabled === 'boolean'
        ? req.body.smsEnabled
        : !business.smsEnabled;

      const updated = await prisma.business.update({
        where: { id: businessId },
        data: { smsEnabled: nextSmsEnabled },
      });

      res.status(200).json({
        smsEnabled: updated.smsEnabled,
        message: updated.smsEnabled ? 'שליחת מסרונים (SMS) ללקוחות הופעלה.' : 'שליחת מסרונים (SMS) ללקוחות כובתה.',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * פנייה ישירה מבעל העסק אל מנהל המערכת.
   * POST /api/business/contact-admin
   */
  public static async contactPlatformAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const message = String(req.body?.message || '').trim();

      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לשלוח פנייה.' });
        return;
      }

      let imageUrl: string | null = null;
      try {
        imageUrl = await resolveIncomingSupportImage(req.body?.image);
      } catch (error) {
        if (error instanceof SupportImageError) {
          res.status(400).json({ error: error.message });
          return;
        }
        throw error;
      }
      const textError = supportTextError(message, Boolean(imageUrl), 5);
      if (textError) {
        res.status(400).json({ error: textError });
        return;
      }

      const business = await prisma.business.findFirst({
        where: { ownerId },
        include: { owner: { select: { name: true, phone: true, email: true } } },
      });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }

      const body = [
        `עסק: ${business.name} (#${business.id})`,
        `סטטוס מנוי: ${business.subscriptionStatus}`,
        `בעל העסק: ${business.owner?.name || 'לא צוין'}`,
        `טלפון: ${business.owner?.phone || 'לא צוין'}`,
        `הודעות תזכורת שנשלחו החודש: ${business.smsUsedThisMonth}/${business.smsQuota}`,
        '',
        message || 'נשלחה תמונה בצ׳אט התמיכה.',
      ].join('\n');

      await appendOwnerMessage(business.id, ownerId, message, imageUrl);
      await createOwnerSupportAutoReply(business.id, message || 'בעל העסק שלח תמונה.');
      const [conversation, contact] = await Promise.all([
        loadBusinessConversation(business.id),
        resolvePlatformSupportContact(),
      ]);

      await notifySuperAdmins({
        title: '📩 פנייה מבעל עסק',
        message: `העסק "${business.name}" שלח פנייה חדשה למרכז התמיכה.\n${body}`,
        type: 'SUPPORT',
        link: '/admin?tab=support',
        skipExternal: false,
        sendSms: true,
        dedupeMinutes: 1,
      });

      res.status(200).json({
        message: 'הפנייה נשלחה למנהל המערכת.',
        contact: publicSupportContact(contact),
        ...conversation,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * שרשור התמיכה של בעל העסק מול מנהל המערכת, כולל פרטי הקשר החיצוניים.
   * GET /api/business/support-thread
   */
  public static async getSupportThread(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לצפות בפניות.' });
        return;
      }

      const business = await prisma.business.findFirst({
        where: { ownerId },
        select: { id: true },
      });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }

      await markOwnerSupportRead(business.id);
      const [conversation, contact] = await Promise.all([
        loadBusinessConversation(business.id),
        resolvePlatformSupportContact(),
      ]);

      res.status(200).json({
        contact: publicSupportContact(contact),
        ...conversation,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * פרטי סליקה ותעריף המנוי לפי חיבור Meshulam / Grow.
   * GET /api/business/clearing-settings
   */
  public static async getClearingSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לצפות בפרטי הסליקה.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }

      const pricing = await getGatewayPricing();
      const ownClearing = hasOwnClearing(business);
      res.status(200).json({
        clearingApiKey: business.clearingApiKey || '',
        clearingPageCode: business.clearingPageCode || '',
        clearingSandbox: business.clearingSandbox !== false,
        hasOwnClearing: ownClearing,
        monthlyFee: business.monthlyFee,
        feeSource: business.feeSource,
        tier: ownClearing ? 'OWN' : 'MANAGED',
        ...pricing,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * שמירת סליקה אישית ועדכון אוטומטי של תעריף המנוי.
   * PUT /api/business/clearing-credentials
   */
  public static async updateClearingCredentials(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לעדכן את פרטי הסליקה.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }

      const clearingApiKey = String(req.body?.clearingApiKey || '').trim() || null;
      const clearingPageCode = String(req.body?.clearingPageCode || '').trim() || null;
      const clearingSandbox = req.body?.clearingSandbox !== false;
      if ((clearingApiKey && !clearingPageCode) || (!clearingApiKey && clearingPageCode)) {
        res.status(400).json({ error: 'יש להזין גם מפתח סליקה וגם קוד עמוד, או להשאיר את שניהם ריקים.' });
        return;
      }

      const pricing = await getGatewayPricing();
      const ownClearing = Boolean(clearingApiKey && clearingPageCode);
      const monthlyFee = tierMonthlyPrice(ownClearing, pricing);

      const updated = await prisma.business.update({
        where: { id: business.id },
        data: {
          clearingApiKey,
          clearingPageCode,
          clearingSandbox,
          monthlyFee,
          feeSource: 'TIER',
        },
      });

      res.status(200).json({
        message: ownClearing
          ? 'פרטי הסליקה נשמרו והתעריף עודכן למסלול הסליקה העצמית.'
          : 'הסליקה האישית הוסרה והתעריף עודכן למסלול הסליקה המנוהלת.',
        business: {
          id: updated.id,
          monthlyFee: updated.monthlyFee,
          clearingApiKey: updated.clearingApiKey || '',
          clearingPageCode: updated.clearingPageCode || '',
          clearingSandbox: updated.clearingSandbox,
          hasOwnClearing: ownClearing,
          tier: ownClearing ? 'OWN' : 'MANAGED',
          feeSource: updated.feeSource,
          ...pricing,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * הפעלה או כיבוי של תוסף בודד בלי לטעון מחדש את כל המנוי.
   * PUT /api/business/addons
   */
  public static async updateAddons(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לעדכן תוספים.' });
        return;
      }

      const owned = await prisma.business.findFirst({ where: { ownerId } });
      if (!owned) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }
      const settled = await settleExpiredPaidCycle(owned.id);
      const business = settled || owned;

      const data: {
        hasWaitingRoomAddon?: boolean;
        hasKioskAddon?: boolean;
        kioskDisplayPin?: string;
        displayAccessEnabled?: boolean;
        pendingDowngradeJson?: string | null;
      } = {};
      const pending = parsePendingDowngrade(business.pendingDowngradeJson);
      let downgradeTouched = false;
      if (typeof req.body?.hasWaitingRoomAddon === 'boolean') {
        data.hasWaitingRoomAddon = req.body.hasWaitingRoomAddon;
        delete pending.waitingRoom;
        downgradeTouched = true;
      }
      if (typeof req.body?.hasKioskAddon === 'boolean') {
        data.hasKioskAddon = req.body.hasKioskAddon;
        delete pending.kiosk;
        downgradeTouched = true;
      }
      if (downgradeTouched) {
        data.pendingDowngradeJson = pending.waitingRoom === false || pending.kiosk === false
          ? JSON.stringify(pending)
          : null;
      }
      if (typeof req.body?.displayAccessEnabled === 'boolean') {
        data.displayAccessEnabled = req.body.displayAccessEnabled;
      }
      if (req.body?.kioskDisplayPin !== undefined) {
        const pin = String(req.body.kioskDisplayPin || '').trim();
        if (!/^\d{4}$/.test(pin)) {
          res.status(400).json({ error: 'קוד הגישה חייב להיות 4 ספרות.' });
          return;
        }
        data.kioskDisplayPin = pin;
      }
      const waitingOn = data.hasWaitingRoomAddon ?? business.hasWaitingRoomAddon;
      const kioskOn = data.hasKioskAddon ?? business.hasKioskAddon;
      const accessOn = data.displayAccessEnabled ?? business.displayAccessEnabled;
      if ((waitingOn || kioskOn || accessOn) && !data.kioskDisplayPin && !/^\d{4}$/.test(String(business.kioskDisplayPin || ''))) {
        data.kioskDisplayPin = String(crypto.randomInt(0, 10000)).padStart(4, '0');
      }
      if (Object.keys(data).length === 0) {
        res.status(400).json({ error: 'לא נבחר תוסף לעדכון.' });
        return;
      }

      const updated = await prisma.business.update({
        where: { id: business.id },
        data,
      });
      res.status(200).json({
        message: 'הממשק עודכן. מסך ההמתנה ועמדת הקיוסק כלולים בחבילה, ואפשר להפעיל או לכבות אותם בכל עת.',
        business: {
          id: updated.id,
          hasWaitingRoomAddon: updated.hasWaitingRoomAddon,
          hasKioskAddon: updated.hasKioskAddon,
          kioskDisplayPin: updated.kioskDisplayPin,
          displayAccessEnabled: updated.displayAccessEnabled,
          monthlyFee: updated.monthlyFee,
          subscriptionPaidUntil: updated.subscriptionPaidUntil,
          paidWaitingRoomAddon: updated.paidWaitingRoomAddon,
          paidKioskAddon: updated.paidKioskAddon,
          paidMonthlySmsQuota: updated.paidMonthlySmsQuota,
          pendingDowngradeJson: updated.pendingDowngradeJson,
          subscriptionStatus: updated.subscriptionStatus,
        },
        addonPrices: {
          waitingRoomAddonPrice: 0,
          kioskAddonPrice: 0,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  private static subscriptionView(business: any) {
    const copy = { ...business };
    delete copy.clearingApiKey;
    delete copy.clearingPageCode;
    delete copy.googleRefreshToken;
    return copy;
  }

  private static async ownerBusiness(req: Request, res: Response) {
    const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
    if (!ownerId || Number.isNaN(ownerId)) {
      res.status(401).json({ error: 'יש להתחבר כדי לנהל את המנוי.' });
      return null;
    }
    const business = await prisma.business.findFirst({
      where: { ownerId },
      include: { owner: { select: { id: true, name: true, phone: true, email: true } } },
    });
    if (!business) {
      res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
      return null;
    }
    const settled = await settleExpiredPaidCycle(business.id);
    return settled ? { ...business, ...settled, owner: business.owner } : business;
  }

  private static async finalizeOwnerPayment(paymentId: number) {
    const payment = await prisma.platformPayment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new Error('התקבול לא נמצא.');
    if (payment.status === 'PAID') {
      const settled = await settleSuccessfulPayment(payment.id);
      return { payment: settled.payment, business: settled.business, receipt: settled.receipt };
    }
    const ownerReport = payment.submittedBy === 'OWNER';
    const manualMethod = ['BANK_TRANSFER', 'BIT_PAYBOX', 'CHECK'].includes(payment.paymentMethod);
    if (ownerReport && manualMethod) {
      const blocked: any = new Error('דיווח העברה, ביט או צ׳ק ממתין לאישור מנהל המערכת.');
      blocked.statusCode = 403;
      throw blocked;
    }
    if (ownerReport && payment.paymentMethod === 'CREDIT' && process.env.NODE_ENV === 'production' && !payment.gatewayVerified) {
      const blocked: any = new Error('בעל עסק לא יכול להפעיל מנוי בלי אישור סליקה חתום או אישור מנהל המערכת.');
      blocked.statusCode = 403;
      throw blocked;
    }
    const settled = await settleSuccessfulPayment(payment.id, {
      gatewayVerified: payment.gatewayVerified || process.env.NODE_ENV !== 'production',
      gatewayTransactionId: payment.gatewayTransactionId || payment.referenceNumber,
    });
    return { payment: settled.payment, business: settled.business, receipt: settled.receipt };
  }

  /**
   * תעריף, פרטי קבלה ומצב מחזור התשלום של בעל העסק.
   * GET /api/business/subscription-billing
   */
  public static async getSubscriptionBilling(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;
      const selection: QuoteSelection = {
        includeWaitingRoom: Boolean(business.hasWaitingRoomAddon),
        includeKiosk: Boolean(business.hasKioskAddon),
        smsBundle: 'NONE',
      };
      const quote = await buildSubscriptionQuote(business, selection);
      const latestPayment = await prisma.platformPayment.findFirst({
        where: { businessId: business.id, submittedBy: 'OWNER' },
        orderBy: { createdAt: 'desc' },
      });
      const receipts = await listBusinessReceipts(business.id);
      const inventory = await inspectSmsInventory(0);
      res.status(200).json({
        quote,
        receiving: quote.receiving,
        business: BusinessController.subscriptionView(business),
        latestPayment,
        receipts,
        smsInventory: inventory.availableQty,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * קופת תשלום מנוי: אשראי מיידי, או דיווח העברה / ביט / צ׳ק שממתין לאישור.
   * POST /api/business/subscription-payment
   */
  public static async submitSubscriptionPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;

      const method = String(req.body?.method || '').toUpperCase();
      if (!['CREDIT', 'BANK_TRANSFER', 'BIT_PAYBOX', 'CHECK'].includes(method)) {
        res.status(400).json({ error: 'יש לבחור אופן תשלום.' });
        return;
      }

      const rawSmsQuantity = Number(req.body?.smsQuantity || 0);
      const smsQuantity = Number.isFinite(rawSmsQuantity) ? Math.floor(rawSmsQuantity) : -1;
      if (smsQuantity < 0 || smsQuantity > 10000) {
        res.status(400).json({ error: 'יש להזין כמות הודעות בין 1 ל-10000.' });
        return;
      }
      const smsOnly = Boolean(req.body?.smsOnly);
      if (smsOnly && smsQuantity < 1) {
        res.status(400).json({ error: 'יש לבחור כמות הודעות לרכישה.' });
        return;
      }
      const selection: QuoteSelection = {
        includeWaitingRoom: smsOnly ? false : Boolean(req.body?.includeWaitingRoom),
        includeKiosk: smsOnly ? false : Boolean(req.body?.includeKiosk),
        smsBundle: smsOnly ? 'NONE' : parseSmsBundle(req.body?.smsBundle),
        smsQuantity,
        smsOnly,
      };
      const quote = await buildSubscriptionQuote(business, selection);
      const smsQty = purchasedSmsQuantity(selection);
      if (smsQty > 0) {
        try {
          await assertSmsInventoryOrAlert(business, smsQty);
        } catch (inventoryError: any) {
          res.status(inventoryError.statusCode || 409).json({
            error: inventoryError.message,
            inventory: inventoryError.inventory || null,
          });
          return;
        }
      }
      if (smsOnly && quote.total <= 0) {
        res.status(400).json({ error: 'מחיר הודעת SMS לא הוגדר במחירון.' });
        return;
      }
      if (quote.total <= 0) {
        if (quote.scheduledRemoval.waitingRoom || quote.scheduledRemoval.kiosk) {
          const pending = {
            ...(quote.scheduledRemoval.waitingRoom ? { waitingRoom: false } : {}),
            ...(quote.scheduledRemoval.kiosk ? { kiosk: false } : {}),
          };
          const updated = await prisma.business.update({
            where: { id: business.id },
            data: { pendingDowngradeJson: JSON.stringify(pending) },
          });
          res.status(200).json({
            message: 'הסרת התוסף תיכנס לתוקף בסוף המחזור המוגן.',
            scheduled: true,
            activated: false,
            business: BusinessController.subscriptionView(updated),
            quote,
          });
          return;
        }
        res.status(400).json({ error: 'אין סכום לתשלום במחזור הנוכחי.' });
        return;
      }

      let referenceNumber = String(req.body?.referenceNumber || '').trim();
      let transferDate: Date | null = null;
      let dueDate: Date | null = null;
      let senderPhone: string | null = null;
      let payerName: string | null = null;
      let payerBusinessId: string | null = null;
      let installments = 1;
      let notes = 'תשלום מנוי';

      if (method === 'CREDIT') {
        payerName = String(req.body?.payerName || '').trim();
        payerBusinessId = String(req.body?.payerBusinessId || '').replace(/\D/g, '');
        const requested = Number(req.body?.installments);
        installments = Number.isFinite(requested) ? Math.min(12, Math.max(1, Math.round(requested))) : 1;
        const cardDigits = String(req.body?.cardNumber || '').replace(/\D/g, '');
        const cardLast4 = (cardDigits || String(req.body?.cardLast4 || referenceNumber)).replace(/\D/g, '').slice(-4);
        const idProblem = israeliIdError(payerBusinessId);
        const cardProblem = cardNumberError(cardDigits);
        const expiryProblem = expiryError(String(req.body?.expiry || ''));
        const cvvProblem = cvvError(String(req.body?.cvv || ''));
        if (payerName.length < 2) {
          res.status(400).json({ error: 'יש להזין שם מלא של בעל הכרטיס.' });
          return;
        }
        if (idProblem || cardProblem || expiryProblem || cvvProblem) {
          res.status(400).json({ error: idProblem || cardProblem || expiryProblem || cvvProblem });
          return;
        }
        referenceNumber = cardLast4.length === 4 ? cardLast4 : '';
        notes = packPaymentNotes('תשלום אשראי למנוי', {
          payerName,
          payerBusinessId,
          cardLast4,
          installments: String(installments),
        });
      }
      if (method === 'BANK_TRANSFER') {
        const declared = Number(req.body?.transferredAmount);
        const parsedDate = new Date(req.body?.transferDate);
        if (!req.body?.transferDate || Number.isNaN(parsedDate.getTime())) {
          res.status(400).json({ error: 'יש להזין תאריך העברה.' });
          return;
        }
        if (!Number.isFinite(declared) || Math.abs(declared - quote.total) > 0.5) {
          res.status(400).json({ error: 'הסכום שהועבר צריך להתאים לסכום החיוב.' });
          return;
        }
        if (referenceNumber.length < 2) {
          res.status(400).json({ error: 'יש להזין מספר אסמכתא.' });
          return;
        }
        transferDate = parsedDate;
        notes = packPaymentNotes('דיווח העברה בנקאית מבעל העסק', {
          transferDate: parsedDate.toISOString().slice(0, 10),
          transferredAmount: declared.toFixed(2),
          referenceNumber,
        });
      }
      if (method === 'BIT_PAYBOX') {
        senderPhone = String(req.body?.senderPhone || '').trim();
        const phoneProblem = mobilePhoneError(senderPhone);
        if (phoneProblem) {
          res.status(400).json({ error: phoneProblem });
          return;
        }
        if (referenceNumber.length < 2) {
          res.status(400).json({ error: 'יש להזין מספר אסמכתא.' });
          return;
        }
        notes = packPaymentNotes('דיווח ביט / פייבוקס מבעל העסק', {
          senderPhone,
          referenceNumber,
        });
      }
      if (method === 'CHECK') {
        payerName = String(req.body?.checkDrawer || '').trim();
        const checkBank = String(req.body?.checkBank || '').trim();
        const checkBranch = String(req.body?.checkBranch || '').trim();
        const checkAccount = String(req.body?.checkAccount || '').trim();
        const checkNumber = String(req.body?.checkNumber || '').trim();
        const dueInput = String(req.body?.checkDueDate || '').slice(0, 10);
        const parsedDue = new Date(`${dueInput}T12:00:00`);
        if (payerName.length < 2) {
          res.status(400).json({ error: 'יש להזין את שם המושך על גבי הצ׳ק.' });
          return;
        }
        if (checkBank.length < 2) {
          res.status(400).json({ error: 'יש להזין את שם הבנק.' });
          return;
        }
        const branchProblem = bankBranchError(checkBranch);
        const accountProblem = bankAccountError(checkAccount);
        const checkProblem = checkNumberError(checkNumber);
        if (branchProblem || accountProblem || checkProblem) {
          res.status(400).json({ error: branchProblem || accountProblem || checkProblem });
          return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dueInput) || Number.isNaN(parsedDue.getTime())) {
          res.status(400).json({ error: 'יש להזין תאריך פירעון.' });
          return;
        }
        referenceNumber = checkNumber;
        dueDate = parsedDue;
        notes = packPaymentNotes('תשלום בצ׳ק מבעל העסק', {
          checkDrawer: payerName,
          checkBank,
          checkBranch,
          checkAccount,
          checkNumber,
          checkDueDate: dueInput,
        });
      }

      let proofUrl: string | null = null;
      if (req.body?.proofImage) {
        try {
          proofUrl = await CloudinaryService.uploadImageIfNeeded(String(req.body.proofImage), 'smart-queue/payment-proofs');
        } catch {
          res.status(400).json({ error: 'העלאת צילום האישור נכשלה. אפשר לשלוח את הדיווח בלי צילום.' });
          return;
        }
      }

      const payment = await prisma.platformPayment.create({
        data: {
          businessId: business.id,
          amount: quote.total,
          paymentMethod: method,
          referenceNumber: referenceNumber || null,
          status: method === 'CREDIT' ? 'PENDING_GATEWAY' : 'PENDING_APPROVAL',
          billingMonth: jerusalemMonthKey(new Date()),
          dueDate,
          transferDate,
          senderPhone,
          payerName,
          payerBusinessId,
          proofUrl,
          smsBundle: selection.smsBundle,
          smsQuantity: smsQty,
          payerEmail: String(req.body?.payerEmail || business.owner?.email || '').trim() || null,
          lineItemsJson: JSON.stringify(quote.lines),
          submittedBy: 'OWNER',
          notes,
        },
      });

      if (method !== 'CREDIT') {
        res.status(201).json({
          message: 'הדיווח נשלח וממתין לאימות קופה.',
          activated: false,
          payment,
          quote,
          business: BusinessController.subscriptionView(business),
        });
        return;
      }

      try {
        const link = await createPlatformSubscriptionLink({
          paymentId: payment.id,
          amount: quote.total,
          payerName: payerName || business.owner?.name || business.name,
          payerPhone: business.owner?.phone,
          payerEmail: business.owner?.email,
          installments,
        });
        if (!link.immediate) {
          await prisma.platformPayment.update({
            where: { id: payment.id },
            data: { referenceNumber: link.gatewayProcessId || referenceNumber || null },
          });
          const sandboxWithoutLiveGateway = link.clearingMode === 'SANDBOX' && process.env.NODE_ENV === 'production';
          res.status(201).json({
            message: sandboxWithoutLiveGateway
              ? 'התשלום ממתין לאישור. המנוי לא יופעל בלי אישור סליקה חתום או אישור מנהל המערכת.'
              : 'ממשיכים לעמוד הסליקה המאובטח.',
            activated: false,
            paymentUrl: sandboxWithoutLiveGateway ? undefined : link.paymentUrl,
            payment,
            quote,
          });
          return;
        }
        const finalized = await BusinessController.finalizeOwnerPayment(payment.id);
        res.status(201).json({
          message: 'התשלום אושר והמנוי נעול ל-30 יום.',
          activated: true,
          payment: finalized.payment,
          receipt: finalized.receipt,
          business: BusinessController.subscriptionView(finalized.business),
          quote,
        });
      } catch (error: any) {
        await prisma.platformPayment.update({
          where: { id: payment.id },
          data: { status: 'FAILED' },
        });
        res.status(502).json({ error: error?.message || 'יצירת תשלום האשראי נכשלה.' });
      }
    } catch (error) {
      next(error);
    }
  }

  /**
   * סגירת תשלום אשראי אחרי חזרה מעמוד הסליקה, או שליפת מצב קיים.
   * POST /api/business/subscription-payment/:paymentId/confirm
   */
  public static async confirmSubscriptionPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;
      const paymentId = Number(req.params.paymentId);
      const payment = await prisma.platformPayment.findFirst({
        where: { id: paymentId, businessId: business.id },
      });
      if (!payment) {
        res.status(404).json({ error: 'התקבול לא נמצא.' });
        return;
      }
      if (payment.status === 'PENDING_APPROVAL' || payment.status === 'PENDING') {
        res.status(200).json({
          message: 'התקבול עדיין ממתין לאימות קופה.',
          activated: false,
          payment,
          business: BusinessController.subscriptionView(business),
        });
        return;
      }
      if (payment.status === 'FAILED' || String(req.body?.cancel || '') === '1') {
        res.status(200).json({ message: 'התשלום לא הושלם.', activated: false, payment });
        return;
      }
      const manualReport = ['BANK_TRANSFER', 'BIT_PAYBOX', 'CHECK'].includes(payment.paymentMethod);
      if (manualReport && payment.status !== 'PAID') {
        res.status(200).json({
          message: 'התקבול ממתין לאישור מנהל המערכת.',
          activated: false,
          payment,
          business: BusinessController.subscriptionView(business),
        });
        return;
      }
      if (payment.status === 'PENDING_GATEWAY' && process.env.NODE_ENV === 'production' && !payment.gatewayVerified) {
        res.status(200).json({
          message: 'המנוי יופעל רק אחרי אישור סליקה חתום או אחרי אישור מנהל המערכת.',
          activated: false,
          payment,
          business: BusinessController.subscriptionView(business),
        });
        return;
      }
      const finalized = await BusinessController.finalizeOwnerPayment(payment.id);
      res.status(200).json({
        message: 'המנוי משולם ומוגן.',
        activated: true,
        payment: finalized.payment,
        receipt: finalized.receipt,
        business: BusinessController.subscriptionView(finalized.business),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * קבלה להורדה אחרי תשלום שאושר.
   * GET /api/business/subscription-payment/:paymentId/receipt
   */
  public static async getSubscriptionReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;
      const paymentId = Number(req.params.paymentId);
      const payment = await prisma.platformPayment.findFirst({
        where: { id: paymentId, businessId: business.id, status: 'PAID' },
      });
      if (!payment) {
        res.status(404).json({ error: 'לא נמצאה קבלה לתשלום הזה.' });
        return;
      }
      const stored = await prisma.digitalReceipt.findUnique({ where: { paymentId: payment.id } });
      res.status(200).json({
        receipt: stored ? serializeReceipt(stored, business) : buildPaymentReceipt(payment, business),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * עדכון מסליקה חיה של Meshulam / Grow עבור תשלום מנוי.
   * POST /api/business/subscription-gateway-notify
   */
  public static async subscriptionGatewayNotify(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body || {};
      const data = body.data || {};
      const processId = String(body.processId || data.processId || body['data[processId]'] || '');
      const transactionId = String(
        body.transactionId || data.transactionId || body.asmachta || data.asmachta || processId || '',
      );
      const paymentHint = Number(body.cField1 || data.cField1 || body['data[cField1]'] || 0);
      const statusCode = String(body.statusCode || data.statusCode || body.status || data.status || '');
      if (!processId && !transactionId && !paymentHint) {
        res.status(400).json({ error: 'חסר מזהה עסקה.' });
        return;
      }
      const payment = await prisma.platformPayment.findFirst({
        where: {
          OR: [
            ...(transactionId ? [{ gatewayTransactionId: transactionId }] : []),
            ...(processId ? [{ referenceNumber: processId }] : []),
            ...(paymentHint ? [{ id: paymentHint }] : []),
          ],
        },
      });
      if (!payment) {
        res.status(404).json({ error: 'לא נמצא תשלום לעסקה זו.' });
        return;
      }
      const secret = String(process.env.GATEWAY_WEBHOOK_SECRET || process.env.MESHULAM_WEBHOOK_SECRET || '').trim();
      const provided = String(req.headers['x-gateway-signature'] || body.signature || data.signature || '');
      let trusted = false;
      if (secret) {
        const expected = crypto.createHmac('sha256', secret).update(`${processId || transactionId}|${statusCode}`).digest('hex');
        const left = Buffer.from(provided);
        const right = Buffer.from(expected);
        trusted = left.length === right.length && crypto.timingSafeEqual(left, right);
      } else {
        trusted = process.env.NODE_ENV !== 'production';
      }
      if (!trusted) {
        res.status(401).json({ error: 'חתימת אישור הסליקה חסרה או אינה תקינה.' });
        return;
      }
      if (payment.status === 'PAID') {
        await settleSuccessfulPayment(payment.id, {
          gatewayVerified: true,
          gatewayTransactionId: transactionId || processId || payment.gatewayTransactionId,
        });
        res.status(200).json({ ok: true, idempotent: true });
        return;
      }
      const paid = statusCode === '2' || statusCode === '1' || statusCode.toLowerCase() === 'paid';
      if (!paid) {
        if (payment.status !== 'PAID') {
          await prisma.platformPayment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
        }
        res.status(200).json({ ok: true });
        return;
      }
      await settleSuccessfulPayment(payment.id, {
        gatewayVerified: true,
        gatewayTransactionId: transactionId || processId,
      });
      res.status(200).json({ ok: true });
    } catch (error) {
      next(error);
    }
  }

  private static historyKind(appointment: { status: string; isUnpaid: boolean }) {
    if (appointment.isUnpaid) return 'UNPAID';
    if (appointment.status === 'CANCELED') return 'CANCELED';
    if (appointment.status === 'NO_SHOW') return 'NO_SHOW';
    if (appointment.status === 'PAID') return 'COMPLETED';
    return '';
  }

  /**
   * היסטוריית תורים ולקוחות חוזרים של העסק
   * GET /api/business/history
   */
  public static async getBusinessHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || Number.isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לצפות בהיסטוריה.' });
        return;
      }
      await ensureRuntimeColumns();
      const trash = String(req.query.trash || '') === '1';
      const business = await prisma.business.findFirst({
        where: { ownerId },
        select: { id: true, name: true },
      });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }

      const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
      const limit = Math.min(2000, Math.max(1, Math.floor(Number(req.query.limit) || 500)));
      const skip = (page - 1) * limit;

      const historyWhere = {
        businessId: business.id,
        isDeleted: trash,
        OR: [
          { status: { in: ['PAID', 'CANCELED', 'NO_SHOW'] as any } },
          { isUnpaid: true },
        ],
      };

      const [appointments, totalHistory] = await Promise.all([
        prisma.appointment.findMany({
          where: historyWhere,
          select: {
            id: true,
            clientId: true,
            walkInName: true,
            staffName: true,
            status: true,
            isUnpaid: true,
            date: true,
            startTime: true,
            endTime: true,
            client: { select: { id: true, name: true, phone: true } },
            service: { select: { id: true, name: true, price: true } },
            staff: { select: { id: true, name: true } },
          },
          orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
          skip,
          take: limit,
        }),
        prisma.appointment.count({ where: historyWhere }),
      ]);

      const q = String(req.query.q || '').trim().toLowerCase();
      const status = String(req.query.status || 'ALL').toUpperCase();
      const staff = String(req.query.staff || '').trim().toLowerCase();
      const service = String(req.query.service || '').trim().toLowerCase();
      const from = String(req.query.from || '');
      const to = String(req.query.to || '');

      const rows = appointments.map((appointment) => {
        const kind = BusinessController.historyKind(appointment);
        const clientName = appointment.client?.name || appointment.walkInName || 'לקוח מזדמן';
        const clientPhone = appointment.client?.phone || '';
        const staffName = appointment.staff?.name || appointment.staffName || 'ללא שיוך';
        const serviceName = appointment.service?.name || 'שירות';
        const price = Number(appointment.service?.price || 0);
        const spend = kind === 'COMPLETED' ? price : 0;
        const dateKey = JERUSALEM_DATE_KEY_FORMATTER.format(appointment.date);
        return {
          id: appointment.id,
          clientId: appointment.clientId,
          clientName,
          clientPhone,
          staffName,
          serviceName,
          status: kind,
          date: appointment.date,
          dateKey,
          startTime: appointment.startTime,
          endTime: appointment.endTime,
          price,
          spend,
        };
      });

      const staffOptions = Array.from(new Set(rows.map((row) => row.staffName))).sort((a, b) => a.localeCompare(b, 'he'));
      const serviceOptions = Array.from(new Set(rows.map((row) => row.serviceName))).sort((a, b) => a.localeCompare(b, 'he'));
      const filtered = rows.filter((row) => {
        if (status !== 'ALL' && row.status !== status) return false;
        if (staff && row.staffName.toLowerCase() !== staff) return false;
        if (service && row.serviceName.toLowerCase() !== service) return false;
        if (from && row.dateKey < from) return false;
        if (to && row.dateKey > to) return false;
        if (!q) return true;
        return [row.clientName, row.clientPhone, row.staffName, row.serviceName]
          .some((value) => value.toLowerCase().includes(q));
      });

      const clientsMap = new Map<string, { key: string; name: string; phone: string; visits: number; spend: number }>();
      for (const row of filtered) {
        const key = row.clientId ? `id:${row.clientId}` : `walkin:${row.clientName}:${row.clientPhone}`;
        const current = clientsMap.get(key) || { key, name: row.clientName, phone: row.clientPhone, visits: 0, spend: 0 };
        current.visits += 1;
        current.spend = Number((current.spend + row.spend).toFixed(2));
        clientsMap.set(key, current);
      }

      res.status(200).json({
        business,
        trash,
        appointments: filtered,
        clients: Array.from(clientsMap.values()).sort((a, b) => b.visits - a.visits || b.spend - a.spend),
        staffOptions,
        serviceOptions,
        pagination: {
          page,
          limit,
          total: totalHistory,
          hasMore: skip + appointments.length < totalHistory,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מחיקת רשומת היסטוריה ישנה של העסק
   * DELETE /api/business/history/:appointmentId
   */
  public static async deleteBusinessHistoryAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const appointmentId = Number(req.params.appointmentId);
      if (!ownerId || Number.isNaN(ownerId) || !appointmentId || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }
      await ensureRuntimeColumns();
      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }
      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, businessId: business.id, isDeleted: false },
      });
      if (!appointment || !BusinessController.historyKind(appointment)) {
        res.status(404).json({ error: 'רשומת ההיסטוריה לא נמצאה.' });
        return;
      }
      await prisma.appointment.update({
        where: { id: appointment.id },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      res.status(200).json({ message: 'הרשומה הועברה לסל המחזור.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מחיקת כל היסטוריית התורים הקודמים של העסק. תורים עתידיים פעילים נשארים.
   * DELETE /api/business/history
   */
  public static async clearBusinessHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || Number.isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי למחוק היסטוריה.' });
        return;
      }
      await ensureRuntimeColumns();
      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      const removed = await prisma.appointment.updateMany({
        where: {
          businessId: business.id,
          isDeleted: false,
          OR: [
            { status: { in: ['PAID', 'CANCELED', 'NO_SHOW'] } },
            { isUnpaid: true, date: { lt: startOfToday } },
          ],
        },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      res.status(200).json({ message: 'היסטוריית התורים הועברה לסל המחזור.', removed: removed.count });
    } catch (error) {
      next(error);
    }
  }

  /**
   * שחזור רשומת היסטוריה מסל המחזור
   * POST /api/business/history/:appointmentId/restore
   */
  public static async restoreBusinessHistoryAppointment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      const appointmentId = Number(req.params.appointmentId);
      if (!ownerId || Number.isNaN(ownerId) || !appointmentId || Number.isNaN(appointmentId)) {
        res.status(400).json({ error: 'מזהה תור לא תקין.' });
        return;
      }
      await ensureRuntimeColumns();
      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }
      const appointment = await prisma.appointment.findFirst({
        where: { id: appointmentId, businessId: business.id, isDeleted: true },
      });
      if (!appointment) {
        res.status(404).json({ error: 'הרשומה לא נמצאה בסל המחזור.' });
        return;
      }
      await prisma.appointment.update({
        where: { id: appointment.id },
        data: { isDeleted: false, deletedAt: null },
      });
      res.status(200).json({ message: 'הרשומה שוחזרה להיסטוריה.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * ריקון סל המחזור לצמיתות. תורים פעילים אינם נמחקים.
   * DELETE /api/business/history/trash
   */
  public static async purgeBusinessHistoryTrash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const ownerId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!ownerId || Number.isNaN(ownerId)) {
        res.status(401).json({ error: 'יש להתחבר כדי לרוקן את סל המחזור.' });
        return;
      }
      await ensureRuntimeColumns();
      const business = await prisma.business.findFirst({ where: { ownerId }, select: { id: true } });
      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון.' });
        return;
      }
      const removed = await prisma.appointment.deleteMany({
        where: { businessId: business.id, isDeleted: true },
      });
      res.status(200).json({ message: 'סל המחזור רוקן לצמיתות.', removed: removed.count });
    } catch (error) {
      next(error);
    }
  }

  /**
   * בקשת תוספת מכסת SMS אל מרכז התמיכה של מנהל המערכת.
   * POST /api/business/sms-quota-request
   */
  public static async requestSmsQuota(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(410).json({
        error: 'רכישת מכסת SMS מתבצעת בתשלום מאובטח מעמוד המנוי. אין צורך בבקשה ידנית למנהל המערכת.',
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * בדיקת מלאי SMS מרכזי לפני מעבר לקופה.
   * GET /api/business/sms-inventory?qty=
   */
  public static async getSmsInventory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;
      const qty = Math.max(0, Math.floor(Number(req.query.qty || 0)));
      const inspection = await inspectSmsInventory(qty);
      if (qty > 0 && !inspection.sufficient) {
        await assertSmsInventoryOrAlert(business, qty).catch(() => undefined);
      }
      res.status(200).json(inspection);
    } catch (error) {
      next(error);
    }
  }

  /**
   * היסטוריית קבלות דיגיטליות של בעל העסק.
   * GET /api/business/subscription-receipts
   */
  public static async listOwnerReceipts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const business = await BusinessController.ownerBusiness(req, res);
      if (!business) return;
      const receipts = await listBusinessReceipts(business.id);
      res.status(200).json({ receipts });
    } catch (error) {
      next(error);
    }
  }

}
