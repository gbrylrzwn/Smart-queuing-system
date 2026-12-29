// src/app.ts
import { NotificationService } from './Services/notificationService';
import { ensureRuntimeColumns } from './Services/schemaEnsure';
import { getMaintenanceMode } from './Services/systemMode';

import dotenv from 'dotenv';
import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import compression from 'compression';
import googleCalendarRoutes from './Routes/googleCalendarRoutes';
import smartBiRoutes from './Routes/smartBiRoutes';
import helmet from 'helmet';

import { connectDB } from './Config/db';
import authRoutes from './Routes/authRoutes';
import appointmentRoutes from './Routes/appointmentRoutes';
import businessRoutes from './Routes/businessRoutes';
import { errorHandler } from './Middlewares/errorHandler';
import { sanitizeRequestBody } from './Middlewares/sanitizeBody';
import { apiLimiter } from './Middlewares/rateLimiters';
import adminRoutes from './Routes/adminRoutes';
import bcrypt from 'bcrypt';
import prisma from './Config/db';
import crmRoutes from './Routes/crmRoutes';
import passkeyRoutes from './Routes/passkeyRoutes';
import aiRoutes from './Routes/aiRoutes';
import invoiceRoutes from './Routes/invoiceRoutes';
import path from 'path';
import staffRoutes from './Routes/staffRoutes';
import queueRoutes from './Routes/queueRoutes';
import analyticsRoutes from './Routes/analyticsRoutes';
import receiptRoutes from './Routes/receiptRoutes';
import reviewRoutes from './Routes/reviewRoutes';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

// מאזינים גלובליים לשגיאות תהליך בלתי נתפסות — מתעדים בלוג מסודר ומונעים קריסה פתאומית של השרת
if (!(globalThis as any).__smartQueueProcessGuardsInstalled) {
  (globalThis as any).__smartQueueProcessGuardsInstalled = true;

  process.on('unhandledRejection', (reason: unknown) => {
    const detail =
      reason instanceof Error
        ? { name: reason.name, message: reason.message, stack: reason.stack }
        : { message: String(reason) };
    console.error('[Process Guard: unhandledRejection]', JSON.stringify({
      timestamp: new Date().toISOString(),
      ...detail,
    }));
  });

  process.on('uncaughtException', (err: Error) => {
    console.error('[Process Guard: uncaughtException]', JSON.stringify({
      timestamp: new Date().toISOString(),
      name: err?.name || 'Error',
      message: err?.message || String(err),
      stack: err?.stack,
    }));
  });
}

const app: Application = express();

// חובה בסביבת ענן (Render) כדי שמגביל הבקשות וה-Cookies יזהו נכון את כתובות המשתמשים ו-HTTPS
app.set('trust proxy', 1);
app.disable('x-powered-by');

const isProduction = process.env.NODE_ENV === 'production';

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProduction
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
  })
);

app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      const accept = String(req.headers.accept || '');
      const type = String(res.getHeader('Content-Type') || '');
      if (accept.includes('text/event-stream') || type.includes('text/event-stream')) return false;
      return compression.filter(req, res);
    },
  })
);

const cleanClientUrl = process.env.CLIENT_URL?.replace(/\/$/, '');
const allowedOrigins = [
  'https://smartqueue.co.il',
  'https://www.smartqueue.co.il',
  'https://vercel.app',
  ...(isProduction ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000']),
  cleanClientUrl,
].filter(Boolean) as string[];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (
      !origin ||
      allowedOrigins.includes(origin) ||
      /^https:\/\/[a-z0-9-]+\.smartqueue\.co\.il$/i.test(origin) ||
      origin.endsWith('.vercel.app')
    ) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'x-display-access', 'x-device-id', 'x-gateway-signature'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
};

app.use(cors(corsOptions));

app.use('/api', apiLimiter);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(sanitizeRequestBody);

// בדיקת בריאות חיה לניטור רציף (Render / UptimeRobot): בודקת חיבור PostgreSQL חי (SELECT 1) ומצב זיכרון
app.get('/api/health', async (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  const memory = {
    rssMB: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMB: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    heapTotalMB: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
    heapUsagePercent: mem.heapTotal > 0 ? Number(((mem.heapUsed / mem.heapTotal) * 100).toFixed(1)) : 0,
  };
  const uptimeSeconds = Math.floor(process.uptime());
  const timestamp = new Date().toISOString();

  res.setHeader('Cache-Control', 'no-store');

  const dbStart = Date.now();
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('DB_HEALTH_TIMEOUT')), 5000).unref()
      ),
    ]);
    const dbLatencyMs = Date.now() - dbStart;
    res.status(200).json({
      status: 'OK',
      db: 'connected',
      dbLatencyMs,
      memory,
      uptimeSeconds,
      timestamp,
    });
  } catch (err: any) {
    console.error('[Health Check Failed]:', err?.message || err);
    res.status(503).json({
      status: 'DEGRADED',
      db: 'disconnected',
      memory,
      uptimeSeconds,
      timestamp,
    });
  }
});

app.get('/api/status', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'OK',
    message: 'The Smart Queuing Server is running perfectly.',
  });
});

// בדיקת מצב תחזוקה (נפרד לחלוטין מהקפאת השקה ומתעדכן מיידית בעת שינוי)
app.use(async (req: Request, res: Response, next) => {
  if (
    req.path.startsWith('/api/admin') ||
    req.path.startsWith('/api/auth/login') ||
    req.path.startsWith('/api/auth/logout') ||
    req.path.startsWith('/api/auth/admin-device') ||
    req.path.startsWith('/api/passkey/login') ||
    req.path.startsWith('/api/analytics') ||
    req.path === '/api/health' ||
    req.path === '/api/status'
  ) {
    return next();
  }
  try {
    const isMaintenance = await getMaintenanceMode();
    if (isMaintenance) {
      res.status(503).json({
        error: 'המערכת נמצאת כעת בתחזוקה יזומה. נשוב לפעילות בהקדם!',
        maintenanceMode: true,
        isMaintenanceMode: true,
      });
      return;
    }
  } catch {}
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/business', businessRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/google-calendar', googleCalendarRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/smart-bi', smartBiRoutes);
app.use('/api/passkey', passkeyRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/receipts', receiptRoutes);
app.use('/api/reviews', reviewRoutes);

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'הנתיב המבוקש לא נמצא.' });
});

app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (require.main === module) {
  connectDB();

  const server = app.listen(PORT, () => {
    console.log(`[Server]: API is operating securely on port ${PORT}`);
    NotificationService.startReminderScheduler();

    (async () => {
      try {
        await ensureRuntimeColumns();
      } catch (err) {
        console.error('שגיאה בהשלמת עמודות מסד הנתונים:', err);
      }
      try {
        const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
        const adminPassword = process.env.ADMIN_PASSWORD;
        if (adminEmail && adminPassword) {
          const hashedPassword = await bcrypt.hash(adminPassword, 10);
          await prisma.user.upsert({
            where: { email: adminEmail },
            update: { role: 'SUPER_ADMIN', password: hashedPassword },
            create: {
              name: 'מנהל מערכת ראשי',
              email: adminEmail,
              password: hashedPassword,
              phone: '0500000000',
              role: 'SUPER_ADMIN',
            },
          });
          console.log(`👑 חשבון מנהל ראשי (SUPER_ADMIN) מסונכרן ומוכן: ${adminEmail}`);
        }
      } catch (err) {
        console.error('שגיאה באתחול מנהל ראשי:', err);
      }
    })();
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[Server]: Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      try {
        await prisma.$disconnect();
      } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

export default app;
