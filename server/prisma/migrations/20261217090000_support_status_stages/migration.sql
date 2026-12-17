-- שלבי טיפול נוספים לפניות תמיכה: המתנה לתגובת העסק וארכיון
ALTER TYPE "SupportStatus" ADD VALUE IF NOT EXISTS 'AWAITING_BUSINESS';
ALTER TYPE "SupportStatus" ADD VALUE IF NOT EXISTS 'ARCHIVED';
