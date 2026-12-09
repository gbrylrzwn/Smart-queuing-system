import { test, expect } from '@playwright/test';
import { assertClean, loadState, trackPage } from '../helpers';

test.describe('Interface 1 — public home and privacy', () => {
  test('home loads cleanly and search, category, GPS, and voice controls respond', async ({ page, context }) => {
    const state = loadState();
    const track = trackPage(page);
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 32.0853, longitude: 34.7818 });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /קביעת תור חכמה/ })).toBeVisible();
    await expect(page.getByPlaceholder(/חפש לפי שם עסק/)).toBeVisible();

    await page.getByPlaceholder(/חפש לפי שם עסק/).fill(state.businessA.name);
    await page.getByRole('button', { name: 'חיפוש', exact: true }).click();
    await expect(page.getByText(state.businessA.name).first()).toBeVisible();

    await page.locator('select').first().selectOption('HAIR_SALON');
    await expect(page.getByText(state.businessA.name).first()).toBeVisible();
    await expect(page.getByText(state.businessB.name)).toHaveCount(0);

    const gps = page.getByRole('button', { name: /סנן לפי קרובים אליי|מאתר מיקום|הצג עסקים מכל הארץ/ });
    await expect(gps).toBeVisible();
    if (await page.getByRole('button', { name: 'סנן לפי קרובים אליי' }).isVisible()) {
      await gps.click();
    }
    await expect(page.getByRole('button', { name: /הצג עסקים מכל הארץ|מאתר מיקום/ })).toBeVisible();

    await page.getByTitle('חיפוש קולי בעברית').click();
    const voiceFeedback = page.getByText(/אינו תומך בחיפוש קולי|הגישה למיקרופון|לא ניתן היה להפעיל את המיקרופון/).or(page.getByTitle('עצור הקלטה קולית'));
    await expect(voiceFeedback.first()).toBeVisible();

    assertClean(track);
  });

  test('guest privacy pages show three public tabs and hide the admin policy', async ({ page }) => {
    const track = trackPage(page);
    for (const route of ['/privacy', '/privacy-policy']) {
      await page.goto(route);
      await expect(page.getByRole('tablist', { name: 'בחירת מסמך מדיניות' })).toBeVisible();
      await expect(page.getByRole('tab')).toHaveCount(3);
      await expect(page.getByRole('tab', { name: 'מדיניות פרטיות ללקוחות קצה' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'מדיניות פרטיות ואבטחה לבעלי עסקים' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'מדיניות פרטיות לאנשי צוות' })).toBeVisible();
      await expect(page.getByRole('tab', { name: /מנהל/ })).toHaveCount(0);
      await expect(page.getByText(/OAuth2/)).toBeVisible();
      await page.getByRole('tab', { name: 'מדיניות פרטיות ואבטחה לבעלי עסקים' }).click();
      await expect(page.getByRole('heading', { name: /לבעלי עסקים/ })).toBeVisible();
      await expect(page.getByText('עקרון ההרשאה המינימלית')).toHaveCount(0);
    }
    assertClean(track);
  });
});
