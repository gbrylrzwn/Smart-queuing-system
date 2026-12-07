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
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsUnitPrice" DOUBLE PRECISION NOT NULL DEFAULT 0.29`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsProviderExhausted" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "smsProviderExhaustedAt" TIMESTAMP(3)`,
        `ALTER TABLE "Staff" ADD COLUMN IF NOT EXISTS "googleRefreshToken" TEXT`,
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
