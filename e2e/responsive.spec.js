// Runs on desktop, tablet and phone viewports (see playwright.config.js).
import { test, expect } from '@playwright/test';
import { ADMIN, PATIENT, expectNoHorizontalScroll, signIn } from './helpers.js';

test.describe('responsive layout', () => {
  test('public pages fit the viewport', async ({ page }) => {
    for (const path of ['/', '/book', '/login', '/register']) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await expectNoHorizontalScroll(page);
    }
  });

  test('booking wizard is usable', async ({ page }) => {
    await page.goto('/book');
    await page.locator('button[aria-pressed]').first().click();
    await page.getByRole('button', { name: /Any available doctor/ }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.locator('button[aria-label*="time slots available"]').first().click();
    await expect(page.locator('button[aria-pressed]').filter({ hasText: /\d:\d{2}/ }).first()).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test('admin pages fit the viewport and navigation works', async ({ page, viewport }) => {
    await signIn(page, ADMIN);
    for (const path of ['/admin', '/admin/appointments', '/admin/calendar', '/admin/services', '/admin/doctors', '/admin/patients', '/admin/payments', '/admin/reports', '/admin/settings']) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
    }
    if (viewport.width < 1024) {
      // sidebar collapses into a drawer
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name: 'Appointments' }).last().click();
    } else {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Appointments' }).click();
    }
    await expect(page).toHaveURL(/\/admin\/appointments/);
  });

  test('patient pages fit the viewport', async ({ page }) => {
    await signIn(page, PATIENT);
    await page.waitForLoadState('networkidle');
    await expectNoHorizontalScroll(page);
    await page.locator('tbody tr').filter({ hasText: 'APT-' }).first().click();
    await expect(page.getByText('Status history')).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});
