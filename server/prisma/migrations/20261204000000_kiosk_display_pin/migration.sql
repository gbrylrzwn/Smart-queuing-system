-- קוד גישה בן 4 ספרות למסך ההמתנה ולעמדת הכניסה, וסימון הגעה מהעמדה
ALTER TABLE "Business" ADD COLUMN IF NOT EXISTS "kioskDisplayPin" TEXT;
ALTER TABLE "Appointment" ADD COLUMN IF NOT EXISTS "arrivedAt" TIMESTAMP(3);
