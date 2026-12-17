import { test, expect } from '@playwright/test';
import { assertNoHorizontalOverflow, loadState, loginUi } from '../helpers';

test.describe('Mobile 390x844 across all seven interfaces', () => {
  test('public home, privacy, kiosk, and waiting room fit the phone', async ({ page }) => {
    const state = loadState();
    expect(page.viewportSize()).toEqual({ width: 390, height: 844 });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /קביעת תור חכמה/ })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto('/privacy');
    await expect(page.getByRole('tablist')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto(`/kiosk/${state.businessA.id}`);
    await expect(page.getByText(/קוד הגישה|עמדת כניסה/).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto(`/waiting-room/${state.businessA.id}`);
    await expect(page.getByRole('heading', { name: 'הזינו קוד גישה' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });

  test('client, staff, owner, and admin shells fit the phone', async ({ page }) => {
    const state = loadState();
    const password = readAdminPassword();

    await loginUi(page, state.client.phone, state.client.password);
    await page.goto('/my-appointments');
    await expect(page.getByRole('heading', { name: 'התורים שלי' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await loginUi(page, state.staffA.phone, state.staffA.password);
    await page.goto('/staff-dashboard');
    await expect(page.getByRole('heading', { name: 'היומן שלי' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await loginUi(page, state.ownerA.phone, state.ownerA.password);
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'לוח בקרה וניהול יומן' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'פתח תפריט' }).click();
    await page.getByRole('button', { name: 'שירותים ומחירון' }).click();
    await expect(page.getByText('ניהול שירותים ומחירון')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'פתח תפריט' }).click();
    await page.getByRole('button', { name: 'הגדרות', exact: true }).click();
    await page.getByRole('button', { name: /מדיניות תורים וביטולים/ }).click();
    await expect(page.getByText('מדיניות ביטול תור עצמי על ידי לקוח:')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.goto('/financial-analytics');
    await expect(page.getByText('הכנסה בפועל')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await loginUi(page, state.admin.email, password);
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: /מצב תחזוקה/ })).toBeVisible();
    await assertNoHorizontalOverflow(page);
  });
});

function readAdminPassword(): string {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const file = fs.readFileSync(path.resolve(__dirname, '../../server/.env'), 'utf8');
  const match = file.match(/^ADMIN_PASSWORD=(.*)$/m);
  return (match?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
}
