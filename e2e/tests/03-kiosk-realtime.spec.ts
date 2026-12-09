import { test, expect } from '@playwright/test';
import {
  assertClean,
  call,
  loadState,
  nextIdentity,
  pressDigits,
  seedLiveAppointment,
  trackPage,
} from '../helpers';

async function todaySlot(request: Parameters<typeof call>[0], state: ReturnType<typeof loadState>) {
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const staffIds = [state.businessA.staffAId, state.businessA.staffBId];
  for (const staffId of staffIds) {
    const result = await call(
      request,
      `/appointments/available?businessId=${state.businessA.id}&serviceId=${state.businessA.serviceId}&date=${date}&staffId=${staffId}&fresh=1`,
    );
    const slots: string[] = result.body?.slots || [];
    if (result.status === 200 && slots.length > 0) {
      return { date, startTime: slots[0], staffId };
    }
  }
  throw new Error(`No remaining slot today for live queue checks on ${date}`);
}

test.describe('Interfaces 3 and 4 — kiosk check-in and live waiting room', () => {
  test('walk-in and existing-appointment check-in update the waiting room without refresh', async ({ browser, request }) => {
    const state = loadState();
    const slot = await todaySlot(request, state);
    const visitor = nextIdentity('Arriving');
    const registered = await call(request, '/auth/register', {
      method: 'POST',
      data: { ...visitor, password: state.password, role: 'CLIENT' },
    });
    expect(registered.status).toBe(201);
    const logged = await call(request, '/auth/login', {
      method: 'POST',
      data: { phone: visitor.phone, password: state.password },
    });
    const booked = await call(request, '/appointments/book', {
      method: 'POST',
      token: logged.body.token,
      data: {
        businessId: state.businessA.id,
        serviceId: state.businessA.serviceId,
        staffId: slot.staffId,
        date: slot.date,
        startTime: slot.startTime,
      },
    });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);

    const roomContext = await browser.newContext();
    const kioskContext = await browser.newContext();
    const room = await roomContext.newPage();
    const kiosk = await kioskContext.newPage();
    const roomTrack = trackPage(room);
    const kioskTrack = trackPage(kiosk);

    await room.goto(`/waiting-room/${state.businessA.id}`);
    await expect(room.getByRole('heading', { name: 'הזינו קוד גישה' })).toBeVisible();
    await pressDigits(room, state.pin);
    await expect(room.getByRole('heading', { name: state.businessA.name })).toBeVisible();
    await expect(room.getByText('ממתין לקריאה')).toBeVisible();

    await kiosk.goto(`/kiosk/${state.businessA.id}`);
    await pressDigits(kiosk, state.pin);
    await expect(kiosk.getByText('הזינו מספר נייד')).toBeVisible();
    const otpResponse = kiosk.waitForResponse((response) =>
      response.url().includes(`/queue/kiosk/${state.businessA.id}/otp`) && response.request().method() === 'POST',
    );
    await pressDigits(kiosk, visitor.phone);
    await kiosk.getByRole('button', { name: 'אישור' }).click();
    const otp = await otpResponse;
    const otpBody = await otp.json();
    expect(otp.status(), JSON.stringify(otpBody)).toBe(200);
    const code = String(otpBody.devCode || '');
    expect(code).toMatch(/^\d{4}$/);
    await pressDigits(kiosk, code);
    await expect(kiosk.getByText('מספר תור יומי')).toBeVisible();

    await expect(room.getByText('הגיע').first()).toBeVisible({ timeout: 12_000 });
    const ticket = await room.getByText('הגיע').first().locator('xpath=ancestor::div[contains(@class,"justify-between")]').innerText();
    expect(ticket.length).toBeGreaterThan(0);

    const walkIn = nextIdentity('WalkIn');
    await kiosk.getByRole('button', { name: 'הדפסה' }).click().catch(() => undefined);
    await kiosk.goto(`/kiosk/${state.businessA.id}`);
    if (await kiosk.getByRole('heading', { name: 'הזינו קוד גישה' }).isVisible().catch(() => false)) {
      await pressDigits(kiosk, state.pin);
    }
    const walkOtpResponse = kiosk.waitForResponse((response) =>
      response.url().includes(`/queue/kiosk/${state.businessA.id}/otp`) && response.request().method() === 'POST',
    );
    await pressDigits(kiosk, walkIn.phone);
    await kiosk.getByRole('button', { name: 'אישור' }).click();
    const walkOtp = await walkOtpResponse;
    const walkBody = await walkOtp.json();
    expect(walkOtp.status()).toBe(200);
    await pressDigits(kiosk, String(walkBody.devCode));
    await expect(kiosk.getByText('אין תור להיום')).toBeVisible();
    await kiosk.getByRole('button', { name: new RegExp(state.businessA.serviceName) }).click();
    await expect(kiosk.getByText('מספר תור יומי')).toBeVisible();
    await expect(room.getByText('הגיע').nth(1)).toBeVisible({ timeout: 12_000 });

    assertClean(roomTrack);
    assertClean(kioskTrack);
    await roomContext.close();
    await kioskContext.close();
  });

  test('staff call moves the waiting room from waiting to being served', async ({ browser, request }) => {
    const state = loadState();
    const person = nextIdentity('Called');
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

    let staffId = state.businessA.staffAId;
    let appointmentId = 0;
    try {
      const slot = await todaySlot(request, state);
      staffId = slot.staffId;
      const booked = await call(request, '/appointments/book', {
        method: 'POST',
        token: logged.body.token,
        data: {
          businessId: state.businessA.id,
          serviceId: state.businessA.serviceId,
          staffId: slot.staffId,
          date: slot.date,
          startTime: slot.startTime,
        },
      });
      expect(booked.status, JSON.stringify(booked.body)).toBe(201);
      appointmentId = booked.body.appointment.id;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('No remaining slot today')) throw error;
      const seeded = seedLiveAppointment({
        clientId: Number(logged.body.user.id),
        businessId: state.businessA.id,
        serviceId: state.businessA.serviceId,
        staffId: state.businessA.staffAId,
      });
      appointmentId = seeded.id;
      staffId = seeded.staffId;
    }

    const roomContext = await browser.newContext();
    const staffContext = await browser.newContext();
    const room = await roomContext.newPage();
    const staff = await staffContext.newPage();
    await room.goto(`/waiting-room/${state.businessA.id}`);
    const pinHeading = room.getByRole('heading', { name: 'הזינו קוד גישה' });
    const queueLabel = room.getByText('הבאים בתור');
    await expect(pinHeading.or(queueLabel)).toBeVisible();
    if (await pinHeading.isVisible()) {
      await pressDigits(room, state.pin);
    }
    await expect(queueLabel).toBeVisible();

    const staffToken = staffId === state.businessA.staffBId ? state.staffB.token : state.staffA.token;
    const called = await call(request, `/staff/appointments/${appointmentId}/status`, {
      method: 'PATCH',
      token: staffToken,
      data: { status: 'IN_PROGRESS' },
    });
    expect(called.status, JSON.stringify(called.body)).toBe(200);

    await staff.goto('/login');
    await expect(room.getByText('נקראים כעת לשירות')).toBeVisible();
    await expect.poll(async () => room.locator('section').first().innerText(), { timeout: 12_000 }).not.toContain('ממתין לקריאה');
    await roomContext.close();
    await staffContext.close();
  });
});
