import { test, expect } from '@playwright/test';
import { assertClean, call, loadState, loginUi, trackPage } from '../helpers';

test.describe('Interface 6 — business owner operations and tenant isolation', () => {
  test('creates and edits a service, blocks a date, opens revenue, and issues a receipt', async ({ page, request }) => {
    const state = loadState();
    const track = trackPage(page);
    await loginUi(page, state.ownerA.phone, state.ownerA.password);
    await page.goto('/dashboard');
    await page.getByRole('link', { name: 'שירותים ומחירון' }).click();
    await expect(page.getByText('ניהול שירותים ומחירון')).toBeVisible();

    const serviceName = `QA גוונים ${state.runId.slice(-4)}`;
    await page.getByPlaceholder('שם הטיפול').fill(serviceName);
    await page.getByPlaceholder('מחיר').fill('120');
    await page.getByLabel('משך בדקות').fill('45');
    await page.getByRole('button', { name: 'הוסף שירות למחירון' }).click();
    await expect(page.getByText(`${serviceName} (45`)).toBeVisible();

    const card = page.locator('div.rounded-xl.border.bg-gray-50').filter({ has: page.getByText(`${serviceName} (45`, { exact: false }) });
    await card.getByRole('button', { name: 'ערוך' }).click();
    await page.getByPlaceholder('מחיר').fill('140');
    await page.getByRole('button', { name: 'עדכן ושמור שינויים' }).click();
    await expect(page.getByText('₪140').first()).toBeVisible();

    const blockDay = new Date();
    blockDay.setDate(blockDay.getDate() + 8);
    if (blockDay.getDay() === 6) blockDay.setDate(blockDay.getDate() + 1);
    const iso = `${blockDay.getFullYear()}-${String(blockDay.getMonth() + 1).padStart(2, '0')}-${String(blockDay.getDate()).padStart(2, '0')}`;
    await page.getByRole('link', { name: 'ניהול יומן' }).click();
    await page.getByRole('button', { name: 'חופשות וסגירת עסק' }).click();
    const modal = page.locator('form', { has: page.getByRole('button', { name: 'שמור סגירה ביומן' }) });
    await modal.getByRole('button', { name: 'לוח לועזי' }).click();
    await modal.locator('label', { hasText: 'מתאריך' }).locator('xpath=following::input[@type="date"][1]').fill(iso);
    await modal.locator('label', { hasText: 'עד תאריך' }).locator('xpath=following::input[@type="date"][1]').fill(iso);
    await modal.getByPlaceholder(/חג, חופשה/).fill('QA סגירה');
    await modal.getByRole('button', { name: 'שמור סגירה ביומן' }).click();
    await expect(page.getByText(/ימי הסגירה נשמרו|QA סגירה|סגירות וחופשות פעילות \([1-9]/).first()).toBeVisible();

    await page.goto('/financial-analytics');
    await expect(page.getByText('הכנסה בפועל')).toBeVisible();
    await expect(page.getByText(/פוטנציאל מכלל היומן/)).toBeVisible();

    await page.goto('/business-invoices');
    await page.getByPlaceholder('ישראל ישראלי').fill('QA לקוח קבלה');
    await page.getByPlaceholder('לדוגמה: תספורת ועיצוב שיער').fill(serviceName);
    await page.getByPlaceholder('120').fill('140');
    const issued = page.waitForResponse((response) => response.url().includes('/invoices/create') && response.request().method() === 'POST');
    await page.getByRole('button', { name: /הפק חשבונית/ }).click();
    const issuedResponse = await issued;
    expect(issuedResponse.status()).toBe(201);
    await expect(page.getByText('QA לקוח קבלה').first()).toBeVisible();

    const mine = await call(request, '/invoices/my', { token: state.ownerA.token });
    expect(mine.status).toBe(200);
    expect(JSON.stringify(mine.body)).toContain('QA לקוח קבלה');
    assertClean(track);
  });

  test('owner A cannot read business B appointments, client files, or invoices', async ({ request }) => {
    const state = loadState();
    const visitor = await register(request, state.password);
    const slots = await call(
      request,
      `/appointments/available?businessId=${state.businessB.id}&serviceId=${state.businessB.serviceId}&date=${plusDays(3)}`,
    );
    const startTime = (slots.body.slots || [])[0];
    expect(startTime, JSON.stringify(slots.body)).toBeTruthy();
    const booked = await call(request, '/appointments/book', {
      method: 'POST',
      token: visitor.token,
      data: {
        businessId: state.businessB.id,
        serviceId: state.businessB.serviceId,
        date: plusDays(3),
        startTime,
      },
    });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    const invoice = await call(request, '/invoices/create', {
      method: 'POST',
      token: state.ownerB.token,
      data: {
        clientName: 'QA לקוח עסק ב',
        serviceName: state.businessB.serviceName,
        amount: 90,
        appointmentId: booked.body.appointment.id,
      },
    });
    expect(invoice.status, JSON.stringify(invoice.body)).toBe(201);

    const appointments = await call(request, `/appointments/business/${state.businessB.id}`, {
      token: state.ownerA.token,
    });
    expect([401, 403]).toContain(appointments.status);
    const schedule = await call(
      request,
      `/appointments/business-schedule?businessId=${state.businessB.id}&date=${plusDays(3)}`,
      { token: state.ownerA.token },
    );
    expect([401, 403]).toContain(schedule.status);

    const clientFile = await call(
      request,
      `/crm/business/${state.businessB.id}/client/${visitor.id}`,
      { token: state.ownerA.token },
    );
    expect([401, 403]).toContain(clientFile.status);

    const stolenInvoice = await call(request, `/invoices/${invoice.body.invoice.id}/payment-link`, {
      method: 'POST',
      token: state.ownerA.token,
    });
    expect([401, 403]).toContain(stolenInvoice.status);

    const ownList = await call(request, '/invoices/my', { token: state.ownerA.token });
    expect(JSON.stringify(ownList.body)).not.toContain('QA לקוח עסק ב');
  });

  test('owner privacy shows only the business-owner policy', async ({ page }) => {
    const state = loadState();
    const track = trackPage(page);
    await loginUi(page, state.ownerA.phone, state.ownerA.password);
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /לבעלי עסקים/ })).toBeVisible();
    await expect(page.getByText('מסמך זה מותאם עבור: בעלי עסקים')).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    assertClean(track);
  });
});

function plusDays(days: number): string {
  const day = new Date();
  day.setDate(day.getDate() + days);
  if (day.getDay() === 6) day.setDate(day.getDate() + 1);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}

async function register(request: Parameters<typeof call>[0], password: string) {
  const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const phone = `059${String(1000000 + (Date.now() % 8999999)).slice(-7)}`;
  const person = {
    name: `QA-MASTER Tenant ${stamp}`,
    email: `qa.tenant.${stamp}@qa.smartqueue.test`,
    phone,
    password,
    role: 'CLIENT',
  };
  const registered = await call(request, '/auth/register', { method: 'POST', data: person });
  expect(registered.status).toBe(201);
  const logged = await call(request, '/auth/login', {
    method: 'POST',
    data: { phone, password },
  });
  expect(logged.status).toBe(200);
  return { token: logged.body.token as string, id: Number(logged.body.user.id) };
}
