-- תמונה אופציונלית להודעת תמיכה בין בעל עסק למנהל המערכת
ALTER TABLE "SupportMessage" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;
