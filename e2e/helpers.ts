import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { APIRequestContext, expect, Page } from '@playwright/test';

export const API = process.env.QA_API_URL || 'http://localhost:5000/api';
export const STATE_PATH = path.join(__dirname, '.qa-state.json');
export const SERVER_DIR = path.resolve(__dirname, '../server');

export type QaUser = {
  name: string;
  email: string;
  phone: string;
  password: string;
  token: string;
  id: number;
  role: string;
};

export type QaState = {
  password: string;
  runId: string;
  pin: string;
  ownerA: QaUser;
  ownerB: QaUser;
  client: QaUser;
  staffA: QaUser;
  staffB: QaUser;
  businessA: { id: number; name: string; serviceId: number; serviceName: string; staffAId: number; staffBId: number; staffAName: string; staffBName: string };
  businessB: { id: number; name: string; serviceId: number; serviceName: string };
  admin: { email: string; token: string; role: string; id: number; name: string };
  originalSettings: { maintenanceMode: boolean; launchFreezeMode: boolean };
  startedServer: boolean;
};

export function loadState(): QaState {
  return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')) as QaState;
}

let phoneSeq = 0;

export function nextIdentity(label: string): { name: string; email: string; phone: string } {
  phoneSeq += 1;
  const tail = String(1000000 + ((Date.now() + phoneSeq * 97) % 8999999)).slice(-7);
  const phone = `059${tail}`;
  const stamp = `${Date.now().toString(36)}${phoneSeq}`;
  return {
    name: `QA-MASTER ${label} ${stamp}`,
    email: `qa.${stamp}@qa.smartqueue.test`,
    phone,
  };
}

export async function call(
  request: APIRequestContext,
  apiPath: string,
  options: { method?: string; token?: string; data?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: any; ms: number }> {
  const started = Date.now();
  const response = await request.fetch(`${API}${apiPath}`, {
    method: options.method || 'GET',
    headers: {
      Accept: 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    data: options.data,
    timeout: 30_000,
  });
  const text = await response.text();
  let body: any = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  return { status: response.status(), body, ms: Date.now() - started };
}

export function trackPage(page: Page): { errors: string[]; serverErrors: string[] } {
  const errors: string[] = [];
  const serverErrors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/favicon|Download the React DevTools|ERR_BLOCKED_BY_CLIENT/i.test(text)) return;
    errors.push(text);
  });
  page.on('response', (response) => {
    if (response.status() >= 500) {
      serverErrors.push(`${response.status()} ${response.url()}`);
    }
  });
  return { errors, serverErrors };
}

export function assertClean(track: { errors: string[]; serverErrors: string[] }): void {
  expect(track.serverErrors, `server errors:\n${track.serverErrors.join('\n')}`).toEqual([]);
  expect(track.errors, `console errors:\n${track.errors.join('\n')}`).toEqual([]);
}

export async function dismissTour(page: Page): Promise<void> {
  const skip = page.getByRole('button', { name: 'דלג' });
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
  }
}

export async function loginUi(page: Page, phoneOrEmail: string, password: string): Promise<void> {
  await page.goto('/login');
  const passwordTab = page.getByRole('button', { name: /התחבר עם סיסמה/ });
  if (await passwordTab.isVisible().catch(() => false)) {
    await passwordTab.click();
  }
  await page.locator('input[name="phone"]').fill(phoneOrEmail);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: /התחברות מאובטחת/ }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 25_000 });
  await dismissTour(page);
}

export async function pressDigits(page: Page, value: string): Promise<void> {
  for (const digit of value) {
    await page.getByRole('button', { name: digit, exact: true }).click();
  }
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = Math.max(doc.scrollWidth, document.body?.scrollWidth || 0) - doc.clientWidth;
    const clipped: string[] = [];
    document.querySelectorAll('button, a, input, select').forEach((node) => {
      const el = node as HTMLElement;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 8 || rect.height < 8) return;
      if (rect.right > window.innerWidth + 1 || rect.left < -1) {
        const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.tagName).trim().slice(0, 48);
        clipped.push(label);
      }
    });
    return { overflow, clipped: clipped.slice(0, 12), width: doc.clientWidth };
  });
  expect(result.overflow, `horizontal overflow ${result.overflow}px`).toBeLessThanOrEqual(1);
  expect(result.clipped, `controls outside the ${result.width}px viewport`).toEqual([]);
}

export function seedLiveAppointment(input: {
  clientId: number;
  businessId: number;
  serviceId: number;
  staffId: number;
}): { id: number; startTime: string; staffId: number } {
  const output = execSync(
    `npx ts-node --transpile-only src/scripts/qaCleanup.ts seed-live ${input.clientId} ${input.businessId} ${input.serviceId} ${input.staffId}`,
    { cwd: SERVER_DIR, encoding: 'utf8' },
  );
  const line = output.split(/\r?\n/).find((row) => row.startsWith('QA_SEEDED '));
  if (!line) throw new Error(`seed-live did not return an appointment: ${output}`);
  return JSON.parse(line.slice('QA_SEEDED '.length)) as { id: number; startTime: string; staffId: number };
}

export function shiftAppointment(appointmentId: number): void {
  execSync(`npx ts-node --transpile-only src/scripts/qaCleanup.ts shift ${appointmentId}`, {
    cwd: SERVER_DIR,
    stdio: 'inherit',
  });
}

export async function futureSlot(
  request: APIRequestContext,
  businessId: number,
  serviceId: number,
  staffId?: number,
  pickFromEnd = 0,
  minOffset = 0,
): Promise<{ date: string; startTime: string }> {
  const today = new Date();
  for (let offset = minOffset; offset < minOffset + 14; offset += 1) {
    const day = new Date(today);
    day.setDate(today.getDate() + offset);
    if (day.getDay() === 6) continue;
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const staffQuery = staffId ? `&staffId=${staffId}` : '';
    const result = await call(
      request,
      `/appointments/available?businessId=${businessId}&serviceId=${serviceId}&date=${date}${staffQuery}`,
    );
    const slots: string[] = result.body?.slots || [];
    if (result.status === 200 && slots.length > pickFromEnd) {
      return { date, startTime: slots[slots.length - 1 - pickFromEnd] };
    }
  }
  throw new Error(`No open slot for business ${businessId}`);
}
