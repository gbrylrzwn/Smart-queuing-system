-- מחזור מנוי משולם, זכויות נעולות והסרות שממתינות לסוף המחזור
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "subscriptionPaidUntil" TIMESTAMP(3);
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "paidMonthlySmsQuota" INTEGER;
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "paidWaitingRoomAddon" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "paidKioskAddon" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "pendingDowngradeJson" TEXT;
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "violationReason" TEXT;

-- פרטי חשבון וביט לקבלת תשלומי מנוי
ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "receivingBankName" TEXT;
ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "receivingBankBranch" TEXT;
ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "receivingBankAccount" TEXT;
ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "receivingBeneficiaryName" TEXT;
ALTER TABLE "SystemSettings" ADD COLUMN IF NOT EXISTS "bitPayboxPhone" TEXT;

-- פרטי אשף תשלום עצמי על יומן התקבולים
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "payerName" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "payerBusinessId" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "transferDate" TIMESTAMP(3);
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "senderPhone" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "proofUrl" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "smsBundle" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "lineItemsJson" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "receiptNumber" TEXT;
ALTER TABLE "PlatformPayment" ADD COLUMN IF NOT EXISTS "submittedBy" TEXT NOT NULL DEFAULT 'ADMIN';
