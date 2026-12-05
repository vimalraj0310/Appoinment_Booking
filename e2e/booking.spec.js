import { test, expect } from '@playwright/test';
import { ADMIN, auth, apiLogin, registerPatient, signIn, toast } from './helpers.js';

const dayButtons = (scope) => scope.locator('button[aria-label*="time slots available"]');
const slotButtons = (scope) => scope.locator('button[aria-pressed]').filter({ hasText: /^\d{1,2}:\d{2}\s?(am|pm)$/i });

test.describe.serial('booking, rescheduling, confirmation, payment and cancellation', () => {
  let patient;
  let reference;
  let appointmentUrl;

  test.beforeAll(async ({ request }) => {
    patient = await registerPatient(request, { firstName: 'Kavya', lastName: 'Booker' });
  });

  test('a visitor is asked to sign in at the details step and keeps the selection', async ({ page }) => {
    await page.goto('/book');
    await page.locator('button[aria-pressed]').first().click(); // first service
    await page.getByRole('button', { name: /Any available doctor/ }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await dayButtons(page).first().click();
    await slotButtons(page).first().click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to continue' })).toBeVisible();

    await page.getByRole('link', { name: 'Sign in' }).last().click();
    await page.locator('input[type="email"]').fill(patient.email);
    await page.locator('input[type="password"]').fill(patient.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    // back in the wizard on the details step, contact details prefilled
    await expect(page).toHaveURL(/\/book/);
    await expect(page.locator('input[autocomplete="name"]')).toHaveValue('Kavya Booker');
    await expect(page.locator('input[type="email"]')).toHaveValue(patient.email);
  });

  test('a patient books an appointment through all steps', async ({ page }) => {
    await signIn(page, patient);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/book');
    await page.locator('button[aria-pressed]').first().click();
    await page.getByRole('button', { name: /Any available doctor/ }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await dayButtons(page).first().click();
    await slotButtons(page).first().click();
    await page.getByRole('button', { name: 'Continue' }).click();

    // details: validation, then valid values
    await page.locator('input[type="tel"]').fill('12');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Enter a valid phone number')).toBeVisible();
    await page.locator('input[type="tel"]').fill('+91 99887 76655');
    await page.locator('textarea').fill('Persistent cough for a week');
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByRole('heading', { name: 'Review and confirm' })).toBeVisible();
    await expect(page.getByText('Persistent cough for a week')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm appointment' }).click();

    const ref = page.getByTestId('booking-reference');
    await expect(ref).toHaveText(/^APT-\d{6}-[A-Z0-9]{6}$/);
    reference = await ref.textContent();
    await expect(page.getByRole('heading', { name: 'Appointment request received' })).toBeVisible();
    // no e-mail provider configured: the app must not claim an e-mail was sent
    await expect(page.getByText(/no e-mail was sent/)).toBeVisible();

    await page.getByRole('link', { name: 'View appointment' }).click();
    await expect(page).toHaveURL(/\/my\/appointments\/[0-9a-f-]{36}$/);
    appointmentUrl = new URL(page.url()).pathname;
    await expect(page.getByText(reference)).toBeVisible();
    await expect(page.getByText('Pending').first()).toBeVisible();
  });

  test('the booked slot is no longer offered and a second booking of it is refused', async ({ request }) => {
    const id = appointmentUrl.split('/').pop();
    const { data: a } = await (await request.get(`/api/appointments/${id}`, auth(patient.token))).json();
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(a.startTime));
    const part = (t) => local.find((p) => p.type === t).value;
    const date = `${part('year')}-${part('month')}-${part('day')}`;
    const time = `${part('hour')}:${part('minute')}`;

    const slots = await (await request.get(`/api/availability?serviceId=${a.service.id}&employeeId=${a.employee.id}&date=${date}`)).json();
    expect(slots.data.slots.map((s) => s.time)).not.toContain(time);

    const other = await registerPatient(request);
    const res = await request.post('/api/appointments', {
      ...auth(other.token),
      data: { serviceId: a.service.id, employeeId: a.employee.id, date, time, contactName: 'Other Person', contactPhone: '+91 90000 00001', contactEmail: other.email, paymentMethod: 'CASH' },
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('SLOT_UNAVAILABLE');
  });

  test('the patient reschedules the appointment', async ({ page }) => {
    await signIn(page, patient);
    await page.goto(appointmentUrl);
    const before = await page.locator('p', { hasText: '·' }).first().textContent();
    await page.getByRole('button', { name: 'Reschedule' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Reschedule appointment' })).toBeVisible();
    await dayButtons(dialog).nth(1).click();
    await slotButtons(dialog).first().click();
    await dialog.getByRole('button', { name: /^Move to/ }).click();
    await expect(toast(page, 'Appointment moved')).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Rescheduled').first()).toBeVisible();
    await expect(page.locator('p', { hasText: '·' }).first()).not.toHaveText(before);
  });

  test('the admin finds, confirms and records payment for the booking', async ({ page }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/appointments');
    await page.getByRole('searchbox').or(page.getByPlaceholder(/Search reference/)).first().fill(reference);
    const row = page.getByRole('row').filter({ hasText: reference });
    await expect(row).toHaveCount(1);
    await row.click();
    const dialog = page.getByRole('dialog').first();
    await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(toast(page, 'Appointment confirmed.')).toBeVisible();
    await expect(dialog.getByText('Pending → Confirmed')).toBeVisible();

    await dialog.locator('textarea').first().fill('Called patient to confirm.');
    await dialog.getByRole('button', { name: 'Save notes' }).click();
    await expect(toast(page, 'Internal notes saved.')).toBeVisible();

    await dialog.getByRole('button', { name: 'Record cash payment' }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Record payment' }).click();
    await expect(toast(page, 'Payment recorded.')).toBeVisible();
    await expect(dialog.getByText('Paid', { exact: true }).first()).toBeVisible();
  });

  test('the patient sees the confirmation but never the internal notes, then cancels', async ({ page }) => {
    await signIn(page, patient);
    await page.goto(appointmentUrl);
    await expect(page.getByText('Confirmed').first()).toBeVisible();
    await expect(page.getByText('Called patient to confirm.')).toHaveCount(0);
    await expect(page.getByText('Internal notes')).toHaveCount(0);

    await page.getByRole('button', { name: 'Cancel appointment' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/refund will be requested/)).toBeVisible();
    await dialog.locator('textarea').fill('Feeling better');
    await dialog.getByRole('button', { name: 'Cancel appointment' }).click();
    await expect(toast(page, 'Appointment cancelled.')).toBeVisible();
    await expect(page.getByText('Reason: Feeling better')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reschedule' })).toHaveCount(0);

    await page.goto('/my/notifications');
    await expect(page.getByText(reference).first()).toBeVisible();
    await expect(page.locator('li span', { hasText: 'Not e-mailed' }).first()).toBeVisible();
  });

  test('the cancelled, paid booking shows up as a refund request that the admin processes', async ({ page, request }) => {
    await signIn(page, ADMIN);
    await page.goto('/admin/payments');
    await page.getByRole('searchbox').fill(reference);
    const row = page.getByRole('row').filter({ hasText: reference });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Refund due');
    await row.getByRole('button', { name: 'Refund' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Refund', exact: true }).click();
    await expect(toast(page, 'Payment refunded in full.')).toBeVisible();
    await expect(row).toContainText('Refunded');

    const token = await apiLogin(request, ADMIN);
    const { data } = await (await request.get(`/api/payments?search=${reference}`, auth(token))).json();
    expect(data[0].refundStatus).toBe('PROCESSED');
    expect(data[0].refundAmount).toBe(data[0].amount);
  });
});
