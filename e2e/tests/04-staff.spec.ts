import { test, expect } from '@playwright/test';
import {
  assertClean,
  call,
  futureSlot,
  loadState,
  loginUi,
  nextIdentity,
  shiftAppointment,
  trackPage,
} from '../helpers';

test.describe('Interface 5 — staff calendar, isolation, and status transitions', () => {
  test('shows only this staff member appointments and toggles the Hebrew calendar', async ({ page, request }) => {
    const state = loadState();
    const track = trackPage(page);
    const mine = nextIdentity('Mine');
    const theirs = nextIdentity('Theirs');
    const mineUser = await register(request, mine, state.password);
    const theirUser = await register(request, theirs, state.password);
    const mySlot = await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffAId, 7);
    const theirSlot = await futureSlot(request, state.businessA.id, state.businessA.serviceId, state.businessA.staffBId, 7);
    const myBooking = await book(request, mineUser.token, state, state.businessA.staffAId, mySlot);
    const theirBooking = await book(request, theirUser.token, state, state.businessA.staffBId, theirSlot);
    expect(myBooking.status).toBe(201);
    expect(theirBooking.status).toBe(201);

    await loginUi(page, state.staffA.phone, state.staffA.password);
    await page.goto('/staff-dashboard');
    await expect(page.getByRole('heading', { name: 'היומן שלי' })).toBeVisible();
    if (!mySlot.date.startsWith(`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`)) {
      await page.getByRole('button', { name: 'הבא' }).click();
    }
    await page.locator(`[data-date="${mySlot.date}"]`).click();
    await page.getByRole('button', { name: 'לוח עברי' }).click();
    await expect(page.getByRole('button', { name: 'לוח עברי' })).toHaveClass(/bg-slate-900/);
    await page.getByRole('button', { name: 'לוח לועזי' }).click();
    await expect(page.getByText(mine.name).first()).toBeVisible();
    await expect(page.getByText(theirs.name)).toHaveCount(0);

    const dashboard = await call(request, '/staff/my-dashboard', { token: state.staffA.token });
    const ids = (dashboard.body.appointments || []).map((row: any) => row.id);
    expect(ids).toContain(myBooking.body.appointment.id);
    expect(ids).not.toContain(theirBooking.body.appointment.id);

    await page.getByText(mine.name).first().click();
    await page.getByRole('button', { name: 'בטיפול' }).click();
    await expect(page.getByText('בטיפול כעת').first()).toBeVisible();
    await page.getByRole('button', { name: 'סיום טיפול' }).click();
    await expect(page.getByText('הטיפול הושלם').first()).toBeVisible();

    shiftAppointment(theirBooking.body.appointment.id);
    const noShow = await call(request, `/staff/appointments/${theirBooking.body.appointment.id}/status`, {
      method: 'PATCH',
      token: state.staffB.token,
      data: { status: 'NO_SHOW' },
    });
    expect(noShow.status, JSON.stringify(noShow.body)).toBe(200);
    expect(noShow.body.appointment.status).toBe('NO_SHOW');
    const foreign = await call(request, `/staff/appointments/${myBooking.body.appointment.id}/status`, {
      method: 'PATCH',
      token: state.staffB.token,
      data: { status: 'NO_SHOW' },
    });
    expect(foreign.status).toBe(403);

    assertClean(track);
  });

  test('staff privacy shows only the staff policy', async ({ page }) => {
    const state = loadState();
    const track = trackPage(page);
    await loginUi(page, state.staffA.phone, state.staffA.password);
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /לאנשי צוות/ })).toBeVisible();
    await expect(page.getByText('מסמך זה מותאם עבור: אנשי צוות')).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    assertClean(track);
  });
});

async function register(request: Parameters<typeof call>[0], person: ReturnType<typeof nextIdentity>, password: string) {
  const registered = await call(request, '/auth/register', {
    method: 'POST',
    data: { ...person, password, role: 'CLIENT' },
  });
  expect(registered.status).toBe(201);
  const logged = await call(request, '/auth/login', {
    method: 'POST',
    data: { phone: person.phone, password },
  });
  expect(logged.status).toBe(200);
  return { token: logged.body.token as string };
}

function book(
  request: Parameters<typeof call>[0],
  token: string,
  state: ReturnType<typeof loadState>,
  staffId: number,
  slot: { date: string; startTime: string },
) {
  return call(request, '/appointments/book', {
    method: 'POST',
    token,
    data: {
      businessId: state.businessA.id,
      serviceId: state.businessA.serviceId,
      staffId,
      date: slot.date,
      startTime: slot.startTime,
    },
  });
}
