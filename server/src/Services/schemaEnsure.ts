import prisma from '../Config/db';

let ready: Promise<void> | null = null;

/** מוסיף עמודות חדשות בלי למחוק נתונים, גם לפני prisma db push. */
export function ensureRuntimeColumns(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const statements = [
        `ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3)`,
        `ALTER TABLE "PlatformActivityLog" ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "PlatformActivityLog" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3)`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "maintenanceMode" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "launchFreezeMode" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsUnitPrice" DOUBLE PRECISION NOT NULL DEFAULT 0.29`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsProviderExhausted" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsProviderExhaustedAt" TIMESTAMP(3)`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "platformSmsPool" INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "receiptSequence" INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "sms80PercentAlertSent" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "gatewayTransactionId" TEXT`,
        `ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "payerEmail" TEXT`,
        `ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "smsQuantity" INTEGER NOT NULL DEFAULT 0`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "PlatformPayment_gatewayTransactionId_key" ON "PlatformPayment" ("gatewayTransactionId")`,
        `CREATE TABLE IF NOT EXISTS "DigitalReceipt" (
          "id" SERIAL PRIMARY KEY,
          "receiptNumber" TEXT NOT NULL,
          "paymentId" INTEGER NOT NULL,
          "businessId" INTEGER NOT NULL,
          "amount" DOUBLE PRECISION NOT NULL,
          "payerName" TEXT,
          "payerEmail" TEXT,
          "payerPhone" TEXT,
          "businessName" TEXT NOT NULL,
          "platformName" TEXT NOT NULL DEFAULT 'SmartQueue',
          "platformDetailsJson" TEXT,
          "lineItemsJson" TEXT,
          "gatewayTransactionId" TEXT,
          "viewToken" TEXT NOT NULL,
          "htmlSnapshot" TEXT NOT NULL,
          "emailedAt" TIMESTAMP(3),
          "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "DigitalReceipt_receiptNumber_key" ON "DigitalReceipt" ("receiptNumber")`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "DigitalReceipt_paymentId_key" ON "DigitalReceipt" ("paymentId")`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "DigitalReceipt_viewToken_key" ON "DigitalReceipt" ("viewToken")`,
        `CREATE INDEX IF NOT EXISTS "DigitalReceipt_businessId_issuedAt_idx" ON "DigitalReceipt" ("businessId", "issuedAt")`,
        `CREATE TABLE IF NOT EXISTS "SmsDemandAlert" (
          "id" SERIAL PRIMARY KEY,
          "businessId" INTEGER NOT NULL,
          "businessName" TEXT NOT NULL,
          "requestedQty" INTEGER NOT NULL,
          "availableQty" INTEGER NOT NULL,
          "resolved" BOOLEAN NOT NULL DEFAULT false,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE INDEX IF NOT EXISTS "SmsDemandAlert_resolved_createdAt_idx" ON "SmsDemandAlert" ("resolved", "createdAt")`,
        `CREATE INDEX IF NOT EXISTS "SmsDemandAlert_businessId_createdAt_idx" ON "SmsDemandAlert" ("businessId", "createdAt")`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "superAdminAllowlist" TEXT`,
        `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isBlocked" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "blockedReason" TEXT`,
        `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "blockedAt" TIMESTAMP(3)`,
        `ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "googleRefreshToken" TEXT`,
        `CREATE TABLE IF NOT EXISTS "StaffHistoryHide" (
          "id" SERIAL PRIMARY KEY,
          "staffId" INTEGER NOT NULL,
          "appointmentId" INTEGER NOT NULL,
          "hiddenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "purged" BOOLEAN NOT NULL DEFAULT false
        )`,
        `ALTER TABLE "StaffHistoryHide" ADD COLUMN IF NOT EXISTS "purged" BOOLEAN NOT NULL DEFAULT false`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "StaffHistoryHide_staff_appointment_key" ON "StaffHistoryHide" ("staffId", "appointmentId")`,
        `CREATE TABLE IF NOT EXISTS "SystemExpense" (
          "id" SERIAL PRIMARY KEY,
          "title" TEXT NOT NULL,
          "category" TEXT NOT NULL,
          "amount" DOUBLE PRECISION NOT NULL,
          "isRecurring" BOOLEAN NOT NULL DEFAULT false,
          "isPercentageOfRevenue" BOOLEAN NOT NULL DEFAULT false,
          "month" TEXT NOT NULL,
          "notes" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE INDEX IF NOT EXISTS "SystemExpense_month_idx" ON "SystemExpense" ("month")`,
        `CREATE INDEX IF NOT EXISTS "SystemExpense_isRecurring_idx" ON "SystemExpense" ("isRecurring")`,
        `CREATE TABLE IF NOT EXISTS "DailySiteMetric" (
          "id" SERIAL PRIMARY KEY,
          "date" TEXT NOT NULL,
          "uniqueVisitors" INTEGER NOT NULL DEFAULT 0,
          "pageViews" INTEGER NOT NULL DEFAULT 0,
          "mobileVisitors" INTEGER NOT NULL DEFAULT 0,
          "desktopVisitors" INTEGER NOT NULL DEFAULT 0,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `ALTER TABLE "DailySiteMetric" ADD COLUMN IF NOT EXISTS "mobileVisitors" INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE "DailySiteMetric" ADD COLUMN IF NOT EXISTS "desktopVisitors" INTEGER NOT NULL DEFAULT 0`,
        `ALTER TABLE "SupportMessage" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "DailySiteMetric_date_key" ON "DailySiteMetric" ("date")`,
        `CREATE TABLE IF NOT EXISTS "SiteVisitor" (
          "id" SERIAL PRIMARY KEY,
          "visitorId" TEXT NOT NULL,
          "userId" INTEGER,
          "deviceType" TEXT NOT NULL,
          "location" TEXT,
          "visitCount" INTEGER NOT NULL DEFAULT 1,
          "pageViews" INTEGER NOT NULL DEFAULT 1,
          "firstVisitAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "lastVisitAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `ALTER TABLE "SiteVisitor" ADD COLUMN IF NOT EXISTS "userId" INTEGER`,
        `ALTER TABLE "SiteVisitor" ADD COLUMN IF NOT EXISTS "location" TEXT`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "SiteVisitor_visitorId_key" ON "SiteVisitor" ("visitorId")`,
        `CREATE INDEX IF NOT EXISTS "SiteVisitor_lastVisitAt_idx" ON "SiteVisitor" ("lastVisitAt")`,
        `CREATE INDEX IF NOT EXISTS "SiteVisitor_visitCount_idx" ON "SiteVisitor" ("visitCount")`,
        `CREATE INDEX IF NOT EXISTS "SiteVisitor_userId_idx" ON "SiteVisitor" ("userId")`,
        `CREATE TABLE IF NOT EXISTS "AdminAuthorizedPhone" (
          "id" TEXT PRIMARY KEY,
          "phoneLocal" TEXT NOT NULL,
          "phoneIntl" TEXT NOT NULL,
          "label" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        )`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "AdminAuthorizedPhone_phoneLocal_key" ON "AdminAuthorizedPhone" ("phoneLocal")`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "AdminAuthorizedPhone_phoneIntl_key" ON "AdminAuthorizedPhone" ("phoneIntl")`,
        `ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "smsEnabled" BOOLEAN NOT NULL DEFAULT true`,
        `CREATE INDEX IF NOT EXISTS "Business_ownerId_idx" ON "Business" ("ownerId")`,
        `CREATE INDEX IF NOT EXISTS "Business_subscriptionStatus_idx" ON "Business" ("subscriptionStatus")`,
        `CREATE INDEX IF NOT EXISTS "Staff_businessId_idx" ON "Staff" ("businessId")`,
        `CREATE INDEX IF NOT EXISTS "Service_businessId_idx" ON "Service" ("businessId")`,
        `CREATE INDEX IF NOT EXISTS "Appointment_businessId_date_idx" ON "Appointment" ("businessId", "date")`,
        `CREATE INDEX IF NOT EXISTS "Appointment_businessId_status_date_idx" ON "Appointment" ("businessId", "status", "date")`,
        `CREATE INDEX IF NOT EXISTS "Appointment_businessId_staffId_date_idx" ON "Appointment" ("businessId", "staffId", "date")`,
        `CREATE INDEX IF NOT EXISTS "Appointment_businessId_isDeleted_date_idx" ON "Appointment" ("businessId", "isDeleted", "date")`,
        `CREATE INDEX IF NOT EXISTS "Appointment_clientId_date_idx" ON "Appointment" ("clientId", "date")`,
        `CREATE INDEX IF NOT EXISTS "BlockedTime_businessId_date_idx" ON "BlockedTime" ("businessId", "date")`,
        `ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "link" TEXT`,
        `CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx" ON "Notification" ("userId", "createdAt")`,
        `CREATE INDEX IF NOT EXISTS "PlatformPayment_businessId_createdAt_idx" ON "PlatformPayment" ("businessId", "createdAt")`,
        `CREATE INDEX IF NOT EXISTS "PlatformPayment_status_idx" ON "PlatformPayment" ("status")`,
        `CREATE INDEX IF NOT EXISTS "ClientNote_businessId_clientId_createdAt_idx" ON "ClientNote" ("businessId", "clientId", "createdAt")`,
        `CREATE INDEX IF NOT EXISTS "SignedForm_businessId_clientId_signedAt_idx" ON "SignedForm" ("businessId", "clientId", "signedAt")`,
        `CREATE UNIQUE INDEX IF NOT EXISTS "Review_appointmentId_key" ON "Review" ("appointmentId")`,
        `CREATE INDEX IF NOT EXISTS "Review_businessId_createdAt_idx" ON "Review" ("businessId", "createdAt")`,
        `CREATE INDEX IF NOT EXISTS "Review_clientId_idx" ON "Review" ("clientId")`,
        `CREATE INDEX IF NOT EXISTS "Invoice_businessId_issuedAt_idx" ON "Invoice" ("businessId", "issuedAt")`,
        `CREATE INDEX IF NOT EXISTS "Invoice_businessId_appointmentId_idx" ON "Invoice" ("businessId", "appointmentId")`,
      ];
      for (const statement of statements) {
        await prisma.$executeRawUnsafe(statement);
      }
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}
