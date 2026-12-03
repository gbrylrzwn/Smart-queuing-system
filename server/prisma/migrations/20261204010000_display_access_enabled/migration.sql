-- מתג אב לגישת מסכים חיצוניים. כבוי כברירת מחדל, כך שמסך שכבר היה מחובר ננעל עד שהבעלים מאפשר גישה.
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "displayAccessEnabled" BOOLEAN NOT NULL DEFAULT false;
