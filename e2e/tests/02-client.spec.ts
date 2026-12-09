import { test, expect } from '@playwright/test';
import {
  assertClean,
  call,
  futureSlot,
  loadState,
  loginUi,
  nextIdentity,
  trackPage,
} from '../helpers';

test.describe('Interface 2 — end client booking, privacy, and double-booking', () => {
  test('books a service with a staff member and rejects a blocked day', async ({ page, request }) => {
    const state = loadState();
    const track = trackPage(page);
    const slot = await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffAId, 0);
    const blockedDay = new Date();
    blockedDay.setDate(blockedDay.getDate() + 11);
    if (blockedDay.getDay() === 6) blockedDay.setDate(blockedDay.getDate() + 1);
    const blocked = `${blockedDay.getFullYear()}-${String(blockedDay.getMonth() + 1).padStart(2, '0')}-${String(blockedDay.getDate()).padStart(2, '0')}`;
    const block = await call(request, `/business/${state.businessA.id}/blocked-times`, {
      method: 'POST',
      token: state.ownerA.token,
      data: { startDate: blocked, endDate: blocked, isFullDay: true, reason: 'QA חופשה' },
    });
    expect(block.status).toBe(201);

    await loginUi(page, state.client.phone, state.client.password);
    await page.goto(`/business/${state.businessA.id}`);
    await page.getByText(state.businessA.staffAName).click();
    await page.getByRole('button', { name: 'המשך לבחירת שירות' }).click();
    await page.getByText(state.businessA.serviceName).click();
    await page.getByRole('button', { name: 'המשך לבחירת מועד' }).click();

    await page.locator('button.w-12.h-12').first().click();
    const blockedButton = page.locator(`[data-date="${blocked}"]`);
    await expect(blockedButton).toBeDisabled();

    const saturday = nextWeekday(6);
    const saturdayButton = page.locator(`[data-date="${saturday}"]`);
    if (await saturdayButton.count()) {
      await expect(saturdayButton).toBeDisabled();
    }
    await page.getByRole('button', { name: 'סגור יומן' }).click();

    const [year, month, day] = slot.date.split('-');
    if (slot.date !== todayKey()) {
      await page.locator('button.w-12.h-12').first().click();
      await page.locator(`[data-date="${slot.date}"]`).click();
    }
    await page.getByRole('button', { name: slot.startTime, exact: true }).click();
    await page.getByRole('button', { name: 'הבא' }).click();
    await page.getByRole('button', { name: 'לסיום וקביעת התור' }).click();
    await expect(page.getByText(/נקבע בהצלחה|ממתינה לאישור/)).toBeVisible();

    await page.goto('/my-appointments');
    await expect(page.getByText(state.businessA.name).first()).toBeVisible();
    await page.getByRole('button', { name: /ביטול תור/ }).first().click();
    await page.getByRole('button', { name: 'כן, בטל תור' }).click();
    await expect(page.getByText(state.businessA.name)).toHaveCount(0);

    const rebook = await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffAId, 1);
    const booked = await call(request, '/appointments/book', {
      method: 'POST',
      token: state.client.token,
      data: {
        businessId: state.businessA.id,
        serviceId: state.businessA.serviceId,
        staffId: state.businessA.staffAId,
        date: rebook.date,
        startTime: rebook.startTime,
      },
    });
    expect(booked.status).toBe(201);
    await page.reload();
    await expect(page.getByText(rebook.startTime).first()).toBeVisible();
    await call(request, `/appointments/${booked.body.appointment.id}/cancel`, {
      method: 'PUT',
      token: state.client.token,
    });
    void year;
    void month;
    void day;
    assertClean(track);
  });

  test('only one of two concurrent bookings for the same slot succeeds', async ({ request }) => {
    const state = loadState();
    const slot = await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffAId, 3);
    const results = [];
    for (let round = 0; round < 3; round += 1) {
      const roundSlot = await futureSlot(
        request,
        state.businessA.id,
        state.businessA.serviceId,
        state.businessA.staffAId,
        3 + round,
      );
      const left = nextIdentity(`RaceL${round}`);
      const right = nextIdentity(`RaceR${round}`);
      const leftUser = await registerClient(request, left);
      const rightUser = await registerClient(request, right);
      const pair = await Promise.all([
        call(request, '/appointments/book', {
          method: 'POST',
          token: leftUser.token,
          data: bookingBody(state, roundSlot),
        }),
        call(request, '/appointments/book', {
          method: 'POST',
          token: rightUser.token,
          data: bookingBody(state, roundSlot),
        }),
      ]);
      results.push(pair);
    }

    for (const pair of results) {
      const statuses = pair.map((item) => item.status).sort();
      expect(statuses, JSON.stringify(pair)).toEqual([201, 409]);
      const rejected = pair.find((item) => item.status === 409);
      expect(String(rejected?.body?.error || '')).toMatch(/no longer available|Concurrency Conflict|תפוס|אינו זמין|אינה פנויה/i);
    }
    void slot;
  });

  test('client privacy shows only the client policy', async ({ page }) => {
    const state = loadState();
    const track = trackPage(page);
    await loginUi(page, state.client.phone, state.client.password);
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /ללקוחות קצה/ })).toBeVisible();
    await expect(page.getByText('מסמך זה מותאם עבור: לקוחות קצה')).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByText('עקרון ההרשאה המינימלית')).toHaveCount(0);
    assertClean(track);
  });
});

function todayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function nextWeekday(weekday: number): string {
  const day = new Date();
  const delta = (weekday - day.getDay() + 7) % 7 || 7;
  day.setDate(day.getDate() + delta);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

function bookingBody(state: ReturnType<typeof loadState>, slot: { date: string; startTime: string }) {
  return {
    businessId: state.businessA.id,
    serviceId: state.businessA.serviceId,
    staffId: state.businessA.staffAId,
    date: slot.date,
    startTime: slot.startTime,
  };
}

async function registerClient(request: Parameters<typeof call>[0], person: ReturnType<typeof nextIdentity>) {
  const registered = await call(request, '/auth/register', {
    method: 'POST',
    data: { ...person, password: loadState().password, role: 'CLIENT' },
  });
  expect(registered.status).toBe(201);
  const logged = await call(request, '/auth/login', {
    method: 'POST',
    data: { phone: person.phone, password: loadState().password },
  });
  expect(logged.status).toBe(200);
  return { token: logged.body.token as string };
}
