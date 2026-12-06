-- טלפון שני / מספר תמיכה על חשבון המשתמש (בשימוש מנהל המערכת)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "secondaryPhone" TEXT;

DO $$ BEGIN
  CREATE TYPE "SupportStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "SupportThread" (
  "id" SERIAL PRIMARY KEY,
  "businessId" INTEGER NOT NULL,
  "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportThread_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SupportMessage" (
  "id" SERIAL PRIMARY KEY,
  "threadId" INTEGER NOT NULL,
  "senderId" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "readByAdmin" BOOLEAN NOT NULL DEFAULT false,
  "readByOwner" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupportMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "SupportThread"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupportMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SupportThread_businessId_updatedAt_idx" ON "SupportThread"("businessId", "updatedAt");
CREATE INDEX IF NOT EXISTS "SupportThread_status_idx" ON "SupportThread"("status");
CREATE INDEX IF NOT EXISTS "SupportMessage_threadId_createdAt_idx" ON "SupportMessage"("threadId", "createdAt");
CREATE INDEX IF NOT EXISTS "SupportMessage_readByAdmin_idx" ON "SupportMessage"("readByAdmin");
