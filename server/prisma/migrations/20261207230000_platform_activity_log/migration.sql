-- יומן פעילות פלטפורמה למנהל המערכת
CREATE TABLE "PlatformActivityLog" (
    "id" SERIAL NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformActivityLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformActivityLog_sourceKey_key" ON "PlatformActivityLog"("sourceKey");
CREATE INDEX "PlatformActivityLog_dismissed_occurredAt_idx" ON "PlatformActivityLog"("dismissed", "occurredAt");
CREATE INDEX "PlatformActivityLog_eventType_idx" ON "PlatformActivityLog"("eventType");
