import { test, expect } from '@playwright/test';
import { assertClean, call, loadState, loginUi, nextIdentity, trackPage } from '../helpers';

test.describe('Interface 7 — admin access and RBAC', () => {
  test('client and staff tokens are rejected from admin and owner APIs', async ({ page, request }) => {
    const state = loadState();
    const protectedPaths = [
      { method: 'GET', path: '/admin/overview' },
      { method: 'GET', path: '/admin/billing' },
      { method: 'PUT', path: '/admin/settings', data: { maintenanceMode: false } },
      { method: 'GET', path: '/appointments/business-orders' },
      { method: 'GET', path: '/appointments/financial-report' },
      { method: 'GET', path: '/business/my-business' },
      { method: 'POST', path: '/business/create', data: { name: 'x', category: 'SPA', address: 'x' } },
    ];

    for (const token of [state.client.token, state.staffA.token]) {
      for (const target of protectedPaths) {
        const result = await call(request, target.path, {
          method: target.method,
          token,
          data: target.data,
        });
        expect([401, 403], `${target.method} ${target.path} -> ${result.status} ${JSON.stringify(result.body)}`).toContain(result.status);
      }
    }

    const escalation = nextIdentity('Escalation');
    const registered = await call(request, '/auth/register', {
      method: 'POST',
      data: { ...escalation, password: state.password, role: 'SUPER_ADMIN' },
    });
    expect(registered.status, JSON.stringify(registered.body)).toBe(403);

    const staffEscalation = await call(request, '/auth/register', {
      method: 'POST',
      data: { ...nextIdentity('StaffEscalation'), password: state.password, role: 'STAFF' },
    });
    expect(staffEscalation.status).toBe(403);

    const track = trackPage(page);
    await loginUi(page, state.client.phone, state.client.password);
    await page.goto('/admin');
    await expect(page).not.toHaveURL(/\/admin/);
    await page.goto('/dashboard');
    await expect(page).not.toHaveURL(/\/dashboard/);
    await loginUi(page, state.staffA.phone, state.staffA.password);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/staff-dashboard/);
    await page.goto('/financial-analytics');
    await expect(page).toHaveURL(/\/staff-dashboard/);
    assertClean(track);
  });

  test('super admin sees the business directory, toggles maintenance, and the admin policy', async ({ page, request }) => {
    const state = loadState();
    const track = trackPage(page);
    expect(state.admin.role).toBe('SUPER_ADMIN');
    await loginUi(page, state.admin.email, process.env.QA_ADMIN_PASSWORD || readAdminPassword());
    await page.goto('/admin');
    await expect(page.getByRole('button', { name: 'הפעל מצב תחזוקה' })).toBeVisible();
    await expect(page.locator('p').filter({ hasText: state.businessA.name }).first()).toBeVisible();
    await expect(page.locator('p').filter({ hasText: state.businessB.name }).first()).toBeVisible();

    const overview = await call(request, '/admin/overview', { token: state.admin.token });
    expect(overview.status).toBe(200);
    expect(JSON.stringify(overview.body)).toContain(state.businessA.name);

    await page.getByRole('button', { name: 'הפעל מצב תחזוקה' }).click();
    await expect(page.getByRole('button', { name: 'החזר מערכת לפעילות' })).toBeVisible();
    const enabled = await call(request, '/admin/settings');
    expect(enabled.body.settings.maintenanceMode).toBe(true);
    await page.getByRole('button', { name: 'החזר מערכת לפעילות' }).click();
    await expect(page.getByRole('button', { name: 'הפעל מצב תחזוקה' })).toBeVisible();
    const restored = await call(request, '/admin/settings');
    expect(restored.body.settings.maintenanceMode).toBe(false);

    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: /למנהלי מערכת/ })).toBeVisible();
    await expect(page.getByText('מסמך זה מותאם עבור: מנהל מערכת')).toBeVisible();
    await expect(page.getByRole('tablist')).toHaveCount(0);
    await expect(page.getByText('עקרון ההרשאה המינימלית')).toBeVisible();
    assertClean(track);
  });
});

function readAdminPassword(): string {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const file = fs.readFileSync(path.resolve(__dirname, '../../server/.env'), 'utf8');
  const match = file.match(/^ADMIN_PASSWORD=(.*)$/m);
  return (match?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
}
