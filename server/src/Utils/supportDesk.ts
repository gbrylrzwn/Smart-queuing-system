import prisma from '../Config/db';

export type SupportStatusValue = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

export function toInternationalPhone(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `972${digits.slice(1)}`;
  return digits;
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
      select: { id: true, name: true, email: true, phone: true, secondaryPhone: true },
    }),
    prisma.systemSettings.findUnique({ where: { id: 1 } }),
  ]);

  const phone =
    toInternationalPhone(admin?.secondaryPhone) ||
    toInternationalPhone(admin?.phone) ||
    toInternationalPhone(settings?.supportPhone) ||
    '972500000000';

  return {
    adminId: admin?.id ?? null,
    name: admin?.name || 'מנהל המערכת',
    email: admin?.email || '',
    phone,
  };
}

const senderSelect = { id: true, name: true, role: true } as const;

export function mapSupportMessage(message: {
  id: number;
  body: string;
  createdAt: Date;
  readByAdmin: boolean;
  readByOwner: boolean;
  senderId: number;
  sender: { id: number; name: string; role: string };
}) {
  return {
    id: message.id,
    body: message.body,
    createdAt: message.createdAt,
    readByAdmin: message.readByAdmin,
    readByOwner: message.readByOwner,
    senderId: message.senderId,
    senderName: message.sender?.name || '',
    senderRole: message.sender?.role || '',
    fromAdmin: message.sender?.role === 'SUPER_ADMIN',
  };
}

export async function countAdminUnread(): Promise<number> {
  return prisma.supportMessage.count({
    where: {
      readByAdmin: false,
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

export async function markOwnerSupportRead(businessId: number): Promise<void> {
  await prisma.supportMessage.updateMany({
    where: {
      readByOwner: false,
      sender: { role: 'SUPER_ADMIN' },
      thread: { businessId },
    },
    data: { readByOwner: true },
  });
}

export async function appendOwnerMessage(businessId: number, ownerId: number, body: string) {
  const latest = await prisma.supportThread.findFirst({
    where: { businessId },
    orderBy: { updatedAt: 'desc' },
  });

  const thread =
    !latest || latest.status === 'RESOLVED'
      ? await prisma.supportThread.create({ data: { businessId, status: 'OPEN' } })
      : latest;

  await prisma.supportMessage.create({
    data: {
      threadId: thread.id,
      senderId: ownerId,
      body,
      readByOwner: true,
      readByAdmin: false,
    },
  });

  await prisma.supportThread.update({
    where: { id: thread.id },
    data: { updatedAt: new Date() },
  });

  return loadBusinessConversation(businessId);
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
    unreadCount: thread.messages.filter((item) => !item.readByAdmin && item.sender.role !== 'SUPER_ADMIN').length,
    messages: thread.messages.map(mapSupportMessage),
  }));
}
