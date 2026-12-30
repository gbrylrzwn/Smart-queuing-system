import { Request, Response, NextFunction } from 'express';
import { Prisma, Role } from '@prisma/client';
import prisma from '../Config/db';
import { purgeUserAccount } from '../Services/accountPurge';
import { invalidateUserAccess } from '../Services/userAccessCache';
import {
  addSuperAdminPhone,
  listSuperAdminAccess,
  readDeviceId,
  revokeSuperAdminEntry,
} from '../Services/adminDeviceGuard';
import { syncTierPrices } from '../Services/paymentGatewayService';
import { NotificationService } from '../Services/notificationService';
import {
  applySmsCredits,
  formatPaidUntil,
  isPaidCycleActive,
  jerusalemMonthKey,
  paidCycleViolation,
  paymentMonthKey,
  settleAllExpiredPaidCycles,
  unpackPaymentNotes,
} from '../Services/subscriptionCycle';
import { emailDigitalReceipt, serializeReceipt } from '../Services/digitalReceiptService';
import { settleSuccessfulPayment } from '../Services/platformBillingService';
import {
  appendAdminMessage,
  countAdminUnread,
  deleteBusinessSupportThread,
  listSupportConversations,
  listSupportThreads,
  loadAdminBusinessConversation,
  markAdminBusinessRead,
  pendingSmsQuotaRequest,
  normalizeDefaultBusinessStatus,
  resolvePlatformSupportContact,
  suggestAdminReply,
  updateBusinessSupportStatus,
  SUPPORT_STATUS_VALUES,
  type SupportStatusValue,
} from '../Utils/supportDesk';
import { resolveIncomingSupportImage, SupportImageError, supportTextError } from '../Utils/supportImage';
import { bankAccountError, bankBranchError, mobilePhoneError } from '../Utils/inputValidation';
import { listPlatformActivity, purgeTrashedPlatformActivity, purgeTrashedPlatformActivityMany, recordPlatformActivity, restorePlatformActivity, restorePlatformActivityMany, trashAllPlatformActivity, trashPlatformActivity } from '../Services/activityLog';
import { SmsService } from '../Services/smsService';
import {
  buildExpenseMonthView,
  currentExpenseMonth,
  normalizeMonth,
  operatingCostForMonth,
  parseExpenseBody,
} from '../Services/systemExpenseService';
import { loadTrafficStats } from '../Services/siteTraffic';
import {
  listAdminNotifications,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
} from '../Services/adminNotificationService';
import {
  getCachedPublicSettings,
  invalidatePublicSettingsCache,
  setCachedMaintenanceMode,
} from '../Services/systemMode';

const JERUSALEM_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const BUSINESS_CATEGORIES = ['HAIR_SALON', 'CLINIC', 'BEAUTY_SALON', 'SPA', 'FITNESS_STUDIO'];

const withoutClearingSecrets = (business: any) => {
  const { clearingApiKey, clearingPageCode, ...rest } = business;
  return {
    ...rest,
    clearingConfigured: Boolean(clearingApiKey && clearingPageCode),
  };
};

const SMS_UNIT_COST = 0.12; // עלות ממוצעת של הודעת תזכורת יוצאת בש"ח (ניתן להתאים לפי הספק)

const toPublicSettings = (
  settings: Record<string, unknown> | null,
  contact: { phone?: string | null; configuredSecondaryEmail?: string | null },
) => {
  const { superAdminAllowlist: _hiddenAllowlist, ...rest } = settings || {};
  void _hiddenAllowlist;
  const maintenanceMode = Boolean(rest.maintenanceMode);
  const launchFreezeMode = Boolean(rest.launchFreezeMode);
  return {
    ...rest,
    maintenanceMode,
    launchFreezeMode,
    isMaintenanceMode: maintenanceMode,
    isLaunchFreeze: launchFreezeMode,
    supportPhone: contact.phone || rest.supportPhone,
    supportEmail: contact.configuredSecondaryEmail || null,
  };
};

const queryText = (value: unknown): string => {
  if (Array.isArray(value)) return String(value[0] || '').trim();
  return String(value || '').trim();
};

export class AdminController {
  /**
   * בדיקת הרשאת מנהל מערכת ראשי (SUPER_ADMIN)
   */
  private static verifySuperAdmin(req: Request, res: Response): boolean {
    const role = (req as any).user?.role;
    if (role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'גישה נדחתה. מסך זה מיועד למנהל המערכת הראשי בלבד.' });
      return false;
    }
    return true;
  }

  private static verifyPlatformAdmin(req: Request, res: Response): boolean {
    const role = (req as any).user?.role;
    if (role !== 'SUPER_ADMIN' && role !== 'ADMIN') {
      res.status(403).json({ error: 'גישה נדחתה. פעולה זו מיועדת למנהל המערכת בלבד.' });
      return false;
    }
    return true;
  }

  private static expenseId(req: Request, res: Response): number | null {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'מזהה הוצאה לא תקין.' });
      return null;
    }
    return id;
  }

  /**
   * שליפת תמונת מצב מלאה של כל העסקים, המשתמשים והתורים במערכת
   * GET /api/admin/overview
   */
  public static async getSystemOverview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      await settleAllExpiredPaidCycles();
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const [businesses, totalClients, totalAppointments, totalStaff, supportMessages, supportUnread] = await Promise.all([
        prisma.business.findMany({
          select: {
            id: true,
            name: true,
            category: true,
            address: true,
            contactPhone: true,
            imageUrl: true,
            ownerId: true,
            subscriptionStatus: true,
            trialEndsAt: true,
            subscriptionPaidUntil: true,
            smsQuota: true,
            smsUsedThisMonth: true,
            monthlyFee: true,
            feeSource: true,
            hasWaitingRoomAddon: true,
            hasKioskAddon: true,
            paidWaitingRoomAddon: true,
            paidKioskAddon: true,
            paidMonthlySmsQuota: true,
            pendingDowngradeJson: true,
            violationReason: true,
            clearingApiKey: true,
            clearingPageCode: true,
            clearingSandbox: true,
            createdAt: true,
            owner: { select: { id: true, name: true, email: true, phone: true } },
            _count: { select: { appointments: true, staff: true, services: true } }
          },
          orderBy: { createdAt: 'desc' }
        }),
        prisma.user.count({ where: { role: 'CLIENT' } }),
        prisma.appointment.count(),
        prisma.staff.count(),
        prisma.notification.findMany({
          where: { userId: adminId, type: 'SUPPORT' },
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: { id: true, title: true, message: true, createdAt: true, isRead: true },
        }),
        countAdminUnread(),
      ]);

      const safeBusinesses = businesses.map(withoutClearingSecrets);
      res.status(200).json({
        stats: {
          totalBusinesses: safeBusinesses.length,
          activeBusinesses: safeBusinesses.filter(b => b.subscriptionStatus === 'ACTIVE').length,
          trialBusinesses: safeBusinesses.filter(b => b.subscriptionStatus === 'TRIAL').length,
          suspendedBusinesses: safeBusinesses.filter(b => b.subscriptionStatus === 'SUSPENDED').length,
          totalClients,
          totalAppointments,
          totalStaff,
          supportUnread,
        },
        businesses: safeBusinesses,
        supportMessages
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * עדכון סטטוס מנוי, מכסת SMS, או תעריף מנוי חודשי אישי לעסק
   * PUT /api/admin/businesses/:id/subscription
   */
  public static async updateBusinessSubscription(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      const businessId = Number(req.params.id);
      const { subscriptionStatus, smsQuota, resetSmsCounter, monthlyFee, trialEndsAt } = req.body;
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      if (subscriptionStatus && !['ACTIVE', 'TRIAL', 'SUSPENDED'].includes(subscriptionStatus)) {
        res.status(400).json({ error: 'סטטוס מנוי לא חוקי.' });
        return;
      }

      const existing = await prisma.business.findUnique({ where: { id: businessId } });
      if (!existing) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      if (isPaidCycleActive(existing) && subscriptionStatus && subscriptionStatus !== 'ACTIVE') {
        const lockText = `מנוי משולם ומוגן עד ${formatPaidUntil(existing.subscriptionPaidUntil)}`;
        res.status(403).json({
          error: `${lockText}. לא ניתן להשעות, לבטל או לשנות את סטטוס המנוי עד תום המחזור ששולם.`,
          paidUntil: existing.subscriptionPaidUntil,
        });
        return;
      }
      const lockError = paidCycleViolation(existing, req.body);
      if (lockError) {
        res.status(403).json({ error: lockError, paidUntil: existing.subscriptionPaidUntil });
        return;
      }

      const dataToUpdate: any = {};
      if (subscriptionStatus) {
        dataToUpdate.subscriptionStatus = subscriptionStatus;
        if (subscriptionStatus === 'TRIAL' && !trialEndsAt) {
          const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
          const fallbackDays = settings?.defaultTrialDays ?? 14;
          dataToUpdate.trialEndsAt = new Date(Date.now() + fallbackDays * 24 * 60 * 60 * 1000);
        }
      }
      if (trialEndsAt !== undefined) {
        dataToUpdate.trialEndsAt = trialEndsAt ? new Date(trialEndsAt) : null;
      }
      if (subscriptionStatus === 'SUSPENDED' && req.body?.violationReason && !isPaidCycleActive(existing)) {
        dataToUpdate.violationReason = String(req.body.violationReason).trim();
      }
      if (typeof smsQuota === 'number' && smsQuota >= 0) dataToUpdate.smsQuota = smsQuota;
      if (resetSmsCounter === true) {
        dataToUpdate.smsUsedThisMonth = 0;
        dataToUpdate.sms80PercentAlertSent = false;
      }
      if (typeof monthlyFee === 'number' && monthlyFee >= 0) {
        dataToUpdate.monthlyFee = monthlyFee;
        dataToUpdate.feeSource = 'ADMIN';
      }
      if (Object.keys(dataToUpdate).length === 0) {
        res.status(400).json({ error: 'לא נשלחו שדות לעדכון.' });
        return;
      }

      const updated = await prisma.business.update({
        where: { id: businessId },
        data: dataToUpdate,
        include: {
          owner: { select: { id: true, name: true, email: true, phone: true } },
          _count: { select: { appointments: true, staff: true, services: true } },
        },
      });

      if (subscriptionStatus || trialEndsAt !== undefined) {
        const trialChange = subscriptionStatus === 'TRIAL' || trialEndsAt !== undefined;
        void recordPlatformActivity({
          sourceKey: `subscription-update:${businessId}:${Date.now()}`,
          eventType: trialChange ? 'TRIAL' : 'APPROVAL',
          title: trialChange ? 'עדכון תקופת ניסיון' : 'עדכון סטטוס מנוי',
          detail: `${existing.name} (#${businessId}) · ${subscriptionStatus || 'עדכון תאריך ניסיון'}`,
        });
      }

      res.status(200).json({
        message: 'הגדרות המנוי והתעריף עודכנו בהצלחה.',
        business: withoutClearingSecrets(updated),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * דו״ח הכנסות ורווחיות מלא למנהל הראשי (MRR, עלויות SMS, רווח נקי לפי עסק ולפי חודש)
   * GET /api/admin/financial-report
   */
  public static async getFinancialReport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      // 1. גבייה בפועל לפי חודש ולפי עסק, ואז רווחיות החודש הנוכחי
      const now = new Date();
      const jerusalemNow = jerusalemMonthKey(now);
      const [nowYearText, nowMonthText] = jerusalemNow.split('-');
      const nowYear = Number(nowYearText);
      const nowMonth = Number(nowMonthText);
      const monthNames = [
        'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני',
        'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'
      ];
      const requestedMonths = Number(queryText(req.query.months) || '1');
      const monthCount = Number.isFinite(requestedMonths)
        ? Math.min(36, Math.max(1, Math.floor(requestedMonths)))
        : 1;
      const monthSlots: { key: string; label: string; periodLabel: string; end: Date }[] = [];
      for (let i = monthCount - 1; i >= 0; i--) {
        const cursor = new Date(Date.UTC(nowYear, nowMonth - 1 - i, 15, 12, 0, 0));
        const key = jerusalemMonthKey(cursor);
        const [yearText, monthText] = key.split('-');
        const year = Number(yearText);
        const monthIndex = Number(monthText) - 1;
        const pad = (value: number) => String(value).padStart(2, '0');
        const lastDay = new Date(year, monthIndex + 1, 0).getDate();
        const periodStart = `01/${pad(monthIndex + 1)}/${year}`;
        const periodEnd = `${pad(lastDay)}/${pad(monthIndex + 1)}/${year}`;
        monthSlots.push({
          key,
          label: `${monthNames[monthIndex] || ''} ${year}`,
          periodLabel: `${periodStart} – ${periodEnd}`,
          end: new Date(year, monthIndex + 1, 0, 23, 59, 59),
        });
      }
      const historyStart = new Date(now.getFullYear(), now.getMonth() - (monthCount - 1), 1);
      historyStart.setDate(historyStart.getDate() - 2);
      const monthKeys = monthSlots.map((slot) => slot.key);
      const [businesses, paidPayments, reminders, systemExpenses] = await Promise.all([
        prisma.business.findMany({
          select: {
            id: true,
            name: true,
            subscriptionStatus: true,
            subscriptionPaidUntil: true,
            monthlyFee: true,
            smsUsedThisMonth: true,
            createdAt: true,
            owner: { select: { name: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.platformPayment.findMany({
          where: {
            status: 'PAID',
            OR: [{ billingMonth: { in: monthKeys } }, { createdAt: { gte: historyStart } }],
          },
          select: { businessId: true, amount: true, billingMonth: true, createdAt: true },
        }),
        prisma.notification.findMany({
          where: { type: 'REMINDER', createdAt: { gte: historyStart } },
          select: { createdAt: true },
        }),
        prisma.systemExpense.findMany(),
      ]);
      const paidByMonth = new Map<string, number>();
      const payersByMonth = new Map<string, Set<number>>();
      const collectedByBusiness = new Map<number, number>();
      for (const payment of paidPayments) {
        const key = paymentMonthKey(payment);
        const amount = Number(payment.amount || 0);
        paidByMonth.set(key, (paidByMonth.get(key) || 0) + amount);
        if (!payersByMonth.has(key)) payersByMonth.set(key, new Set());
        payersByMonth.get(key)!.add(payment.businessId);
        if (key === jerusalemNow) {
          collectedByBusiness.set(payment.businessId, (collectedByBusiness.get(payment.businessId) || 0) + amount);
        }
      }
      const remindersByMonth = new Map<string, number>();
      for (const row of reminders) {
        const key = jerusalemMonthKey(row.createdAt);
        remindersByMonth.set(key, (remindersByMonth.get(key) || 0) + 1);
      }
      const paidActiveIds = new Set(businesses.filter((b) => isPaidCycleActive(b)).map((b) => b.id));

      const businessBreakdown = businesses.map((b) => {
        const collected = Number((collectedByBusiness.get(b.id) || 0).toFixed(2));
        const paidActive = paidActiveIds.has(b.id) || collected > 0;
        const revenue = collected;
        const smsCost = Number(((b.smsUsedThisMonth || 0) * SMS_UNIT_COST).toFixed(2));
        const netProfit = Number((revenue - smsCost).toFixed(2));
        const statusLabel = paidActive
          ? 'פעיל [משולם]'
          : b.subscriptionStatus === 'ACTIVE'
            ? 'פעיל'
            : b.subscriptionStatus === 'SUSPENDED'
              ? 'מושעה'
              : 'תקופת ניסיון';

        return {
          id: b.id,
          name: b.name,
          ownerName: b.owner?.name || 'לא צוין',
          subscriptionStatus: b.subscriptionStatus,
          statusLabel,
          paidCycleActive: paidActive,
          monthlyFee: b.monthlyFee ?? 99,
          smsUsedThisMonth: b.smsUsedThisMonth || 0,
          revenue,
          smsCost,
          netProfit,
          createdAt: b.createdAt
        };
      });

      const liveSmsCost = Number(
        businessBreakdown.reduce((sum, b) => sum + b.smsCost, 0).toFixed(2)
      );

      const jerusalemToday = JERUSALEM_SHORT_DATE_FORMATTER.format(now);
      const monthlyHistory = [];
      let usesCollectedRevenue = false;
      for (const slot of monthSlots) {
        const isCurrent = slot.key === jerusalemNow;
        const collected = Number((paidByMonth.get(slot.key) || 0).toFixed(2));
        const historicalSms = Number(((remindersByMonth.get(slot.key) || 0) * SMS_UNIT_COST).toFixed(2));
        const monthRevenue = collected;
        const monthSmsCost = isCurrent ? liveSmsCost : historicalSms;
        const operatingCost = operatingCostForMonth(systemExpenses, slot.key, monthRevenue);
        const combinedCost = Number((monthSmsCost + operatingCost).toFixed(2));
        const netProfitAfterExpenses = Number((monthRevenue - combinedCost).toFixed(2));
        if (isCurrent && collected > 0) usesCollectedRevenue = true;
        const payers = payersByMonth.get(slot.key) || new Set<number>();
        const activeIds = isCurrent ? new Set<number>([...paidActiveIds, ...payers]) : payers;
        monthlyHistory.push({
          monthKey: slot.key,
          monthLabel: slot.label,
          periodLabel: slot.periodLabel,
          asOfLabel: isCurrent ? jerusalemToday : slot.periodLabel.split(' – ').pop(),
          isOpen: isCurrent,
          activeCount: activeIds.size,
          revenue: monthRevenue,
          smsCost: monthSmsCost,
          operatingCost,
          combinedCost,
          netProfit: Number((monthRevenue - monthSmsCost).toFixed(2)),
          netProfitAfterExpenses,
        });
      }
      const currentRow = monthlyHistory[monthlyHistory.length - 1];
      let totalMonthlyRevenue = currentRow?.revenue ?? 0;
      let totalMonthlySmsCost = currentRow?.smsCost ?? liveSmsCost;
      let totalMonthlyNetProfit = currentRow?.netProfit ?? Number((totalMonthlyRevenue - totalMonthlySmsCost).toFixed(2));
      const totalMonthlyOperatingCost = Number(currentRow?.operatingCost ?? 0);
      const totalMonthlyCombinedCost = Number((totalMonthlySmsCost + totalMonthlyOperatingCost).toFixed(2));
      const totalMonthlyNetAfterExpenses = Number((totalMonthlyRevenue - totalMonthlyCombinedCost).toFixed(2));
      const profitMarginPercent = totalMonthlyRevenue > 0
        ? Number(((totalMonthlyNetAfterExpenses / totalMonthlyRevenue) * 100).toFixed(1))
        : 0;

      res.status(200).json({
        smsUnitCost: SMS_UNIT_COST,
        summary: {
          totalMonthlyRevenue,
          totalMonthlySmsCost,
          totalMonthlyNetProfit,
          totalMonthlyOperatingCost,
          totalMonthlyCombinedCost,
          totalMonthlyNetAfterExpenses,
          profitMarginPercent,
          activeSubscribersCount: currentRow?.activeCount ?? paidActiveIds.size,
          usesCollectedRevenue,
        },
        businessBreakdown,
        monthlyHistory
      });
    } catch (error) {
      next(error);
    }
  }
    /**
   * שליפת הגדרות פלטפורמה ראשיות (מספר וואטסאפ לתמיכה ושדרוג מנויים)
   * GET /api/admin/settings
   */
    public static async getSystemSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
          const settings = await getCachedPublicSettings(async () => {
            const [existingSettings, contact] = await Promise.all([
              prisma.systemSettings.findUnique({ where: { id: 1 } }),
              resolvePlatformSupportContact(),
            ]);
            const resolved = existingSettings || await prisma.systemSettings.create({
              data: { id: 1, supportPhone: '972500000000' },
            });
            return toPublicSettings(resolved as unknown as Record<string, unknown>, contact);
          });
          res.status(200).json({ settings });
        } catch (error) {
          next(error);
        }
      }
    
      /**
       * עדכון הגדרות פלטפורמה ראשיות ע"י מנהל מערכת ראשי
       * PUT /api/admin/settings
       */
      public static async updateSystemSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
          if (!AdminController.verifySuperAdmin(req, res)) return;
    
          const existing = await prisma.systemSettings.findUnique({ where: { id: 1 } });
          const data: Record<string, string | number | boolean | Date> = {};
    
          if (req.body.supportPhone !== undefined) {
            const rawPhone = String(req.body.supportPhone || '').replace(/\D/g, '');
            const formattedPhone = rawPhone.startsWith('0') ? '972' + rawPhone.slice(1) : rawPhone;
            if (!formattedPhone || formattedPhone.length < 9) {
              res.status(400).json({ error: 'יש להזין מספר טלפון תקין.' });
              return;
            }
            data.supportPhone = formattedPhone;
          }
    
          if (req.body.maintenanceMode !== undefined || req.body.isMaintenanceMode !== undefined) {
            const rawMaintenance = req.body.isMaintenanceMode !== undefined ? req.body.isMaintenanceMode : req.body.maintenanceMode;
            data.maintenanceMode = Boolean(rawMaintenance);
          }
    
          if (req.body.launchFreezeMode !== undefined || req.body.isLaunchFreeze !== undefined) {
            const rawFreeze = req.body.isLaunchFreeze !== undefined ? req.body.isLaunchFreeze : req.body.launchFreezeMode;
            data.launchFreezeMode = Boolean(rawFreeze);
          }
    
          if (req.body.defaultBusinessStatus !== undefined) {
            const normalized = normalizeDefaultBusinessStatus(req.body.defaultBusinessStatus);
            if (!normalized) {
              res.status(400).json({ error: 'סטטוס ברירת מחדל לא חוקי. יש לבחור תקופת ניסיון או חסימה עד אישור.' });
              return;
            }
            data.defaultBusinessStatus = normalized;
          }
    
          if (req.body.defaultTrialDays !== undefined) {
            const days = Number(req.body.defaultTrialDays);
            if (!Number.isFinite(days) || days < 1 || days > 365) {
              res.status(400).json({ error: 'יש להזין מספר ימי ניסיון בין 1 ל-365.' });
              return;
            }
            data.defaultTrialDays = Math.floor(days);
          }

          const readPrice = (value: unknown) => {
            const parsed = Number(value);
            if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) return null;
            return parsed;
          };
          const priceFields = [
            ['ownGatewayMonthlyPrice', existing?.ownGatewayMonthlyPrice ?? 99],
            ['managedGatewayMonthlyPrice', existing?.managedGatewayMonthlyPrice ?? 149],
            ['waitingRoomAddonPrice', existing?.waitingRoomAddonPrice ?? 49],
            ['kioskAddonPrice', existing?.kioskAddonPrice ?? 39],
            ['smsUnitPrice', existing?.smsUnitPrice ?? 0.29],
          ] as const;
          for (const [field] of priceFields) {
            if (req.body[field] === undefined) continue;
            const parsed = readPrice(req.body[field]);
            if (parsed === null) {
              res.status(400).json({ error: 'יש להזין תעריף חודשי תקין.' });
              return;
            }
            data[field] = parsed;
          }

          const receivingTouched = [
            'receivingBankName',
            'receivingBankBranch',
            'receivingBankAccount',
            'receivingBeneficiaryName',
            'bitPayboxPhone',
          ].some((field) => req.body[field] !== undefined);
          if (receivingTouched) {
            const bankName = req.body.receivingBankName !== undefined ? String(req.body.receivingBankName ?? '').trim() : undefined;
            const branch = req.body.receivingBankBranch !== undefined ? String(req.body.receivingBankBranch ?? '').trim() : undefined;
            const account = req.body.receivingBankAccount !== undefined ? String(req.body.receivingBankAccount ?? '').trim() : undefined;
            const beneficiary = req.body.receivingBeneficiaryName !== undefined ? String(req.body.receivingBeneficiaryName ?? '').trim() : undefined;
            const bitPhone = req.body.bitPayboxPhone !== undefined ? String(req.body.bitPayboxPhone ?? '').trim() : undefined;
            if ((bankName !== undefined && bankName.length > 80) || (beneficiary !== undefined && beneficiary.length > 80)) {
              res.status(400).json({ error: 'אחד מפרטי חשבון הקבלה ארוך מדי.' });
              return;
            }
            if (branch) {
              const branchProblem = bankBranchError(branch);
              if (branchProblem) {
                res.status(400).json({ error: branchProblem });
                return;
              }
            }
            if (account) {
              const accountProblem = bankAccountError(account);
              if (accountProblem) {
                res.status(400).json({ error: accountProblem });
                return;
              }
            }
            if (bitPhone) {
              const phoneProblem = mobilePhoneError(bitPhone);
              if (phoneProblem) {
                res.status(400).json({ error: phoneProblem });
                return;
              }
            }
            if (bankName !== undefined) data.receivingBankName = bankName;
            if (branch !== undefined) data.receivingBankBranch = branch;
            if (account !== undefined) data.receivingBankAccount = account;
            if (beneficiary !== undefined) data.receivingBeneficiaryName = beneficiary;
            if (bitPhone !== undefined) data.bitPayboxPhone = bitPhone;
            const adminId = Number((req as any).user?.userId || (req as any).user?.id);
            const admin = adminId
              ? await prisma.user.findUnique({ where: { id: adminId }, select: { name: true } })
              : null;
            data.updatedBy = admin?.name || 'מנהל המערכת';
            data.receivingUpdatedAt = new Date();
          }

          if (Object.keys(data).length === 0) {
            res.status(400).json({ error: 'לא נשלחו הגדרות לעדכון.' });
            return;
          }

          const ownGatewayMonthlyPrice = Number(data.ownGatewayMonthlyPrice ?? existing?.ownGatewayMonthlyPrice ?? 99);
          const managedGatewayMonthlyPrice = Number(data.managedGatewayMonthlyPrice ?? existing?.managedGatewayMonthlyPrice ?? 149);
    
          const settings = await prisma.systemSettings.upsert({
            where: { id: 1 },
            update: data,
            create: {
              id: 1,
              supportPhone: String(data.supportPhone || existing?.supportPhone || '972500000000'),
              maintenanceMode: Boolean(data.maintenanceMode ?? existing?.maintenanceMode ?? false),
              launchFreezeMode: Boolean(data.launchFreezeMode ?? existing?.launchFreezeMode ?? false),
              defaultBusinessStatus: String(data.defaultBusinessStatus || existing?.defaultBusinessStatus || 'TRIAL'),
              defaultTrialDays: Number(data.defaultTrialDays ?? existing?.defaultTrialDays ?? 14),
              ownGatewayMonthlyPrice,
              managedGatewayMonthlyPrice,
              waitingRoomAddonPrice: Number(data.waitingRoomAddonPrice ?? existing?.waitingRoomAddonPrice ?? 49),
              kioskAddonPrice: Number(data.kioskAddonPrice ?? existing?.kioskAddonPrice ?? 39),
            },
          });

          if (data.maintenanceMode !== undefined) {
            setCachedMaintenanceMode(Boolean(settings.maintenanceMode));
          } else {
            invalidatePublicSettingsCache();
          }

          let syncedBusinesses = 0;
          if (req.body.ownGatewayMonthlyPrice !== undefined || req.body.managedGatewayMonthlyPrice !== undefined) {
            syncedBusinesses = await syncTierPrices({ ownGatewayMonthlyPrice, managedGatewayMonthlyPrice });
          }

          const contact = await resolvePlatformSupportContact();
          res.status(200).json({
            message: 'הגדרות המערכת עודכנו בהצלחה.',
            settings: toPublicSettings(settings as unknown as Record<string, unknown>, contact),
            syncedBusinesses,
          });
        } catch (error) {
          next(error);
        }
      }

      /**
       * עדכון ייעודי ונפרד למצב תחזוקה בלבד (ללא נגיעה בהקפאת השקה)
       * PUT /api/admin/settings/maintenance
       */
      public static async updateMaintenanceMode(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
          if (!AdminController.verifySuperAdmin(req, res)) return;

          const rawValue =
            req.body?.isMaintenanceMode !== undefined
              ? req.body.isMaintenanceMode
              : req.body?.maintenanceMode;
          if (typeof rawValue !== 'boolean') {
            res.status(400).json({ error: 'יש לשלוח ערך בוליאני תקין עבור מצב תחזוקה.' });
            return;
          }

          const settings = await prisma.systemSettings.upsert({
            where: { id: 1 },
            update: { maintenanceMode: rawValue },
            create: {
              id: 1,
              supportPhone: '972500000000',
              maintenanceMode: rawValue,
              launchFreezeMode: false,
            },
          });

          setCachedMaintenanceMode(Boolean(settings.maintenanceMode));
          const contact = await resolvePlatformSupportContact();

          res.status(200).json({
            message: settings.maintenanceMode
              ? 'המערכת הועברה למצב תחזוקה והוקפאה למשתמשים.'
              : 'מצב התחזוקה כובה והמערכת חזרה לפעילות מלאה!',
            maintenanceMode: Boolean(settings.maintenanceMode),
            isMaintenanceMode: Boolean(settings.maintenanceMode),
            settings: toPublicSettings(settings as unknown as Record<string, unknown>, contact),
          });
        } catch (error) {
          next(error);
        }
      }

      /**
       * עדכון ייעודי ונפרד להקפאת השקה בלבד (ללא נגיעה במצב תחזוקה)
       * PUT /api/admin/settings/launch-freeze
       */
      public static async updateLaunchFreezeMode(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
          if (!AdminController.verifySuperAdmin(req, res)) return;

          const rawValue =
            req.body?.isLaunchFreeze !== undefined
              ? req.body.isLaunchFreeze
              : req.body?.launchFreezeMode;
          if (typeof rawValue !== 'boolean') {
            res.status(400).json({ error: 'יש לשלוח ערך בוליאני תקין עבור הקפאת השקה.' });
            return;
          }

          const settings = await prisma.systemSettings.upsert({
            where: { id: 1 },
            update: { launchFreezeMode: rawValue },
            create: {
              id: 1,
              supportPhone: '972500000000',
              maintenanceMode: false,
              launchFreezeMode: rawValue,
            },
          });

          invalidatePublicSettingsCache();
          const contact = await resolvePlatformSupportContact();

          res.status(200).json({
            message: settings.launchFreezeMode
              ? 'מצב הקפאת השקה הופעל: לקוחות רואים מסך "עולה בקרוב", בעוד שבעלי עסקים יכולים להירשם.'
              : 'המערכת נפתחה כעת לקהל הלקוחות הרחב!',
            launchFreezeMode: Boolean(settings.launchFreezeMode),
            isLaunchFreeze: Boolean(settings.launchFreezeMode),
            settings: toPublicSettings(settings as unknown as Record<string, unknown>, contact),
          });
        } catch (error) {
          next(error);
        }
      }
    

      /**
   * שליפת יומן גבייה ותשלומים של הפלטפורמה + סיכום תקבולים
   * GET /api/admin/billing
   */
  public static async getBillingHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      const payments = await prisma.platformPayment.findMany({
        include: {
          business: {
            select: {
              id: true,
              name: true,
              subscriptionStatus: true,
              monthlyFee: true,
              clearingSandbox: true,
              owner: { select: { name: true, phone: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const dummyPayment = (payment: { notes?: string | null; referenceNumber?: string | null }) => (
        /דמה|בדיק|טסט|sandbox|test|demo|dummy/i.test(`${payment.notes || ''} ${payment.referenceNumber || ''}`)
      );
      const settledMethod = new Set(['BANK_TRANSFER', 'CHECK', 'BIT_PAYBOX']);
      const clearedToBank = (payment: (typeof payments)[number]) => {
        const status = String(payment.status || '').toUpperCase();
        if (status !== 'PAID' && status !== 'CLEARED') return false;
        if (payment.business?.clearingSandbox) return false;
        if (dummyPayment(payment)) return false;
        if (payment.gatewayVerified || status === 'CLEARED') return true;
        return status === 'PAID' && settledMethod.has(String(payment.paymentMethod || '').toUpperCase()) && Boolean(payment.receiptNumber);
      };
      const realPayments = payments.filter((payment) => !payment.business?.clearingSandbox && !dummyPayment(payment));
      const clearedPayments = realPayments.filter(clearedToBank);
      const receipts = await prisma.digitalReceipt.findMany({
        where: { paymentId: { in: realPayments.map((payment) => payment.id) } },
      });
      const receiptByPayment = new Map(receipts.map((receipt) => [receipt.paymentId, receipt]));

      const totalCollected = Number(
        clearedPayments.reduce((sum, p) => sum + p.amount, 0).toFixed(2)
      );
      const awaitingApproval = (status: string) => status === 'PENDING' || status === 'PENDING_APPROVAL' || status === 'PENDING_GATEWAY';
      const totalPending = Number(
        realPayments.filter((p) => awaitingApproval(p.status)).reduce((sum, p) => sum + p.amount, 0).toFixed(2)
      );
      const totalFailed = Number(
        realPayments.filter((p) => p.status === 'FAILED').reduce((sum, p) => sum + p.amount, 0).toFixed(2)
      );

      res.status(200).json({
        summary: { totalCollected, totalPending, totalFailed },
        payments: realPayments.map((payment) => {
          const unpacked = unpackPaymentNotes(payment.notes);
          const receipt = receiptByPayment.get(payment.id);
          let purchased = payment.smsQuantity > 0 ? `חבילת ${payment.smsQuantity} הודעות SMS` : 'מנוי חודשי';
          try {
            const lines = payment.lineItemsJson ? JSON.parse(payment.lineItemsJson) : [];
            const labels = (Array.isArray(lines) ? lines : [])
              .filter((line: any) => Number(line?.amount) > 0 || line?.key === 'smsTopUp' || line?.key === 'sms')
              .map((line: any) => line.label)
              .filter(Boolean);
            if (labels.length) purchased = labels.join(' + ');
          } catch {
            /* נשארים עם תיאור ברירת המחדל */
          }
          return {
            ...payment,
            methodDetails: unpacked.details,
            notesHeadline: unpacked.headline,
            purchased,
            settledToAccount: clearedToBank(payment),
            receipt: receipt ? serializeReceipt(receipt, payment.business) : null,
          };
        }),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * תיעוד גבייה חדשה (העברה בנקאית, צ'ק, ביט/פייבוקס או דרישת תשלום) והפעלת מנוי אוטומטית
   * POST /api/admin/billing
   */
  public static async createPlatformPayment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      const { businessId, amount, paymentMethod, referenceNumber, status, billingMonth, dueDate, notes } = req.body;

      if (!businessId || !amount || Number(amount) <= 0) {
        res.status(400).json({ error: 'יש לבחור עסק ולהזין סכום חיוב תקין.' });
        return;
      }

      const paymentStatus = status || 'PAID';
      const defaultMonth = jerusalemMonthKey(new Date());

      const payment = await prisma.platformPayment.create({
        data: {
          businessId: Number(businessId),
          amount: Number(amount),
          paymentMethod: paymentMethod || 'BANK_TRANSFER',
          referenceNumber: referenceNumber ? String(referenceNumber).trim() : null,
          status: paymentStatus,
          billingMonth: billingMonth || defaultMonth,
          dueDate: dueDate ? new Date(dueDate) : null,
          notes: notes ? String(notes).trim() : null,
          submittedBy: 'ADMIN',
        },
      });

      // אם התשלום שולם/אושר — הפעל אוטומטית את המנוי ונעל מחזור של 30 יום
      if (paymentStatus === 'PAID') {
        const settled = await settleSuccessfulPayment(payment.id, { forceRenewal: true, gatewayVerified: true });
        payment.receiptNumber = settled.payment.receiptNumber;
      }

      res.status(201).json({
        message:
          paymentStatus === 'PAID'
            ? 'התשלום נרשם בהצלחה ומנוי העסק הופעל אוטומטית!'
            : 'דרישת התשלום / הצ׳ק הדחוי נרשמו בהמתנה לפירעון.',
        payment,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * עדכון סטטוס פירעון של חיוב (למשל סימון צ'ק דחוי כנפרע לחשבון הבנק)
   * PUT /api/admin/billing/:id/status
   */
  public static async updatePaymentStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      const paymentId = Number(req.params.id);
      const { status } = req.body;

      if (!['PAID', 'PENDING', 'PENDING_APPROVAL', 'FAILED'].includes(status)) {
        res.status(400).json({ error: 'סטטוס תשלום לא חוקי.' });
        return;
      }

      const currentPayment = await prisma.platformPayment.findUnique({ where: { id: paymentId } });
      if (!currentPayment) {
        res.status(404).json({ error: 'התקבול לא נמצא.' });
        return;
      }

      let updatedPayment = currentPayment;
      if (status === 'PAID') {
        const settled = await settleSuccessfulPayment(paymentId, { gatewayVerified: true });
        updatedPayment = settled.payment;
      } else {
        updatedPayment = await prisma.platformPayment.update({
          where: { id: paymentId },
          data: { status },
        });
      }

      if (status === 'PAID') {
        void recordPlatformActivity({
          sourceKey: `payment-approved:${paymentId}:${Date.now()}`,
          eventType: 'APPROVAL',
          title: 'אישור תשלום מנוי',
          detail: `תשלום #${paymentId} אושר והמנוי הופעל`,
        });
      }

      res.status(200).json({
        message: status === 'PAID' ? 'התשלום סומן כנפרע ומנוי העסק פעיל!' : 'סטטוס החיוב עודכן.',
        payment: updatedPayment,
      });
    } catch (error) {
      next(error);
    }
  }

  public static async updateBusinessDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.id);
      const name = String(req.body?.name || '').trim();
      const address = String(req.body?.address || '').trim();
      const contactPhone = String(req.body?.contactPhone || '').trim() || null;
      const category = String(req.body?.category || '');
      if (!businessId || Number.isNaN(businessId) || !name || !address || !BUSINESS_CATEGORIES.includes(category)) {
        res.status(400).json({ error: 'יש להזין שם, כתובת וקטגוריה תקינים.' });
        return;
      }

      const updated = await prisma.business.update({
        where: { id: businessId },
        data: { name, address, contactPhone, category: category as any },
        include: {
          owner: { select: { id: true, name: true, email: true, phone: true } },
          _count: { select: { appointments: true, staff: true, services: true } },
        },
      });
      res.status(200).json({
        message: 'פרטי העסק נשמרו.',
        business: withoutClearingSecrets(updated),
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getBusinessPackages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.id);
      const packages = await prisma.servicePackage.findMany({
        where: { businessId },
        include: { service: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      });
      res.status(200).json({ packages });
    } catch (error) {
      next(error);
    }
  }

  public static async updatePackageStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const packageId = Number(req.params.id);
      if (typeof req.body?.isActive !== 'boolean') {
        res.status(400).json({ error: 'יש לציין אם הכרטיסייה פעילה.' });
        return;
      }
      const updated = await prisma.servicePackage.update({
        where: { id: packageId },
        data: { isActive: req.body.isActive },
      });
      res.status(200).json({ message: updated.isActive ? 'הכרטיסייה הופעלה.' : 'הכרטיסייה הושבתה.', package: updated });
    } catch (error) {
      next(error);
    }
  }

  public static async markSupportRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((id: number) => id > 0) : [];
      await prisma.notification.updateMany({
        where: {
          userId: adminId,
          type: 'SUPPORT',
          ...(ids.length > 0 ? { id: { in: ids } } : {}),
        },
        data: { isRead: true },
      });
      res.status(200).json({ message: 'הפניות סומנו כנקראו.' });
    } catch (error) {
      next(error);
    }
  }

  public static async getSupportUnreadCount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const unreadCount = await countAdminUnread();
      res.status(200).json({ unreadCount });
    } catch (error) {
      next(error);
    }
  }

  public static async listSupportThreads(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const [threads, unreadCount] = await Promise.all([listSupportThreads(), countAdminUnread()]);
      res.status(200).json({ threads, unreadCount });
    } catch (error) {
      next(error);
    }
  }

  public static async markSupportThreadRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const threadId = Number(req.params.id);
      if (!threadId || Number.isNaN(threadId)) {
        res.status(400).json({ error: 'מזהה פנייה לא תקין.' });
        return;
      }
      await prisma.supportMessage.updateMany({
        where: { threadId, readByAdmin: false },
        data: { readByAdmin: true },
      });
      const unreadCount = await countAdminUnread();
      res.status(200).json({ message: 'הפנייה סומנה כנקראה.', unreadCount });
    } catch (error) {
      next(error);
    }
  }

  public static async updateSupportThreadStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const threadId = Number(req.params.id);
      const status = String(req.body?.status || '').trim().toUpperCase();
      if (!threadId || Number.isNaN(threadId)) {
        res.status(400).json({ error: 'מזהה פנייה לא תקין.' });
        return;
      }
      if (!SUPPORT_STATUS_VALUES.includes(status as SupportStatusValue)) {
        res.status(400).json({ error: 'סטטוס פנייה לא חוקי.' });
        return;
      }
      const updated = await prisma.supportThread.update({
        where: { id: threadId },
        data: { status: status as SupportStatusValue },
      });
      res.status(200).json({
        message: 'סטטוס הפנייה עודכן.',
        thread: { id: updated.id, status: updated.status, updatedAt: updated.updatedAt },
      });
    } catch (error) {
      next(error);
    }
  }

  public static async replyToSupportThread(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const threadId = Number(req.params.id);
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const body = String(req.body?.message || '').trim();
      if (!threadId || Number.isNaN(threadId) || !adminId) {
        res.status(400).json({ error: 'מזהה פנייה לא תקין.' });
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
      const textError = supportTextError(body, Boolean(imageUrl), 1);
      if (textError) {
        res.status(400).json({ error: textError });
        return;
      }

      const thread = await prisma.supportThread.findUnique({
        where: { id: threadId },
        include: { business: { select: { ownerId: true, name: true } } },
      });
      if (!thread) {
        res.status(404).json({ error: 'הפנייה לא נמצאה.' });
        return;
      }

      await prisma.supportMessage.create({
        data: {
          threadId,
          senderId: adminId,
          body,
          imageUrl,
          readByAdmin: true,
          readByOwner: false,
          fromPlatform: true,
          isAutoReply: false,
        },
      });

      const nextStatus: SupportStatusValue = thread.status === 'RESOLVED' || thread.status === 'OPEN' || thread.status === 'ARCHIVED' ? 'IN_PROGRESS' : thread.status;
      await prisma.supportThread.update({
        where: { id: threadId },
        data: { status: nextStatus },
      });

      if (thread.business?.ownerId) {
        await NotificationService.notifyUser({
          userId: thread.business.ownerId,
          title: 'תשובה ממרכז התמיכה',
          message: body || 'נשלחה תמונה בצ׳אט התמיכה.',
          type: 'SUPPORT',
          skipExternal: true,
        });
      }

      const threads = await listSupportThreads();
      const updated = threads.find((item) => item.id === threadId) || null;
      res.status(200).json({ message: 'התשובה נשלחה לבעל העסק.', thread: updated, unreadCount: await countAdminUnread() });
    } catch (error) {
      next(error);
    }
  }

  public static async listSupportConversations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const [conversations, unreadCount] = await Promise.all([listSupportConversations(), countAdminUnread()]);
      res.status(200).json({ conversations, unreadCount });
    } catch (error) {
      next(error);
    }
  }

  public static async getSupportBusinessConversation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      const existing = await loadAdminBusinessConversation(businessId);
      if (!existing) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      await markAdminBusinessRead(businessId);
      const [conversation, unreadCount] = await Promise.all([
        loadAdminBusinessConversation(businessId),
        countAdminUnread(),
      ]);
      res.status(200).json({ conversation, unreadCount });
    } catch (error) {
      next(error);
    }
  }

  public static async replyToSupportBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const body = String(req.body?.message || '').trim();
      if (!businessId || Number.isNaN(businessId) || !adminId) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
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
      const textError = supportTextError(body, Boolean(imageUrl), 1);
      if (textError) {
        res.status(400).json({ error: textError });
        return;
      }

      const sent = await appendAdminMessage(businessId, adminId, body, imageUrl);
      if (!sent) {
        res.status(404).json({ error: 'לא נמצאה פנייה לעסק הזה.' });
        return;
      }

      if (sent.ownerId) {
        await NotificationService.notifyUser({
          userId: sent.ownerId,
          title: 'תשובה ממרכז התמיכה',
          message: body || 'נשלחה תמונה בצ׳אט התמיכה.',
          type: 'SUPPORT',
          skipExternal: true,
        });
      }

      res.status(200).json({
        message: 'התשובה נשלחה לבעל העסק.',
        conversation: sent.conversation,
        unreadCount: await countAdminUnread(),
      });
    } catch (error) {
      next(error);
    }
  }

  public static async suggestSupportReply(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      const existing = await loadAdminBusinessConversation(businessId);
      if (!existing) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      const draft = await suggestAdminReply(businessId);
      res.status(200).json({ draft });
    } catch (error) {
      next(error);
    }
  }

  public static async updateSupportBusinessStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      const status = String(req.body?.status || '').trim().toUpperCase();
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      if (!SUPPORT_STATUS_VALUES.includes(status as SupportStatusValue)) {
        res.status(400).json({ error: 'סטטוס פנייה לא חוקי.' });
        return;
      }
      const conversation = await updateBusinessSupportStatus(businessId, status as SupportStatusValue);
      if (!conversation) {
        res.status(404).json({ error: 'לא נמצאה פנייה לעסק הזה.' });
        return;
      }
      res.status(200).json({ message: 'סטטוס הפנייה עודכן.', conversation });
    } catch (error) {
      next(error);
    }
  }

  public static async deleteSupportBusiness(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      if (!businessId || Number.isNaN(businessId)) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      const removed = await deleteBusinessSupportThread(businessId);
      if (!removed) {
        res.status(404).json({ error: 'לא נמצאה שיחה למחיקה.' });
        return;
      }
      res.status(200).json({ message: 'השיחה נמחקה.', unreadCount: await countAdminUnread() });
    } catch (error) {
      next(error);
    }
  }

  public static async deleteSupportAlert(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const alertId = Number(req.params.id);
      if (!alertId || Number.isNaN(alertId)) {
        res.status(400).json({ error: 'מזהה פנייה לא תקין.' });
        return;
      }
      const removed = await prisma.notification.deleteMany({
        where: { id: alertId, userId: adminId, type: 'SUPPORT' },
      });
      if (!removed.count) {
        res.status(404).json({ error: 'הפנייה לא נמצאה.' });
        return;
      }
      res.status(200).json({ message: 'הפנייה נמחקה מהארכיון.' });
    } catch (error) {
      next(error);
    }
  }

  public static async getActivityHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const events = await listPlatformActivity({
        q: String(req.query.q || ''),
        from: String(req.query.from || ''),
        to: String(req.query.to || ''),
        trash: String(req.query.trash || '') === '1',
      });
      res.status(200).json({ events, trash: String(req.query.trash || '') === '1' });
    } catch (error) {
      next(error);
    }
  }

  public static async deleteActivityEntry(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const id = Number(req.params.id);
      if (!id || Number.isNaN(id)) {
        res.status(400).json({ error: 'מזהה רשומה לא תקין.' });
        return;
      }
      const removed = await trashPlatformActivity(id);
      if (!removed) {
        res.status(404).json({ error: 'הרשומה לא נמצאה.' });
        return;
      }
      res.status(200).json({ message: 'הרשומה הועברה לסל המחזור.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * מחיקת כל יומן הפעילות של הפלטפורמה (סימון dismissed כדי שסנכרון לא יחזיר את הרשומות)
   * DELETE /api/admin/activity
   */
  public static async clearActivityHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const removed = await trashAllPlatformActivity();
      res.status(200).json({ message: 'היסטוריית הפעילות הועברה לסל המחזור.', removed });
    } catch (error) {
      next(error);
    }
  }

  /**
   * אישור בקשת תוספת מכסת SMS מתוך מרכז התמיכה
   * POST /api/admin/support/businesses/:businessId/approve-sms-quota
   */
  public static async approveSmsQuotaRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const businessId = Number(req.params.businessId);
      const adminId = Number((req as any).user?.userId || (req as any).user?.id);
      const amount = Number(req.body?.amount);
      if (!businessId || Number.isNaN(businessId) || !adminId) {
        res.status(400).json({ error: 'מזהה עסק לא תקין.' });
        return;
      }
      if (!Number.isInteger(amount) || amount < 1 || amount > 10000) {
        res.status(400).json({ error: 'אפשר לאשר תוספת בין 1 ל-10000 הודעות.' });
        return;
      }

      const existing = await loadAdminBusinessConversation(businessId);
      if (!existing) {
        res.status(404).json({ error: 'העסק לא נמצא.' });
        return;
      }
      const pending = pendingSmsQuotaRequest(existing.messages || []);
      if (pending !== amount) {
        res.status(400).json({ error: 'לא נמצאה בקשת תוספת מכסת SMS פתוחה בסכום הזה.' });
        return;
      }

      const updated = await applySmsCredits(businessId, amount);

      const reply = `אושרה תוספת של ${amount} הודעות SMS למכסת העסק. המכסה המעודכנת היא ${updated.smsQuota}.`;
      const sent = await appendAdminMessage(businessId, adminId, reply);
      if (sent?.ownerId) {
        await NotificationService.notifyUser({
          userId: sent.ownerId,
          title: 'אושרה תוספת מכסת SMS',
          message: reply,
          type: 'SUPPORT',
          skipExternal: true,
        });
      }

      res.status(200).json({
        message: `נוספו ${amount} הודעות למכסת ה-SMS של ${updated.name}.`,
        business: updated,
        conversation: sent?.conversation || null,
      });
    } catch (error) {
      next(error);
    }
  }

  public static async restoreActivityEntry(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const id = Number(req.params.id);
      if (!id || Number.isNaN(id)) {
        res.status(400).json({ error: 'מזהה רשומה לא תקין.' });
        return;
      }
      const restored = await restorePlatformActivity(id);
      if (!restored) {
        res.status(404).json({ error: 'הרשומה לא נמצאה בסל המחזור.' });
        return;
      }
      res.status(200).json({ message: 'הרשומה שוחזרה להיסטוריה.' });
    } catch (error) {
      next(error);
    }
  }

  public static async purgeActivityTrash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const removed = await purgeTrashedPlatformActivity();
      res.status(200).json({ message: 'סל המחזור רוקן לצמיתות.', removed });
    } catch (error) {
      next(error);
    }
  }

  public static async restoreSelectedActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (ids.length === 0) {
        res.status(400).json({ error: 'יש לבחור לפחות רשומה אחת לשחזור.' });
        return;
      }
      const restored = await restorePlatformActivityMany(ids);
      if (!restored) {
        res.status(404).json({ error: 'הרשומות שנבחרו לא נמצאו בסל המחזור.' });
        return;
      }
      res.status(200).json({ message: restored === 1 ? 'הרשומה שוחזרה להיסטוריה.' : `${restored} רשומות שוחזרו להיסטוריה.`, restored });
    } catch (error) {
      next(error);
    }
  }

  public static async purgeSelectedActivityTrash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (ids.length === 0) {
        res.status(400).json({ error: 'יש לבחור לפחות רשומה אחת למחיקה.' });
        return;
      }
      const removed = await purgeTrashedPlatformActivityMany(ids);
      if (!removed) {
        res.status(404).json({ error: 'הרשומות שנבחרו לא נמצאו בסל המחזור.' });
        return;
      }
      res.status(200).json({ message: removed === 1 ? 'הרשומה נמחקה לצמיתות.' : `${removed} רשומות נמחקו לצמיתות.`, removed });
    } catch (error) {
      next(error);
    }
  }

  public static async listSmsDemandAlerts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const alerts = await prisma.smsDemandAlert.findMany({
        where: { resolved: false },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      res.status(200).json({ alerts });
    } catch (error) {
      next(error);
    }
  }

  public static async resendBillingReceipt(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const paymentId = Number(req.params.id);
      const receipt = await prisma.digitalReceipt.findUnique({ where: { paymentId } });
      if (!receipt) {
        res.status(404).json({ error: 'לא נמצאה קבלה לתשלום הזה.' });
        return;
      }
      const sent = await emailDigitalReceipt(receipt);
      res.status(200).json({
        message: sent ? 'הקבלה נשלחה מחדש לאימייל.' : 'הקבלה זמינה, אך שליחת האימייל לא הושלמה.',
        sent,
        receipt: serializeReceipt(receipt),
      });
    } catch (error) {
      next(error);
    }
  }

  public static async getSmsProviderAlert(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const alert = await SmsService.getProviderAlert();
      res.status(200).json(alert);
    } catch (error) {
      next(error);
    }
  }

  public static async resetSmsProviderAlert(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      await SmsService.clearProviderAlert();
      res.status(200).json({ message: 'התראת ספק ה-SMS אופסה.', exhausted: false });
    } catch (error) {
      next(error);
    }
  }

  /**
   * יתרה חיה של ספק ה-SMS החיצוני ומספר הודעות יוצאות משוער לפלטפורמה.
   * GET /api/admin/sms-provider-balance
   */
  public static async getSmsProviderBalance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const balance = await SmsService.getExternalProviderBalance();
      res.status(200).json(balance);
    } catch (error) {
      next(error);
    }
  }

  /**
   * עדכון ידני של מאגר הודעות ה-SMS שנרכש לפלטפורמה.
   * PUT /api/admin/sms-manual-pool
   */
  public static async updateManualSmsPool(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const pool = Number(req.body?.pool ?? req.body?.manualSmsPool);
      if (!Number.isFinite(pool) || pool < 0 || pool > 10000000) {
        res.status(400).json({ error: 'יש להזין מספר הודעות תקין.' });
        return;
      }
      const manualSmsPool = await SmsService.setManualSmsPool(pool);
      await prisma.smsDemandAlert.updateMany({
        where: { resolved: false, requestedQty: { lte: manualSmsPool } },
        data: { resolved: true },
      });
      res.status(200).json({ message: 'מאגר ה-SMS הידני עודכן.', manualSmsPool });
    } catch (error) {
      next(error);
    }
  }

  /**
   * הוצאות התפעול של חודש: חד-פעמיות של אותו חודש, הוראות קבע פעילות, ואחוז מהכנסות החודש.
   * GET /api/admin/expenses?month=YYYY-MM
   */
  public static async listExpenses(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifyPlatformAdmin(req, res)) return;
      const month = normalizeMonth(req.query.month, currentExpenseMonth());
      if (!month) {
        res.status(400).json({ error: 'חודש לא תקין. יש להשתמש בפורמט YYYY-MM.' });
        return;
      }
      res.status(200).json(await buildExpenseMonthView(month));
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/admin/expenses
   */
  public static async createExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifyPlatformAdmin(req, res)) return;
      const parsed = parseExpenseBody(req.body, currentExpenseMonth());
      if (!parsed.data) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const expense = await prisma.systemExpense.create({ data: parsed.data });
      res.status(201).json({ message: 'ההוצאה נוספה.', expense });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/admin/expenses/:id
   */
  public static async updateExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifyPlatformAdmin(req, res)) return;
      const id = AdminController.expenseId(req, res);
      if (!id) return;
      const existing = await prisma.systemExpense.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'ההוצאה לא נמצאה.' });
        return;
      }
      const parsed = parseExpenseBody(
        {
          title: req.body?.title ?? existing.title,
          category: req.body?.category ?? existing.category,
          amount: req.body?.amount ?? existing.amount,
          isRecurring: req.body?.isRecurring ?? existing.isRecurring,
          isPercentageOfRevenue: req.body?.isPercentageOfRevenue ?? existing.isPercentageOfRevenue,
          month: req.body?.month ?? existing.month,
          notes: req.body?.notes ?? existing.notes,
        },
        existing.month,
      );
      if (!parsed.data) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      const expense = await prisma.systemExpense.update({ where: { id }, data: parsed.data });
      res.status(200).json({ message: 'ההוצאה עודכנה.', expense });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/admin/expenses/:id
   */
  public static async deleteExpense(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifyPlatformAdmin(req, res)) return;
      const id = AdminController.expenseId(req, res);
      if (!id) return;
      const existing = await prisma.systemExpense.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: 'ההוצאה לא נמצאה.' });
        return;
      }
      await prisma.systemExpense.delete({ where: { id } });
      res.status(200).json({ message: 'ההוצאה נמחקה.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/admin/users
   */
  public static async listUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;

      const role = queryText(req.query.role).toUpperCase();
      const q = queryText(req.query.q);
      const where: Prisma.UserWhereInput = {};
      if (role === 'CLIENT' || role === 'BUSINESS_OWNER' || role === 'STAFF' || role === 'SUPER_ADMIN' || role === 'ADMIN') {
        where.role = role as Role;
      }
      if (q) {
        const digits = q.replace(/\D/g, '');
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
          { businesses: { some: { name: { contains: q, mode: 'insensitive' } } } },
          { staffProfile: { is: { business: { name: { contains: q, mode: 'insensitive' } } } } },
        ];
      }

      const [users, total] = await Promise.all([
        prisma.user.findMany({
          where,
          take: 500,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            isBlocked: true,
            blockedReason: true,
            blockedAt: true,
            createdAt: true,
            businesses: { select: { name: true }, take: 1, orderBy: { createdAt: 'asc' } },
            staffProfile: { select: { business: { select: { name: true } } } },
          },
        }),
        prisma.user.count({ where }),
      ]);

      res.status(200).json({
        total,
        users: users.map((user) => ({
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          isBlocked: user.isBlocked,
          blockedReason: user.blockedReason,
          blockedAt: user.blockedAt,
          createdAt: user.createdAt,
          businessName: user.businesses[0]?.name || user.staffProfile?.business?.name || null,
        })),
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/admin/users/:userId/block
   */
  public static async setUserBlock(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const actorId = Number((req as any).user?.userId || (req as any).user?.id);
      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'מזהה משתמש לא תקין.' });
        return;
      }
      if (actorId === userId) {
        res.status(403).json({ error: 'לא ניתן לחסום את החשבון שממנו אתה מחובר.' });
        return;
      }

      const target = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, role: true },
      });
      if (!target) {
        res.status(404).json({ error: 'המשתמש לא נמצא.' });
        return;
      }

      const isBlocked = Boolean(req.body?.isBlocked);
      const blockedReason = String(req.body?.blockedReason || '').trim().slice(0, 300);
      if (isBlocked && blockedReason.length < 2) {
        res.status(400).json({ error: 'יש להזין סיבת חסימה.' });
        return;
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data: {
          isBlocked,
          blockedReason: isBlocked ? blockedReason : null,
          blockedAt: isBlocked ? new Date() : null,
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          isBlocked: true,
          blockedReason: true,
          blockedAt: true,
          createdAt: true,
        },
      });
      invalidateUserAccess(userId);

      void recordPlatformActivity({
        sourceKey: `user-block:${userId}:${Date.now()}`,
        eventType: 'APPROVAL',
        title: isBlocked ? 'חסימת משתמש' : 'ביטול חסימת משתמש',
        detail: `${target.name} · ${target.role}${isBlocked ? ` · ${blockedReason}` : ''}`,
      });

      res.status(200).json({
        message: isBlocked ? 'המשתמש נחסם ונותק מהמערכת.' : 'החסימה בוטלה.',
        user,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/admin/users/:userId
   */
  public static async deleteUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const actorId = Number((req as any).user?.userId || (req as any).user?.id);
      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        res.status(400).json({ error: 'מזהה משתמש לא תקין.' });
        return;
      }
      if (actorId === userId) {
        res.status(403).json({ error: 'לא ניתן למחוק את החשבון שממנו אתה מחובר.' });
        return;
      }

      const target = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, role: true },
      });
      if (!target) {
        res.status(404).json({ error: 'המשתמש לא נמצא.' });
        return;
      }
      if (target.role === 'SUPER_ADMIN') {
        res.status(403).json({ error: 'לא ניתן למחוק חשבון מנהל מערכת.' });
        return;
      }

      await purgeUserAccount(userId);
      void recordPlatformActivity({
        sourceKey: `user-delete:${userId}:${Date.now()}`,
        eventType: 'APPROVAL',
        title: 'מחיקת חשבון משתמש',
        detail: `${target.name} · ${target.role}`,
      });
      res.status(200).json({ message: 'החשבון הוסר לצמיתות.' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/admin/security/devices
   */
  public static async listAdminDevices(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const access = await listSuperAdminAccess(readDeviceId(req));
      res.status(200).json(access);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/admin/security/devices
   */
  public static async addAdminDevicePhone(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const result = await addSuperAdminPhone(String(req.body?.phone || ''), String(req.body?.label || ''));
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      const access = await listSuperAdminAccess(readDeviceId(req));
      res.status(201).json({ message: 'מספר הטלפון נוסף לרשימת המכשירים המורשים.', ...access });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/admin/security/devices/:entryId?kind=phone|device
   */
  public static async revokeAdminDevice(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const kind = queryText(req.query.kind) === 'phone' ? 'phone' : 'device';
      const result = await revokeSuperAdminEntry(kind, String(req.params.entryId || ''), readDeviceId(req));
      if (!result.ok) {
        res.status(result.status || 404).json({ error: result.error });
        return;
      }
      const access = await listSuperAdminAccess(readDeviceId(req));
      res.status(200).json({ message: kind === 'phone' ? 'המספר והמכשירים שאושרו דרכו הוסרו.' : 'הרשאת המכשיר בוטלה.', ...access });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/admin/traffic-stats
   * מבקרים ייחודיים, ביקורים, צפיות, רשימת מבקרים ואחוז המרה להרשמה.
   */
  public static async getTrafficStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const stats = await loadTrafficStats({
        from: queryText(req.query.from),
        to: queryText(req.query.to),
      });
      res.status(200).json(stats);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/admin/notifications
   * רשימת התראות מערכת למנהל, כולל מונה לא נקראו.
   */
  public static async listNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!userId || Number.isNaN(userId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }
      const payload = await listAdminNotifications(userId);
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/admin/notifications/read-all
   */
  public static async markNotificationsReadAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      if (!userId || Number.isNaN(userId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }
      await markAllAdminNotificationsRead(userId);
      res.status(200).json({ message: 'כל ההתראות סומנו כנקראו.', unreadCount: 0 });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PUT /api/admin/notifications/:id/read
   */
  public static async markNotificationRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!AdminController.verifySuperAdmin(req, res)) return;
      const userId = Number((req as any).user?.userId || (req as any).user?.id);
      const notificationId = Number(req.params.id);
      if (!userId || Number.isNaN(userId)) {
        res.status(401).json({ error: 'משתמש לא מורשה במערכת.' });
        return;
      }
      if (!notificationId || Number.isNaN(notificationId)) {
        res.status(400).json({ error: 'מזהה התראה לא תקין.' });
        return;
      }
      const updated = await markAdminNotificationRead(userId, notificationId);
      if (!updated) {
        res.status(404).json({ error: 'ההתראה לא נמצאה.' });
        return;
      }
      const payload = await listAdminNotifications(userId);
      res.status(200).json({ message: 'ההתראה סומנה כנקראה.', unreadCount: payload.unreadCount });
    } catch (error) {
      next(error);
    }
  }

}
