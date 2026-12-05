import { test, expect } from '@playwright/test';
import { ADMIN, DOCTOR, PATIENT, auth, apiLogin, registerPatient, signIn, signOut, uniqueEmail } from './helpers.js';

test.describe('authentication', () => {
  test('a visitor can register, lands in the patient area and can sign out', async ({ page }) => {
    const email = uniqueEmail('register');
    await page.goto('/register');
    await page.locator('input[autocomplete="given-name"]').fill('Meera');
    await page.locator('input[autocomplete="family-name"]').fill('Kulkarni');
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="tel"]').fill('+91 98200 11223');
    const passwords = page.locator('input[type="password"]');
    await passwords.nth(0).fill('Sunshine42');
    await passwords.nth(1).fill('Sunshine42');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/my\/appointments/);
    await expect(page.getByRole('heading', { name: 'My appointments' })).toBeVisible();
    await signOut(page);
  });

  test('registration validates input and rejects a duplicate e-mail', async ({ page }) => {
    await page.goto('/register');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('First name is required')).toBeVisible();
    await expect(page.getByText('Password must be at least 8 characters')).toBeVisible();

    await page.locator('input[autocomplete="given-name"]').fill('Priya');
    await page.locator('input[autocomplete="family-name"]').fill('Copy');
    await page.locator('input[type="email"]').fill(PATIENT.email);
    await page.locator('input[type="tel"]').fill('+91 98200 11223');
    await page.locator('input[type="password"]').nth(0).fill('Sunshine42');
    await page.locator('input[type="password"]').nth(1).fill('Sunshine42');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText(/already exists/i)).toBeVisible();
    await expect(page).toHaveURL(/\/register/);
  });

  test('wrong password is rejected', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[type="email"]').fill(PATIENT.email);
    await page.locator('input[type="password"]').fill('not-the-password1');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert').first()).toContainText(/incorrect|invalid/i);
    await expect(page).toHaveURL(/\/login/);
  });

  test('each role lands on its own home and the session survives a reload', async ({ page }) => {
    await signIn(page, ADMIN);
    await expect(page).toHaveURL(/\/admin$/);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await signOut(page);

    await signIn(page, DOCTOR);
    await expect(page).toHaveURL(/\/doctor$/);
    await signOut(page);

    await signIn(page, PATIENT);
    await expect(page).toHaveURL(/\/my\/appointments/);
  });

  test('forgot password and reset password work end to end', async ({ page, request }) => {
    const account = await registerPatient(request);
    await page.goto('/forgot-password');
    await page.locator('input[type="email"]').fill(account.email);
    await page.getByRole('button', { name: 'Send reset link' }).click();
    // No SMTP in the test environment: the app must say so instead of pretending.
    await expect(page.getByRole('heading', { name: 'Reset e-mail could not be sent' })).toBeVisible();
    const link = await page.getByTestId('dev-reset-link').getAttribute('href');
    await page.goto(new URL(link).pathname + new URL(link).search);
    await page.locator('input[type="password"]').nth(0).fill('Brandnew77');
    await page.locator('input[type="password"]').nth(1).fill('Brandnew77');
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible();

    await signIn(page, { email: account.email, password: 'Brandnew77' });
    await expect(page).toHaveURL(/\/my\/appointments/);
    // the old password no longer works
    const old = await request.post('/api/auth/login', { data: { email: account.email, password: account.password } });
    expect(old.status()).toBe(401);
  });
});

test.describe('role permissions', () => {
  test('private pages redirect signed-out visitors to sign-in', async ({ page }) => {
    for (const path of ['/admin', '/doctor', '/my/appointments', '/account']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('a patient cannot open admin or doctor pages', async ({ page }) => {
    await signIn(page, PATIENT);
    await page.goto('/admin/patients');
    await expect(page).toHaveURL(/\/my\/appointments/);
    await page.goto('/doctor');
    await expect(page).toHaveURL(/\/my\/appointments/);
  });

  test('a doctor cannot open admin pages', async ({ page }) => {
    await signIn(page, DOCTOR);
    await page.goto('/admin/settings');
    await expect(page).toHaveURL(/\/doctor$/);
  });

  test('the API enforces roles and ownership, not just the UI', async ({ request }) => {
    expect((await request.get('/api/appointments')).status()).toBe(401);
    expect((await request.get('/api/customers')).status()).toBe(401);

    const patient = await apiLogin(request, PATIENT);
    const doctor = await apiLogin(request, DOCTOR);
    const admin = await apiLogin(request, ADMIN);
    for (const url of ['/api/customers', '/api/payments', '/api/reports/revenue', '/api/dashboard/admin']) {
      expect((await request.get(url, auth(patient))).status(), url).toBe(403);
    }
    for (const url of ['/api/payments', '/api/reports/revenue', '/api/dashboard/admin']) {
      expect((await request.get(url, auth(doctor))).status(), url).toBe(403);
    }
    expect((await request.put('/api/settings', { ...auth(doctor), data: {} })).status()).toBe(403);

    // a patient cannot read someone else's appointment
    const all = await (await request.get('/api/appointments?pageSize=50', auth(admin))).json();
    const mine = await (await request.get('/api/appointments?pageSize=100', auth(patient))).json();
    const mineIds = new Set(mine.data.map((a) => a.id));
    const foreign = all.data.find((a) => !mineIds.has(a.id));
    expect(foreign).toBeTruthy();
    expect((await request.get(`/api/appointments/${foreign.id}`, auth(patient))).status()).toBe(404);
    expect((await request.patch(`/api/appointments/${foreign.id}/status`, { ...auth(patient), data: { status: 'CANCELLED' } })).status()).toBe(404);
  });

  test('invalid API input is rejected with field errors', async ({ request }) => {
    const res = await request.post('/api/auth/register', { data: { email: 'nope', password: 'x' } });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details.map((d) => d.field)).toEqual(expect.arrayContaining(['email', 'password', 'firstName']));
  });
});
