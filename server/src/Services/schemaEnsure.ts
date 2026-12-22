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
