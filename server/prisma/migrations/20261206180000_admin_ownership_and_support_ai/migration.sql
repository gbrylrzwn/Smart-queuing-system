-- אימייל תמיכה נוסף למנהל המערכת, וסימון הודעות תמיכה שנשלחו מהפלטפורמה או מהעוזר האוטומטי
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "secondaryEmail" TEXT;

ALTER TABLE "SupportMessage" ADD COLUMN IF NOT EXISTS "fromPlatform" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SupportMessage" ADD COLUMN IF NOT EXISTS "isAutoReply" BOOLEAN NOT NULL DEFAULT false;

UPDATE "SupportMessage" AS message
SET "fromPlatform" = true
FROM "User" AS sender
WHERE message."senderId" = sender.id
  AND sender.role = 'SUPER_ADMIN'
  AND message."fromPlatform" = false;
