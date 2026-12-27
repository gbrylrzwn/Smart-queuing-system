import { Request } from 'express';
import rateLimit from 'express-rate-limit';

/**
 * מגביל בקשות כללי ל-API:
 * מאוזן לעסקים עמוסים ומדלג על בדיקות בריאות ורענון אוטומטי של מסכי קיוסק/המתנה.
 */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2500,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) => {
    if (req.method !== 'GET') return false;
    return (
      req.path === '/health' ||
      req.path === '/status' ||
      req.path === '/admin/settings' ||
      req.path === '/admin/notifications' ||
      req.path.startsWith('/queue/waiting-room/') ||
      req.path.startsWith('/queue/kiosk/')
    );
  },
  message: { error: 'יותר מדי בקשות נשלחו מכתובת זו. אנא נסה שוב בעוד מספר דקות.' },
});

/**
 * הגנה מפני Brute Force על נתיבי התחברות, הרשמה, איפוס סיסמה ואימות OTP/Passkey.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'בוצעו יותר מדי ניסיונות התחברות. אנא המתן מספר דקות ונסה שנית.' },
});

/**
 * הגנה מפני הצפת SMS (SMS Pumping) בנתיבי שליחת קוד אימות למשתמשים.
 */
export const smsOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'נשלחו יותר מדי בקשות לקוד אימות. אנא המתן מספר דקות ונסה שוב.' },
});

/**
 * מגבלת קצב ייעודית לעמדת קיוסק פעילה (טאבלט אחד בעסק עמוס המשרת לקוחות רבים מאותה כתובת IP).
 */
export const kioskOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'עמדת הכניסה בעומס זמני. אנא המתן רגע ונסה שוב.' },
});

/**
 * הגנה מפני הצפת בקשות קביעת תורים ורשימות המתנה, תוך התאמה לעסקים עמוסים.
 */
export const bookingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'נשלחו יותר מדי בקשות לקביעת תורים בזמן קצר. אנא המתן מספר דקות.' },
});

/**
 * הגנה מפני ניחוש קוד PIN בן 4 ספרות בפתיחת מסך המתנה או עמדת קיוסק.
 */
export const displayUnlockLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'בוצעו יותר מדי ניסיונות לפתיחת המסך. אנא המתן מספר דקות ונסה שוב.' },
});
