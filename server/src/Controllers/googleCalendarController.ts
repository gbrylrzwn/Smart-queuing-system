import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { google } from 'googleapis';
import prisma from '../Config/db';

const CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

const getOAuth2Client = () => {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const redirectUri = (process.env.GOOGLE_REDIRECT_URI || 'http://localhost:5000/api/google-calendar/callback').trim();

  if (!clientId || !clientSecret) {
    throw new Error('חיבור יומן Google אינו מוגדר בשרת.');
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
};

const clientAppUrl = () => (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

const readCalendarActor = (req: Request) => {
  const attached = ((req as any).user || {}) as { userId?: number; id?: number; staffId?: number; role?: string };
  let tokenClaims: { userId?: number; id?: number; staffId?: number; role?: string } = {};
  const header = String(req.headers.authorization || '');
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const secret = process.env.JWT_SECRET || '';
  if (raw && secret) {
    try {
      tokenClaims = jwt.verify(raw, secret) as typeof tokenClaims;
    } catch {
      tokenClaims = {};
    }
  }
  const userId = Number(tokenClaims.userId || tokenClaims.id || attached.userId || attached.id);
  const staffId = Number(tokenClaims.staffId || attached.staffId);
  return {
    userId: Number.isFinite(userId) && userId > 0 ? userId : 0,
    staffId: Number.isFinite(staffId) && staffId > 0 ? staffId : 0,
    role: String(tokenClaims.role || attached.role || ''),
  };
};

const findStaffForActor = async (actor: { userId: number; staffId: number }) => {
  if (actor.staffId) {
    const byStaffId = await prisma.staff.findUnique({ where: { id: actor.staffId } });
    if (byStaffId && (!actor.userId || !byStaffId.userId || byStaffId.userId === actor.userId)) {
      return byStaffId;
    }
  }
  if (actor.userId) {
    return prisma.staff.findUnique({ where: { userId: actor.userId } });
  }
  return null;
};

export class GoogleCalendarController {
  // 1. הפקת קישור התחברות רשמי של גוגל עבור בעל העסק או איש צוות
  static async getAuthUrl(req: Request, res: Response): Promise<void> {
    try {
      const actor = readCalendarActor(req);
      const oauth2Client = getOAuth2Client();

      if (actor.role === 'STAFF' || actor.staffId) {
        const staff = await findStaffForActor(actor);
        if (!staff) {
          res.status(404).json({ error: 'פרופיל איש הצוות לא נמצא.' });
          return;
        }
        const url = oauth2Client.generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          scope: [CALENDAR_EVENTS_SCOPE],
          state: `staff-${staff.id}`,
        });
        res.status(200).json({ url, isConnected: Boolean(staff.googleRefreshToken) });
        return;
      }

      if (actor.role !== 'BUSINESS_OWNER' || !actor.userId) {
        res.status(403).json({ error: 'אין הרשאה לחבר יומן Google.' });
        return;
      }

      const business = await prisma.business.findFirst({ where: { ownerId: actor.userId } });

      if (!business) {
        res.status(404).json({ error: 'לא נמצא עסק משויך לחשבון זה.' });
        return;
      }

      const url = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: [CALENDAR_EVENTS_SCOPE],
        state: String(business.id),
      });

      res.status(200).json({ url, isConnected: Boolean(business.googleRefreshToken) });
    } catch (error) {
      res.status(500).json({ error: 'שגיאה ביצירת קישור ההתחברות ליומן Google.' });
    }
  }

  // 2. קבלת אישור החיבור מגוגל ושמירת מפתח הסנכרון בשרת
  static async handleCallback(req: Request, res: Response): Promise<void> {
    const appUrl = clientAppUrl();
    const stateText = String(req.query.state || '');
    const staffMatch = stateText.match(/^staff-(\d+)$/);
    const failPath = staffMatch ? '/staff-dashboard?googleSync=error' : '/dashboard?googleSync=error';
    try {
      const { code } = req.query;

      if (!code) {
        res.redirect(`${appUrl}${failPath}`);
        return;
      }

      const oauth2Client = getOAuth2Client();
      const { tokens } = await oauth2Client.getToken(String(code));

      if (staffMatch) {
        const staffId = Number(staffMatch[1]);
        if (tokens.refresh_token) {
          await prisma.staff.update({
            where: { id: staffId },
            data: { googleRefreshToken: tokens.refresh_token },
          });
          await GoogleCalendarController.syncStaffUpcoming(staffId);
        }
        res.redirect(`${appUrl}/staff-dashboard?googleSync=success`);
        return;
      }

      const businessId = Number(stateText);
      if (!businessId) {
        res.redirect(`${appUrl}/dashboard?googleSync=error`);
        return;
      }

      if (tokens.refresh_token) {
        await prisma.business.update({
          where: { id: businessId },
          data: { googleRefreshToken: tokens.refresh_token },
        });
      }

      res.redirect(`${appUrl}/dashboard?googleSync=success`);
    } catch (error) {
      res.redirect(`${appUrl}${failPath}`);
    }
  }

  // 3. פונקציית עזר להוספת תור אוטומטית ליומן גוגל של העסק
  static async syncStaffUpcoming(staffId: number): Promise<void> {
    try {
      const staff = await prisma.staff.findUnique({
        where: { id: staffId },
        include: { business: { select: { address: true, name: true } } },
      });
      if (!staff?.googleRefreshToken) return;
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const appointments = await prisma.appointment.findMany({
        where: {
          staffId,
          isDeleted: false,
          status: { in: ['CONFIRMED', 'PENDING'] },
          date: { gte: start },
        },
        include: {
          client: { select: { name: true, phone: true } },
          service: { select: { name: true } },
        },
        orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
        take: 40,
      });
      const oauth2Client = getOAuth2Client();
      oauth2Client.setCredentials({ refresh_token: staff.googleRefreshToken });
      const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
      for (const appointment of appointments) {
        const dateIso = new Date(appointment.date).toISOString().split('T')[0];
        await calendar.events.insert({
          calendarId: 'primary',
          requestBody: {
            summary: `תור: ${appointment.client?.name || appointment.walkInName || 'לקוח/ה'} - ${appointment.service?.name || 'טיפול'}`,
            description: `עסק: ${staff.business?.name || ''}\nטלפון לקוח: ${appointment.client?.phone || 'לא הוזן'}`,
            location: staff.business?.address || '',
            start: { dateTime: `${dateIso}T${appointment.startTime || '09:00'}:00`, timeZone: 'Asia/Jerusalem' },
            end: { dateTime: `${dateIso}T${appointment.endTime || '10:00'}:00`, timeZone: 'Asia/Jerusalem' },
          },
        });
      }
    } catch (error) {
      console.error('שגיאה בסנכרון יומן איש הצוות:', error);
    }
  }

  static async syncAppointmentToGoogle(businessId: number, appointment: any): Promise<void> {
    try {
      const business = await prisma.business.findUnique({ where: { id: businessId } });
      if (!business || !business.googleRefreshToken) return;

      const oauth2Client = getOAuth2Client();
      oauth2Client.setCredentials({ refresh_token: business.googleRefreshToken });

      const calendar = google.calendar({ version: 'v3', auth: oauth2Client });
      const dateIso = new Date(appointment.date).toISOString().split('T')[0];

      await calendar.events.insert({
        calendarId: 'primary',
        requestBody: {
          summary: `תור: ${appointment.client?.name || 'לקוח/ה'} - ${appointment.service?.name || 'טיפול'}`,
          description: `טלפון לקוח: ${appointment.client?.phone || 'לא הוזן'}\nשירות: ${appointment.service?.name || ''}`,
          location: business.address || '',
          start: {
            dateTime: `${dateIso}T${appointment.startTime || '09:00'}:00`,
            timeZone: 'Asia/Jerusalem',
          },
          end: {
            dateTime: `${dateIso}T${appointment.endTime || '10:00'}:00`,
            timeZone: 'Asia/Jerusalem',
          },
        },
      });
    } catch (error) {
      console.error('שגיאה בסנכרון תור ליומן גוגל:', error);
    }
  }
}
