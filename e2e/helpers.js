import { expect } from '@playwright/test';

export const ADMIN = { email: 'admin@citycare.test', password: 'Admin@123' };
export const DOCTOR = { email: 'anita.desai@citycare.test', password: 'Doctor@123' };
export const PATIENT = { email: 'priya.menon@example.test', password: 'Patient@123' };

let counter = 0;
export const uniqueEmail = (prefix = 'e2e') => `${prefix}.${Date.now()}.${counter++}@example.test`;

export async function signIn(page, { email, password }) {
  await page.goto('/login');
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function signOut(page) {
  await page.locator('button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Registers a patient through the API and returns credentials + token. */
export async function registerPatient(request, overrides = {}) {
  const account = { firstName: 'Test', lastName: 'Patient', email: uniqueEmail(), phone: '+91 90000 12345', password: 'Passw0rd!x', ...overrides };
  const res = await request.post('/api/auth/register', { data: account });
  expect(res.status()).toBe(201);
  const { data } = await res.json();
  return { ...account, token: data.accessToken, user: data.user };
}

export async function apiLogin(request, { email, password }) {
  const res = await request.post('/api/auth/login', { data: { email, password } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).data.accessToken;
}

export const auth = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

export const toast = (page, text) => page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first();

/** Fails the test on any horizontal page overflow (broken responsive layout). */
export async function expectNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page must not scroll horizontally').toBeLessThanOrEqual(1);
}
