import prisma from '../Config/db';
import { AiService } from '../Services/aiService';
import { presentSupportImage } from './supportImage';

export const SUPPORT_STATUS_VALUES = ['OPEN', 'IN_PROGRESS', 'AWAITING_BUSINESS', 'RESOLVED', 'ARCHIVED'] as const;
export type SupportStatusValue = (typeof SUPPORT_STATUS_VALUES)[number];

export type SupportPhoneLine = {
  label: string;
  display: string;
  international: string;
};

const AUTO_REPLY_LIMIT_MS = 6000;

export function toInternationalPhone(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `972${digits.slice(1)}`;
  return digits;
}

export function displayLocalPhone(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('972') && digits.length >= 11) return `0${digits.slice(3)}`;
  return String(raw || '').trim();
}

export function normalizeDefaultBusinessStatus(value: unknown): 'TRIAL' | 'SUSPENDED' | null {
  const raw = String(value || '').trim().toUpperCase();
  if (raw === 'SUSPENDED' || raw.includes('SUSPENDED')) return 'SUSPENDED';
  if (raw === 'TRIAL' || raw.includes('TRIAL')) return 'TRIAL';
  return null;
}

/** מספר הוואטסאפ/מסרון של התמיכה: טלפון שני של המנהל, ואם אין — הטלפון הראשי, ואז המספר השמור בהגדרות. */
export async function resolvePlatformSupportContact() {
  const [admin, settings] = await Promise.all([
    prisma.user.findFirst({
      where: { role: 'SUPER_ADMIN' },
      orderBy: { id: 'asc' },
      select: { id: true, name: true, email: true, phone: true, secondaryPhone: true, secondaryEmail: true },
    }),
    prisma.systemSettings.findUnique({ where: { id: 1 } }),
  ]);

  const phone =
    toInternationalPhone(admin?.secondaryPhone) ||
    toInternationalPhone(admin?.phone) ||
    toInternationalPhone(settings?.supportPhone) ||
    '972500000000';

  const phones: SupportPhoneLine[] = [];
  const primaryInternational = toInternationalPhone(admin?.phone);
  const secondaryInternational = toInternationalPhone(admin?.secondaryPhone);
  if (primaryInternational) {
    phones.push({
      label: 'טלפון ראשי',
      display: displayLocalPhone(admin?.phone),
      international: primaryInternational,
    });
  }
  if (secondaryInternational) {
    phones.push({
      label: 'טלפון תמיכה',
      display: displayLocalPhone(admin?.secondaryPhone),
      international: secondaryInternational,
    });
  }

  const primaryEmail = String(admin?.email || '').trim();
  const configuredSecondaryEmail = String(admin?.secondaryEmail || '').trim();
  const supportEmail = configuredSecondaryEmail || primaryEmail;

  return {
    adminId: admin?.id ?? null,
    name: admin?.name || 'מנהל המערכת',
    email: supportEmail,
    primaryEmail,
    supportEmail,
    configuredSecondaryEmail,
    phone,
    primaryPhone: primaryInternational,
    secondaryPhone: secondaryInternational,
    phones,
  };
}

export function publicSupportContact(contact: Awaited<ReturnType<typeof resolvePlatformSupportContact>>) {
  const supportEmail = String(contact.configuredSecondaryEmail || '').trim();
  return {
    name: contact.name,
    phone: contact.phone,
    email: supportEmail,
    supportEmail,
    primaryPhone: contact.primaryPhone,
    secondaryPhone: contact.secondaryPhone,
    phones: contact.phones,
  };
}

const senderSelect = { id: true, name: true, role: true } as const;

export function mapSupportMessage(message: {
  id: number;
  body: string;
  imageUrl?: string | null;
  createdAt: Date;
  readByAdmin: boolean;
  readByOwner: boolean;
  senderId: number;
  fromPlatform?: boolean;
  isAutoReply?: boolean;
  sender: { id: number; name: string; role: string };
}) {
  const fromPlatform = message.fromPlatform === true || message.sender?.role === 'SUPER_ADMIN';
  const isAutoReply = Boolean(message.isAutoReply);
  return {
    id: message.id,
    body: message.body,
    imageUrl: presentSupportImage(message.imageUrl),
    createdAt: message.createdAt,
    readByAdmin: message.readByAdmin,
    readByOwner: message.readByOwner,
    senderId: message.senderId,
    senderName: message.sender?.name || '',
    senderRole: message.sender?.role || '',
    fromPlatform,
    isAutoReply,
    fromAdmin: fromPlatform && !isAutoReply,
  };
}

export async function countAdminUnread(): Promise<number> {
  return prisma.supportMessage.count({
    where: {
      readByAdmin: false,
      isAutoReply: false,
      fromPlatform: false,
      sender: { role: { not: 'SUPER_ADMIN' } },
    },
  });
}

export async function loadBusinessConversation(businessId: number) {
  const threads = await prisma.supportThread.findMany({
    where: { businessId },
    orderBy: { createdAt: 'asc' },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
        include: { sender: { select: senderSelect } },
      },
    },
  });

  const latest = threads[threads.length - 1] || null;
  return {
    status: latest?.status || null,
    threadId: latest?.id || null,
    messages: threads.flatMap((thread) => thread.messages.map(mapSupportMessage)),
  };
}

export async function loadAdminBusinessConversation(businessId: number) {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: {
      id: true,
      name: true,
      subscriptionStatus: true,
      owner: { select: { id: true, name: true, phone: true, email: true } },
    },
  });
  if (!business) return null;
  const conversation = await loadBusinessConversation(businessId);
  return { business, ...conversation };
}

export async function markOwnerSupportRead(businessId: number): Promise<void> {
  await prisma.supportMessage.updateMany({
    where: {
      readByOwner: false,
      thread: { businessId },
      OR: [{ fromPlatform: true }, { sender: { role: 'SUPER_ADMIN' } }],
    },
    data: { readByOwner: true },
  });
}

export async function markAdminBusinessRead(businessId: number): Promise<void> {
  await prisma.supportMessage.updateMany({
    where: {
      readByAdmin: false,
      thread: { businessId },
    },
    data: { readByAdmin: true },
  });
}

export async function appendOwnerMessage(businessId: number, ownerId: number, body: string, imageUrl?: string | null) {
  const latest = await prisma.supportThread.findFirst({
    where: { businessId },
    orderBy: { updatedAt: 'desc' },
  });

  const thread =
    !latest || latest.status === 'RESOLVED' || latest.status === 'ARCHIVED'
      ? await prisma.supportThread.create({ data: { businessId, status: 'OPEN' } })
      : latest;

  await prisma.supportMessage.create({
    data: {
      threadId: thread.id,
      senderId: ownerId,
      body,
      imageUrl: imageUrl || null,
      readByOwner: true,
      readByAdmin: false,
      fromPlatform: false,
      isAutoReply: false,
    },
  });

  const ownerNextStatus: SupportStatusValue = thread.status === 'AWAITING_BUSINESS' ? 'IN_PROGRESS' : thread.status;
  await prisma.supportThread.update({
    where: { id: thread.id },
    data: { status: ownerNextStatus, updatedAt: new Date() },
  });

  return loadBusinessConversation(businessId);
}

const isAiFailure = (text: string) =>
  text.includes('שגיאת חיבור לשירות הבינה המלאכותית') ||
  text.includes('לא התקבלה תשובה חיה');

const fallbackOwnerAutoReply = (message: string): string => {
  const parts = [
    'שלום, קיבלנו את פנייתכם. זהו מענה ראשוני אוטומטי, ומנהל המערכת יכול להמשיך את הטיפול באותו שרשור.',
  ];
  if (/מנוי|חיוב|תשלום|חשבונ|קבלה|סליקה|מחיר|תעריף|ניסיון/.test(message)) {
    parts.push(
      'בנושא מנוי וחיוב: הסטטוס (ניסיון, פעיל או מושעה), התעריף החודשי והתשלום נמצאים במסך "מנוי, מכסות ותמיכה". מחזור ששולם נשאר בתוקף עד תאריך הסיום, והסרת תוסף נכנסת לתוקף רק בסוף המחזור.'
    );
  }
  if (/תוסף|מסך המתנה|קיוסק|עמדה|כניסה/.test(message)) {
    parts.push(
      'בנושא מסך ההמתנה ועמדת הקיוסק: שניהם כלולים בחבילה בלי תוספת תשלום, וניתן להפעיל או לכבות אותם ממסך המנוי. אחרי ההפעלה, קוד המסך והחיבור מופיעים בהגדרות החשבון תחת "פרופיל העסק וחיבורים".'
    );
  }
  if (/sms|מסרון|מכסה|הודעות|וואטסאפ|whatsapp/i.test(message)) {
    parts.push(
      'בנושא מכסת הודעות: המכסה החודשית והכמות שנוצלה מוצגות במסך המנוי. אפשר להרחיב את המכסה בחבילת SMS בעת חידוש המנוי. כשהמכסה נגמרת, תזכורות חדשות לא נשלחות עד הרחבה או עד חידוש החודש.'
    );
  }
  if (parts.length === 1) {
    parts.push(
      'כדי שנוכל לדייק, כתבו אם מדובר במנוי וחיוב, בתוסף מסך המתנה או עמדת הכניסה, או במכסת SMS. השרשור נשאר פתוח למענה של מנהל המערכת.'
    );
  } else {
    parts.push('השרשור נשאר פתוח, ומנהל המערכת יכול להמשיך מכאן.');
  }
  return parts.join('\n\n');
};

const supportAutoReplyInstruction = `
אתה עוזר התמיכה האוטומטי של SmartQueue (תור חכם), ופונה לבעל עסק בעברית.
כתוב מענה ראשוני קצר, ברור ומנומס, בלי כוכביות ובלי Markdown.
המענה הוא ראשוני בלבד: אל תטען שאתה אדם, ואל תסגור את הפנייה.
כסה רק את מה שרלוונטי לפנייה מתוך הנושאים: מנוי וחיוב, תוספי מסך המתנה ועמדת כניסה, מכסת SMS, וחיוב חודשי.
אל תמציא מחירים, תאריכים או סטטוס של העסק אם הם לא מופיעים בפנייה.
הזכר שהשרשור נשאר פתוח למנהל המערכת.
`.trim();

async function generateHebrewSupportText(systemInstruction: string, question: string): Promise<string> {
  const pending = AiService.generateAssistantAnswer({
    systemInstruction,
    contents: [],
    question,
  }).then((result) => result.answer);

  const timed = await Promise.race([
    pending.catch(() => ''),
    new Promise<string>((resolve) => {
      setTimeout(() => resolve(''), AUTO_REPLY_LIMIT_MS);
    }),
  ]);

  const text = String(timed || '').trim();
  if (!text || isAiFailure(text)) return '';
  return text.slice(0, 1000);
}

/** מענה ראשוני אוטומטי מיד אחרי פנייה של בעל עסק. כשל של הבינה לא מונע את שמירת הפנייה. */
export async function createOwnerSupportAutoReply(businessId: number, ownerMessage: string): Promise<void> {
  try {
    const admin = await prisma.user.findFirst({
      where: { role: 'SUPER_ADMIN' },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    const thread = await prisma.supportThread.findFirst({
      where: { businessId },
      orderBy: { updatedAt: 'desc' },
    });
    if (!admin || !thread) return;

    const generated = await generateHebrewSupportText(supportAutoReplyInstruction, ownerMessage);
    const body = generated || fallbackOwnerAutoReply(ownerMessage);

    await prisma.supportMessage.create({
      data: {
        threadId: thread.id,
        senderId: admin.id,
        body,
        readByAdmin: true,
        readByOwner: false,
        fromPlatform: true,
        isAutoReply: true,
      },
    });
  } catch (error) {
    console.error('support auto reply failed:', error);
  }
}

export async function appendAdminMessage(businessId: number, adminId: number, body: string, imageUrl?: string | null) {
  const latest = await prisma.supportThread.findFirst({
    where: { businessId },
    orderBy: { updatedAt: 'desc' },
    include: { business: { select: { ownerId: true, name: true } } },
  });
  if (!latest) return null;

  await prisma.supportMessage.create({
    data: {
      threadId: latest.id,
      senderId: adminId,
      body,
      imageUrl: imageUrl || null,
      readByAdmin: true,
      readByOwner: false,
      fromPlatform: true,
      isAutoReply: false,
    },
  });

  const nextStatus: SupportStatusValue =
    latest.status === 'RESOLVED' || latest.status === 'OPEN' || latest.status === 'ARCHIVED' ? 'IN_PROGRESS' : latest.status;
  await prisma.supportThread.update({
    where: { id: latest.id },
    data: { status: nextStatus, updatedAt: new Date() },
  });

  return {
    ownerId: latest.business.ownerId,
    businessName: latest.business.name,
    conversation: await loadAdminBusinessConversation(businessId),
  };
}

export async function updateBusinessSupportStatus(businessId: number, status: SupportStatusValue) {
  const latest = await prisma.supportThread.findFirst({
    where: { businessId },
    orderBy: { updatedAt: 'desc' },
  });
  if (!latest) return null;
  await prisma.supportThread.update({
    where: { id: latest.id },
    data: { status },
  });
  return loadAdminBusinessConversation(businessId);
}

const adminDraftInstruction = `
אתה מנסח טיוטת תשובה עבור מנהל המערכת של SmartQueue, בעברית מנומסת וקצרה.
הטיוטה מיועדת להישלח לבעל העסק אחרי עריכה. אל תכתוב שההודעה כבר נשלחה.
בלי כוכביות ובלי Markdown. אל תמציא מחירים, הבטחות או סטטוסים שלא מופיעים בשיחה.
אם חסר מידע, שאל שאלת הבהרה אחת.
`.trim();

export async function suggestAdminReply(businessId: number): Promise<string> {
  const conversation = await loadBusinessConversation(businessId);
  const recent = conversation.messages
    .slice(-8)
    .map((item) => {
      const who = item.isAutoReply ? 'עוזר אוטומטי' : item.fromAdmin ? 'מנהל המערכת' : 'בעל העסק';
      return `${who}: ${item.body}`;
    })
    .join('\n');
  const lastOwner = [...conversation.messages].reverse().find((item) => !item.fromPlatform);
  const generated = await generateHebrewSupportText(
    adminDraftInstruction,
    recent || 'נסח תשובה ראשונית מנומסת לבעל העסק.'
  );
  if (generated) return generated;
  const name = 'שלום';
  const quote = String(lastOwner?.body || 'פנייתכם').replace(/\s+/g, ' ').slice(0, 180);
  return `${name},\nתודה שפניתם אלינו. קראתי את ההודעה: "${quote}".\nאני בודק את הנושא ואחזור עם תשובה מסודרת בהקדם. אם חסר פרט, אשמח שתכתבו אותו כאן.\nבברכה,\nמנהל המערכת`;
}

export async function listSupportConversations() {
  const [threads, unreadRows] = await Promise.all([
    prisma.supportThread.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            subscriptionStatus: true,
            owner: { select: { id: true, name: true, phone: true, email: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { body: true, imageUrl: true, createdAt: true },
        },
      },
    }),
    prisma.supportMessage.findMany({
      where: {
        readByAdmin: false,
        isAutoReply: false,
        fromPlatform: false,
        sender: { role: { not: 'SUPER_ADMIN' } },
      },
      select: { thread: { select: { businessId: true } } },
    }),
  ]);
  const unreadByBusiness = new Map<number, number>();
  for (const row of unreadRows) {
    const businessId = row.thread.businessId;
    unreadByBusiness.set(businessId, (unreadByBusiness.get(businessId) || 0) + 1);
  }

  const conversations = [];
  const seen = new Set<number>();
  for (const thread of threads) {
    if (seen.has(thread.businessId)) continue;
    seen.add(thread.businessId);
    const last = thread.messages[0];
    const lastMessageAt = last?.createdAt || thread.updatedAt;
    const lastText = String(last?.body || '').trim();
    conversations.push({
      businessId: thread.businessId,
      threadId: thread.id,
      status: thread.status,
      updatedAt: thread.updatedAt,
      lastMessageAt,
      lastMessage: (lastText || (last?.imageUrl ? 'תמונה' : '')).slice(0, 140),
      unreadCount: unreadByBusiness.get(thread.businessId) || 0,
      business: thread.business,
    });
  }

  conversations.sort((left, right) => new Date(right.lastMessageAt).getTime() - new Date(left.lastMessageAt).getTime());
  return conversations;
}

const isSmsTopUpAmount = (amount: number) => Number.isInteger(amount) && amount >= 1 && amount <= 10000;

export function pendingSmsQuotaRequest(
  messages: Array<{ body?: string; fromPlatform?: boolean; fromAdmin?: boolean; isAutoReply?: boolean }>
): number | null {
  let pending: number | null = null;
  for (const message of messages) {
    const body = String(message.body || '');
    const request = body.match(/בקשת תוספת מכסת SMS:\s*\+(\d+)/);
    if (request && !message.fromPlatform && !message.fromAdmin && !message.isAutoReply) {
      const amount = Number(request[1]);
      if (isSmsTopUpAmount(amount)) pending = amount;
    }
    const approved = body.match(/אושרה תוספת של\s+(\d+)\s+הודעות SMS/);
    if (approved && message.fromPlatform && !message.isAutoReply && pending === Number(approved[1])) {
      pending = null;
    }
  }
  return pending;
}

export async function deleteBusinessSupportThread(businessId: number) {
  const result = await prisma.supportThread.deleteMany({ where: { businessId } });
  return result.count;
}

export async function listSupportThreads() {
  const threads = await prisma.supportThread.findMany({
    orderBy: { updatedAt: 'desc' },
    include: {
      business: {
        select: {
          id: true,
          name: true,
          subscriptionStatus: true,
          owner: { select: { id: true, name: true, phone: true, email: true } },
        },
      },
      messages: {
        orderBy: { createdAt: 'asc' },
        include: { sender: { select: senderSelect } },
      },
    },
  });

  return threads.map((thread) => ({
    id: thread.id,
    status: thread.status,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    business: thread.business,
    unreadCount: thread.messages.filter(
      (item) => !item.readByAdmin && !item.isAutoReply && !item.fromPlatform && item.sender.role !== 'SUPER_ADMIN'
    ).length,
    messages: thread.messages.map(mapSupportMessage),
  }));
}
