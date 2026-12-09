/**
 * Removes temporary Master QA records and can move a QA appointment into the past
 * so no-show rules can be exercised without booking a time that already passed.
 *
 * Usage:
 *   npx ts-node --transpile-only src/scripts/qaCleanup.ts purge
 *   npx ts-node --transpile-only src/scripts/qaCleanup.ts shift <appointmentId>
 *   npx ts-node --transpile-only src/scripts/qaCleanup.ts seed-live <clientId> <businessId> <serviceId> <staffId>
 */
import prisma from '../Config/db';

const QA_EMAIL_SUFFIX = '@qa.smartqueue.test';
const QA_NAME_PREFIX = 'QA-MASTER';

async function qaUserIds(): Promise<number[]> {
  const users = await prisma.user.findMany({
    where: {
      OR: [
        { email: { endsWith: QA_EMAIL_SUFFIX } },
        { name: { startsWith: QA_NAME_PREFIX } },
      ],
    },
    select: { id: true },
  });
  return users.map((user) => user.id);
}

async function purge(): Promise<void> {
  const ids = await qaUserIds();
  if (ids.length === 0) {
    console.log('[qa-cleanup] nothing to remove');
    return;
  }

  const businesses = await prisma.business.findMany({
    where: { ownerId: { in: ids } },
    select: { id: true },
  });
  const businessIds = businesses.map((business) => business.id);

  if (businessIds.length > 0) {
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
  }

  await prisma.appointment.deleteMany({ where: { clientId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  console.log(`[qa-cleanup] removed ${ids.length} QA users and ${businessIds.length} businesses`);
}

async function shift(appointmentId: number): Promise<void> {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    select: { id: true, client: { select: { email: true, name: true } } },
  });
  if (!appointment) {
    throw new Error(`Appointment ${appointmentId} was not found.`);
  }
  const email = appointment.client?.email || '';
  const name = appointment.client?.name || '';
  if (!email.endsWith(QA_EMAIL_SUFFIX) && !name.startsWith(QA_NAME_PREFIX)) {
    throw new Error('Refusing to shift an appointment that is not a QA record.');
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(0, 0, 0, 0);
  await prisma.appointment.update({
    where: { id: appointmentId },
    data: { date: yesterday, startTime: '10:00', endTime: '10:30' },
  });
  console.log(`[qa-cleanup] shifted appointment ${appointmentId} to yesterday 10:00`);
}

function jerusalemNow(date = new Date()): { key: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jerusalem',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date).map((part) => [part.type, part.value]),
  );
  return {
    key: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function clockLabel(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** A same-day appointment that is still on the waiting-room board after the public grid is full. */
async function seedLive(clientId: number, businessId: number, serviceId: number, staffId: number): Promise<void> {
  const client = await prisma.user.findUnique({
    where: { id: clientId },
    select: { id: true, email: true, name: true },
  });
  if (!client) throw new Error(`Client ${clientId} was not found.`);
  const email = client.email || '';
  const name = client.name || '';
  if (!email.endsWith(QA_EMAIL_SUFFIX) && !name.startsWith(QA_NAME_PREFIX)) {
    throw new Error('Refusing to seed an appointment for a non-QA client.');
  }

  const staff = await prisma.staff.findFirst({
    where: { id: staffId, businessId },
    select: { id: true, name: true },
  });
  if (!staff) throw new Error(`Staff ${staffId} does not belong to business ${businessId}.`);
  const service = await prisma.service.findFirst({
    where: { id: serviceId, businessId },
    select: { id: true },
  });
  if (!service) throw new Error(`Service ${serviceId} does not belong to business ${businessId}.`);

  const clock = jerusalemNow();
  const startMinutes = clock.minutes + 3;
  if (startMinutes >= 23 * 60 + 59) {
    throw new Error('Too late in the Jerusalem day to seed a visible waiting-room appointment.');
  }

  const [year, month, day] = clock.key.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  const lastTicket = await prisma.appointment.findFirst({
    where: { businessId, ticketDayKey: clock.key, queueTicketNumber: { not: null } },
    orderBy: { queueTicketNumber: 'desc' },
    select: { queueTicketNumber: true },
  });
  const created = await prisma.appointment.create({
    data: {
      clientId,
      businessId,
      serviceId,
      staffId,
      staffName: staff.name,
      date,
      startTime: clockLabel(startMinutes),
      endTime: '23:59',
      status: 'CONFIRMED',
      queueTicketNumber: (lastTicket?.queueTicketNumber || 0) + 1,
      ticketDayKey: clock.key,
    },
    select: { id: true, startTime: true },
  });
  console.log(`QA_SEEDED ${JSON.stringify({ id: created.id, startTime: created.startTime, staffId })}`);
}

async function main(): Promise<void> {
  const command = process.argv[2] || 'purge';
  if (command === 'purge') {
    await purge();
    return;
  }
  if (command === 'shift') {
    const appointmentId = Number(process.argv[3]);
    if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
      throw new Error('shift requires a positive appointment id.');
    }
    await shift(appointmentId);
    return;
  }
  if (command === 'seed-live') {
    const [clientId, businessId, serviceId, staffId] = process.argv.slice(3).map(Number);
    if ([clientId, businessId, serviceId, staffId].some((value) => !Number.isInteger(value) || value <= 0)) {
      throw new Error('seed-live requires clientId, businessId, serviceId, and staffId.');
    }
    await seedLive(clientId, businessId, serviceId, staffId);
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main()
  .catch((error) => {
    console.error('[qa-cleanup] failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
