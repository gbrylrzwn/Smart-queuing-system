// src/app.ts
import { NotificationService } from './Services/notificationService';
import { ensureRuntimeColumns } from './Services/schemaEnsure';

import dotenv from 'dotenv';
import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import compression from 'compression';
import googleCalendarRoutes from './Routes/googleCalendarRoutes';
import smartBiRoutes from './Routes/smartBiRoutes';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { connectDB } from './Config/db';
import authRoutes from './Routes/authRoutes';
import appointmentRoutes from './Routes/appointmentRoutes';
import businessRoutes from './Routes/businessRoutes';
import { errorHandler } from './Middlewares/errorHandler';
import { sanitizeRequestBody } from './Middlewares/sanitizeBody';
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


dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const app: Application = express();

// חובה בסביבת ענן (Render) כדי שמגביל הבקשות יזהה נכון את כתובות המשתמשים
app.set('trust proxy', 1);

app.use(helmet());
app.use(compression({
  filter: (req, res) => {
    const accept = String(req.headers.accept || '');
    const type = String(res.getHeader('Content-Type') || '');
    if (accept.includes('text/event-stream') || type.includes('text/event-stream')) return false;
    return compression.filter(req, res);
  },
}));

const cleanClientUrl = process.env.CLIENT_URL?.replace(/\/$/, '');
const allowedOrigins = [
  'http://localhost:3000',
  'https://vercel.app',
  'https://smartqueue.co.il',
  'https://www.smartqueue.co.il',
  cleanClientUrl,
].filter(Boolean) as string[];

const corsOptions: cors.CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization', 'x-display-access', 'x-device-id'],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
};

app.use(cors(corsOptions));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) =>
    req.method === 'GET' &&
    (req.path === '/status' || req.path === '/admin/settings'),
  message: { error: 'יותר מדי בקשות נשלחו מכתובת זו. אנא נסה שוב בעוד מספר דקות.' },
});

app.use('/api', apiLimiter);

connectDB();

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(sanitizeRequestBody);

// מטמון זיכרון ל-30 שניות למניעת עומס שאילתות מיותר תחת עומס משתמשים
let cachedMaintenanceMode = false;
let lastSettingsCheck = 0;
let maintenanceRefresh: Promise<void> | null = null;

const refreshMaintenanceMode = (): Promise<void> => {
  if (!maintenanceRefresh) {
    maintenanceRefresh = (async () => {
      const settings = await prisma.systemSettings.findUnique({ where: { id: 1 } });
      cachedMaintenanceMode = Boolean(settings?.maintenanceMode);
      lastSettingsCheck = Date.now();
    })().finally(() => {
      maintenanceRefresh = null;
    });
  }
  return maintenanceRefresh;
};

app.use(async (req: Request, res: Response, next) => {
  if (
    req.path.startsWith('/api/admin') ||
    req.path.startsWith('/api/auth/login') ||
    req.path.startsWith('/api/analytics') ||
    req.path === '/api/status'
  ) {
    return next();
  }
  try {
    if (Date.now() - lastSettingsCheck > 30_000) {
      await refreshMaintenanceMode();
    }
    if (cachedMaintenanceMode) {
      res.status(503).json({
        error: 'המערכת נמצאת כעת בתחזוקה יזומה. נשוב לפעילות בהקדם!',
        maintenanceMode: true,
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

app.use(errorHandler);

app.get('/api/status', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'OK',
    message: 'The Smart Queuing Server is running perfectly.',
  });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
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

export default app;
