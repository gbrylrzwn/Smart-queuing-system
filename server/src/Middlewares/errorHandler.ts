// src/Middlewares/errorHandler.ts
import { Request, Response, NextFunction } from 'express';

/**
 * Middleware מרכזי לטיפול ותפיסת שגיאות באפליקציה (Global Error Handler)
 * מתעד שגיאות בצורה מסודרת בשרת ומחזיר JSON נקי ללא חשיפת Stack Trace או פרטי מסד נתונים.
 */
export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction): void => {
  if (res.headersSent) {
    next(err);
    return;
  }

  let statusCode = Number(err?.statusCode || err?.status || 500);
  let clientMessage = 'אירעה שגיאה פנימית בשרת. אנא נסה שוב בעוד מספר רגעים.';

  if (err?.message === 'Not allowed by CORS') {
    statusCode = 403;
    clientMessage = 'הבקשה נחסמה על ידי מדיניות האבטחה (CORS).';
  } else if (err?.type === 'entity.too.large') {
    statusCode = 413;
    clientMessage = 'גודל הבקשה חורג מהמגבלה המותרת.';
  } else if (err instanceof SyntaxError && statusCode === 400) {
    statusCode = 400;
    clientMessage = 'מבנה הנתונים שנשלח (JSON) אינו תקין.';
  } else if (err?.code === 'P2002') {
    statusCode = 409;
    clientMessage = 'הרשומה כבר קיימת במערכת (התנגשות ייחודיות).';
  } else if (err?.code === 'P2025') {
    statusCode = 404;
    clientMessage = 'המשאב המבוקש לא נמצא.';
  } else if (statusCode >= 400 && statusCode < 500 && typeof err?.message === 'string' && err.message.trim()) {
    clientMessage = err.message.trim();
  }

  if (!Number.isInteger(statusCode) || statusCode < 400 || statusCode > 599) {
    statusCode = 500;
  }

  const logEntry = {
    level: statusCode >= 500 ? 'error' : 'warn',
    timestamp: new Date().toISOString(),
    method: req.method,
    path: req.originalUrl || req.url,
    statusCode,
    code: err?.code || undefined,
    message: err?.message || 'Unknown error',
  };

  console.error('[Global Error Handler]', JSON.stringify(logEntry));
  if (statusCode >= 500 && err?.stack) {
    console.error(err.stack);
  }

  res.status(statusCode).json({
    error: clientMessage,
    message: clientMessage,
  });
};
