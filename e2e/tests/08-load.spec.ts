import { test, expect } from '@playwright/test';
import { call, futureSlot, loadState, nextIdentity } from '../helpers';

test.describe('Load and multi-tenant concurrency', () => {
  test('five owners and thirty clients stay isolated, fast, and free of 5xx', async ({ request }) => {
    const state = loadState();
    const owners = [state.ownerA, state.ownerB];
    while (owners.length < 5) {
      const person = nextIdentity(`LoadOwner${owners.length}`);
      const registered = await call(request, '/auth/register', {
        method: 'POST',
        data: { ...person, password: state.password, role: 'BUSINESS_OWNER' },
      });
      expect(registered.status).toBe(201);
      const logged = await call(request, '/auth/login', {
        method: 'POST',
        data: { phone: person.phone, password: state.password },
      });
      expect(logged.status).toBe(200);
      const business = await call(request, '/business/create', {
        method: 'POST',
        token: logged.body.token,
        data: {
          name: person.name,
          category: 'SPA',
          address: 'רוטשילד 1 תל אביב',
          workingHours: Array.from({ length: 7 }, (_, day) => ({
            day,
            isOpen: day !== 6,
            openTime: '08:00',
            closeTime: '23:59',
            breakStart: '12:00',
            breakEnd: '12:15',
          })),
        },
      });
      expect(business.status, JSON.stringify(business.body)).toBe(201);
      owners.push({
        ...person,
        password: state.password,
        token: logged.body.token,
        id: Number(logged.body.user.id),
        role: 'BUSINESS_OWNER',
      });
    }

    const bookingSlots = [];
    for (let index = 0; index < 10; index += 1) {
      bookingSlots.push(await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffBId, index, index + 1));
    }
    const clients = [];
    for (let index = 0; index < 10; index += 1) {
      const person = nextIdentity(`LoadClient${index}`);
      const registered = await call(request, '/auth/register', {
        method: 'POST',
        data: { ...person, password: state.password, role: 'CLIENT' },
      });
      expect(registered.status).toBe(201);
      const logged = await call(request, '/auth/login', {
        method: 'POST',
        data: { phone: person.phone, password: state.password },
      });
      expect(logged.status).toBe(200);
      clients.push(logged.body.token as string);
    }

    for (let index = 0; index < 5; index += 1) {
      await call(
        request,
        `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${plusDays(1 + index)}&staffId=${state.businessA.staffAId}`,
      );
    }
    for (const slot of bookingSlots) {
      await call(
        request,
        `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${slot.date}&staffId=${state.businessA.staffBId}`,
      );
    }

    const probe = await call(request, '/appointments/book', {
      method: 'POST',
      token: clients[0],
      data: {
        businessId: state.businessA.id,
        serviceId: state.businessA.serviceId,
        staffId: state.businessA.staffAId,
        date: plusDays(2),
        startTime: '08:00',
      },
    });
    if (probe.status === 201) {
      await call(request, `/appointments/${probe.body.appointment.id}/cancel`, { method: 'PUT', token: clients[0] });
    }
    for (let index = 0; index < 5; index += 1) {
      await call(
        request,
        `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${plusDays(1 + index)}&staffId=${state.businessA.staffAId}`,
      );
    }

    const ownerWork = owners.map((owner, index) => {
      if (index === 0) {
        return call(request, `/business/services/${state.businessA.serviceId}`, {
          method: 'PUT',
          token: owner.token,
          data: { name: state.businessA.serviceName, price: 80, durationMinutes: 30 },
        });
      }
      if (index === 1) {
        return call(request, '/appointments/financial-report', { token: owner.token });
      }
      return call(
        request,
        `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${plusDays(1 + (index % 5))}&staffId=${state.businessA.staffAId}`,
        { token: owner.token },
      );
    });
    const clientWork: Promise<{ status: number; body: any; ms: number; kind: string }>[] = [];
    for (let index = 0; index < 20; index += 1) {
      clientWork.push(
        call(
          request,
          `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${plusDays(1 + (index % 5))}&staffId=${state.businessA.staffAId}`,
        ).then((result) => ({ ...result, kind: 'availability' })),
      );
    }
    clients.forEach((token, index) => {
      const slot = bookingSlots[index];
      clientWork.push(
        call(request, '/appointments/book', {
          method: 'POST',
          token,
          data: {
            businessId: state.businessA.id,
            serviceId: state.businessA.serviceId,
            staffId: state.businessA.staffBId,
            date: slot.date,
            startTime: slot.startTime,
          },
        }).then((result) => ({ ...result, kind: 'booking' })),
      );
    });

    const [ownerResults, clientResults] = await Promise.all([
      Promise.all(ownerWork),
      Promise.all(clientWork),
    ]);
    const all = [...ownerResults.map((result) => ({ ...result, kind: 'owner' })), ...clientResults];
    const reads = all.filter((result) => result.kind !== 'booking').map((result) => result.ms);
    const writes = all.filter((result) => result.kind === 'booking').map((result) => result.ms);
    console.log(`[qa-load] reads max=${Math.max(...reads)}ms writes max=${Math.max(...writes)}ms writes=${[...writes].sort((a, b) => a - b).join(',')}`);
    const serverErrors = all.filter((result) => result.status >= 500);
    expect(serverErrors, JSON.stringify(serverErrors)).toEqual([]);
    const slowReads = all.filter((result) => result.kind !== 'booking' && result.ms >= 1000);
    const slowWrites = all.filter((result) => result.kind === 'booking' && result.ms >= 1600);
    const timing = JSON.stringify(all.map((item) => ({ kind: item.kind, status: item.status, ms: item.ms })));
    expect(slowReads, timing).toEqual([]);
    expect(slowWrites, timing).toEqual([]);

    const reportA = ownerResults[1];
    expect(reportA.status).toBe(200);
    expect(JSON.stringify(reportA.body)).not.toContain(state.businessA.name);

    const scheduleB = await call(request, '/appointments/business-orders', { token: state.ownerB.token });
    const leaked = JSON.stringify(scheduleB.body);
    expect(leaked).not.toContain('LoadClient');
    expect(leaked).not.toContain(state.businessA.serviceName);
  });
});

function plusDays(days: number): string {
  const day = new Date();
  day.setDate(day.getDate() + days);
  if (day.getDay() === 6) day.setDate(day.getDate() + 1);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}
