import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../Config/db';
import { AiService } from '../Services/aiService';

const CATEGORY_LABELS: Record<string, string> = {
  HAIR_SALON: 'מספרה ועיצוב שיער',
  CLINIC: 'קליניקה ומרפאה',
  BEAUTY_SALON: 'מכון יופי וקוסמטיקה',
  SPA: 'ספא וטיפולים',
  FITNESS_STUDIO: 'סטודיו ואימונים',
};

const extractOptionalUser = (req: Request): { userId: number; role: string } | null => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.split(' ').at(1);
    if (!token) return null;
    const secret = process.env.JWT_SECRET || 'smartqueue_secret_key';
    const decoded: any = jwt.verify(token, secret);
    const userId = Number(decoded?.id || decoded?.userId);
    const role = String(decoded?.role || 'CLIENT');
    if (!userId || isNaN(userId)) return null;
    return { userId, role };
  } catch {
    return null;
  }
};

export const askAiAssistant = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawQuestion = String(req.body?.question || '').trim();
    if (!rawQuestion) {
      res.status(400).json({ error: 'יש להזין שאלה.' });
      return;
    }
    if (rawQuestion.length > 400) {
      res.status(400).json({ error: 'השאלה ארוכה מדי (עד 400 תווים).' });
      return;
    }

    const authUser = extractOptionalUser(req);
    const role = authUser?.role || 'CLIENT';
    const userId = authUser?.userId || null;
    const currentPath = String(req.body?.currentPath || '/');
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];

    let systemInstruction = '';
    let assistantFacts: Record<string, unknown> = {};
    const nowStr = new Date().toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });
    if (role === 'BUSINESS_OWNER' && userId) {
      const myBusiness = await prisma.business.findFirst({
        where: { ownerId: userId },
        include: {
          services: { select: { name: true, price: true, durationMinutes: true } },
          workingHours: true,
        },
      });

      let ownerAnalyticsContext = 'טרם הוקם פרופיל עסק לחשבון זה.';
      if (myBusiness) {
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const [upcomingApps, monthPaidApps] = await Promise.all([
          prisma.appointment.findMany({
            where: {
              businessId: myBusiness.id,
              status: { in: ['CONFIRMED', 'PENDING'] },
              date: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
            },
            include: { service: { select: { name: true, price: true } } },
            orderBy: { date: 'asc' },
            take: 25,
          }),
          prisma.appointment.findMany({
            where: {
              businessId: myBusiness.id,
              status: 'PAID',
              date: { gte: startOfMonth },
            },
            include: { service: { select: { price: true } } },
          }),
        ]);

        const monthlyRevenue = monthPaidApps.reduce(
          (sum, a) => sum + Number(a.service?.price || 0),
          0
        );

        assistantFacts = {
          businessName: myBusiness.name,
          category: CATEGORY_LABELS[myBusiness.category] || myBusiness.category,
          address: myBusiness.address,
          services: myBusiness.services,
          workingHours: myBusiness.workingHours,
          upcomingAppointmentsCount: upcomingApps.length,
          upcomingScheduleSample: upcomingApps.slice(0, 10).map((a) => ({
            date: a.date instanceof Date ? a.date.toISOString().split('T').at(0) : a.date,
            time: `${a.startTime}-${a.endTime}`,
            service: a.service?.name,
            status: a.status,
          })),
          paidAppointmentsThisMonth: monthPaidApps.length,
          monthlyRevenueILS: monthlyRevenue,
        };
        ownerAnalyticsContext = JSON.stringify(assistantFacts);
      }

      systemInstruction = `
      אתה "היועץ העסקי החכם" של SmartQueue, המיועד אך ורק לבעלי עסקים.
      ענה בעברית טבעית ותמציתית ללא סימני כוכביות (**) או Markdown.
      התאריך והשעה בישראל: ${nowStr}. העמוד הנוכחי: ${currentPath}.
      חוקי הפרדת תפקידים ואבטחה:
      1. סייע אך ורק לבעל העסק בניהול העסק שלו: ניסוח הודעות שיווק והטבות בוואטסאפ ללקוחות, רעיונות למילוי שעות פנויות ביומן וניתוח הכנסות ותורים של העסק שלו.
      2. לעולם אל תפעל כנציג שירות לקוחות ואל תציג נתונים של עסקים אחרים. אם שואלים שאלה של לקוח קצה, הבהר שהממשק מוגדר כיועץ עסקי לניהול העסק שלך בלבד.
      3. אל תמציא נתונים כספיים שאינם מופיעים בנתונים המצורפים.
      נתוני העסק הפרטיים של בעל העסק המחובר בלבד: ${ownerAnalyticsContext}
      `.trim();
    } else if (role === 'SUPER_ADMIN' && userId) {
      const [totalBusinesses, activeSubs, trialSubs, suspendedSubs, totalAppointments] = await Promise.all([
        prisma.business.count(),
        prisma.business.count({ where: { subscriptionStatus: 'ACTIVE' } }),
        prisma.business.count({ where: { subscriptionStatus: 'TRIAL' } }),
        prisma.business.count({ where: { subscriptionStatus: 'SUSPENDED' } }),
        prisma.appointment.count(),
      ]);

      assistantFacts = {
        totalBusinesses,
        activeSubs,
        trialSubs,
        suspendedSubs,
        totalAppointments,
      };

      systemInstruction = `
      אתה "עוזר הניהול והתפעול" של מנהל המערכת הראשי (Super Admin) בפלטפורמת SmartQueue.
      ענה בעברית מקצועית, ברורה ותמציתית ללא סימני כוכביות (**) או Markdown. התאריך והשעה בישראל: ${nowStr}. העמוד הנוכחי: ${currentPath}.
      חוקי מסגור והגנת פרטיות מחמירים (חובה לציית ב-100%):
      1. תפקידך לסייע אך ורק בניהול הפלטפורמה, הבנת נתוני מנויים ומכסות, מדיניות הצטרפות, מצב תחזוקה, אבטחת מידע ותפעול מערכת SmartQueue.
      2. איסור מוחלט על חדירה לפרטיות: לעולם אל תחשוף מידע פרטי, פיננסי פנימי או רגיש של בעלי עסקים או לקוחות קצה (כגון מספרי טלפון אישיים, סיסמאות, פרטי אשראי, מחזורי הכנסות פרטיים של עסק ספציפי, רשימת לקוחות של עסק או תוכן תורים פרטיים). אם מנהל המערכת מבקש מידע פרטי כזה, סרב בנימוס והסבר שמידע זה מוגן תחת מדיניות הפרטיות ואינו נגיש לעוזר ה-AI.
      3. איסור על סטייה מנושא המערכת: אם נשאלת שאלה כללית שאינה קשורה לניהול מערכת SmartQueue (כגון פוליטיקה, מתכונים, בידור או ייעוץ שאינו מערכתי), השב בנימוס שאתה ממוקד אך ורק בניהול ותפעול פלטפורמת SmartQueue.
      4. אל תמציא נתונים שאינם מופיעים בסיכום המערכתי המצורף.
      סיכום נתוני פלטפורמה מצרפיים (ללא פרטים אישיים): סה"כ עסקים רשומים: ${totalBusinesses}, מנויים פעילים: ${activeSubs}, בתקופת ניסיון: ${trialSubs}, מושעים: ${suspendedSubs}, סה"כ תורים במערכת: ${totalAppointments}.
      `.trim();
    } else {
      const businesses: any[] = await prisma.business.findMany({
        where: { subscriptionStatus: { not: 'SUSPENDED' } },
        include: {
          services: { select: { name: true, price: true, durationMinutes: true } },
          workingHours: true,
        },
        take: 30,
      });

      let userAppointmentsContext = 'המשתמש אינו מחובר כרגע לחשבון.';
      if (userId) {
        const now = new Date();
        const myApps: any[] = await prisma.appointment.findMany({
          where: {
            clientId: userId,
            status: { in: ['CONFIRMED', 'PENDING'] },
            date: { gte: new Date(now.setHours(0, 0, 0, 0)) },
          },
          include: {
            business: { select: { name: true, address: true } },
            service: { select: { name: true, price: true } },
          },
          orderBy: { date: 'asc' },
          take: 10,
        });

        userAppointmentsContext =
          myApps.length > 0
            ? JSON.stringify(
                myApps.map((a: any) => ({
                  business: a.business?.name,
                  address: a.business?.address,
                  service: a.service?.name,
                  price: a.service?.price,
                  date: a.date instanceof Date ? a.date.toISOString().split('T').at(0) : a.date,
                  time: `${a.startTime}-${a.endTime}`,
                  staff: a.staffName || 'ללא העדפה',
                  status: a.status,
                }))
              )
            : 'למשתמש המחובר אין תורים עתידיים פעילים כרגע.';
      }

      const businessesSummary = businesses.map((b: any) => ({
        name: b.name,
        category: CATEGORY_LABELS[b.category] || b.category,
        address: b.address,
        services: (b.services || []).map((service: any) => ({
          name: service.name,
          price: service.price,
          durationMinutes: service.durationMinutes,
        })),
        workingHours: b.workingHours || [],
      }));
      assistantFacts = {
        businesses: businessesSummary,
        myAppointments: userId ? JSON.parse(userAppointmentsContext.startsWith('[') ? userAppointmentsContext : '[]') : [],
      };

      systemInstruction = `
      אתה העוזר החכם ללקוחות של מערכת קביעת התורים "SmartQueue | תור חכם".
      ענה בעברית טבעית ותמציתית ללא סימני כוכביות (**) או Markdown. התאריך בישראל: ${nowStr}. העמוד הנוכחי: ${currentPath}.
      חוקי הפרדת תפקידים ואבטחה:
      1. ענה אך ורק על נושאי לקוח קצה: חיפוש עסקים, מחירים, שעות פתיחה, קביעה/ביטול תורים, רשימת המתנה או תפעול האפליקציה ללקוח.
      2. איסור מוחלט על מענה עסקי: לעולם אל תספק ללקוח ייעוץ עסקי או שיווקי לניהול עסק, אל תנסח קמפיינים שיווקיים ואל תשיב על רווחיות או ניהול יומן של בעלי עסקים. אם לקוח מבקש עזרה עסקית, הסבר בנימוס שהעוזר מיועד לקביעת תורים ומידע ללקוחות בלבד.
      3. לעולם אל תחשוף מידע על משתמשים אחרים, טלפונים פרטיים או סיסמאות.
      נתוני העסקים הפעילים: ${JSON.stringify(businessesSummary)}
      נתוני התורים האישיים של הלקוח הנוכחי בלבד: ${userAppointmentsContext}
      `.trim();
    }
    const conversationContents = rawHistory.map((m: any) => ({
      role: m.sender === 'USER' ? 'user' : 'model',
      parts: [{ text: String(m.text || '') }],
    }));

    const lastMsg = conversationContents.at(-1);
    if (!lastMsg || lastMsg.parts.at(0)?.text !== rawQuestion) {
      conversationContents.push({
        role: 'user',
        parts: [{ text: rawQuestion }],
      });
    }

    const result = await AiService.generateAssistantAnswer({
      systemInstruction,
      contents: conversationContents,
      question: rawQuestion,
      role,
      facts: assistantFacts,
    });

    res.json({
      answer: result.answer || 'לא הצלחתי לנסח תשובה כרגע, אנא נסה לשאול שוב.',
      offerCopy: result.offerCopy,
    });
  } catch (err: any) {
    console.error('askAiAssistant error:', err);
    res.json({
      answer: 'לא הצלחתי לשלוף נתונים כרגע. נסה לשאול שוב בעוד רגע.',
      offerCopy: false,
    });
  }
};
