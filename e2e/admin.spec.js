import { test, expect } from '@playwright/test';
import { ADMIN, DOCTOR, auth, apiLogin, signIn, toast } from './helpers.js';

test.describe('admin area', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, ADMIN);
  });

  test('dashboard shows live totals, charts and lists', async ({ page, request }) => {
    const token = await apiLogin(request, ADMIN);
    const { data } = await (await request.get('/api/dashboard/admin', auth(token))).json();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    for (const label of ['Total appointments', 'Upcoming', 'Completed', 'Cancelled', 'Total patients', 'Total revenue']) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    // the number on screen is the number the API computed from the database
    const card = page.locator('div').filter({ hasText: /^Total appointments/ }).first();
    await expect(card).toContainText(new Intl.NumberFormat('en-IN').format(data.totals.appointments));
    await expect(page.getByRole('img').first()).toBeVisible(); // charts
    await expect(page.getByText('Recent bookings')).toBeVisible();
    await expect(page.getByText('Upcoming schedule')).toBeVisible();
  });

  test('service CRUD: create, search, edit, deactivate, delete', async ({ page }) => {
    const name = `E2E Allergy Test ${Date.now()}`;
    await page.goto('/admin/services');
    await page.getByRole('button', { name: 'Add service' }).first().click();
    let dialog = page.getByRole('dialog');

    // validation first
    await dialog.getByRole('button', { name: 'Add service' }).click();
    await expect(dialog.getByRole('alert').or(dialog.locator('p.text-red-600')).first()).toBeVisible();

    await dialog.getByLabel('Service name').fill(name);
    await dialog.getByLabel('Department').selectOption({ index: 1 });
    await dialog.getByLabel('Duration (minutes)').fill('25');
    await dialog.getByLabel('Price').fill('750');
    await dialog.getByRole('checkbox').first().check();
    await dialog.getByRole('button', { name: 'Add service' }).click();
    await expect(toast(page, 'Service added.')).toBeVisible();

    await page.getByPlaceholder(/Search/).first().fill(name);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('750');
    await expect(row).toContainText('1 assigned');

    await page.getByRole('button', { name: `Edit ${name}` }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Price').fill('900');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(toast(page, 'Service updated.')).toBeVisible();
    await expect(row).toContainText('900');

    await page.getByRole('button', { name: `Deactivate ${name}` }).click();
    await expect(row).toContainText('Inactive');
    // inactive services are not bookable
    const pub = await page.request.get(`/api/services?search=${encodeURIComponent(name)}`);
    expect((await pub.json()).data).toHaveLength(0);

    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
    await expect(toast(page, 'Service deleted.')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
  });

  test('department CRUD', async ({ page }) => {
    const name = `E2E Dept ${Date.now()}`;
    await page.goto('/admin/services');
    await page.getByRole('tab', { name: /Departments/ }).click();
    await page.getByRole('button', { name: 'Add department' }).first().click();
    await page.getByRole('dialog').getByLabel('Department name').fill(name);
    await page.getByRole('dialog').getByRole('button', { name: 'Add department' }).click();
    await expect(toast(page, 'Department added.')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(1);
    await page.getByRole('button', { name: `Delete ${name}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Delete/ }).click();
    await expect(toast(page, 'Department deleted.')).toBeVisible();
  });

  test('doctor: create, sign in as the new doctor, edit the weekly schedule', async ({ page, browser }) => {
    const email = `dr.e2e.${Date.now()}@citycare.test`;
    await page.goto('/admin/doctors');
    await page.getByRole('button', { name: /Add doctor/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('First name').fill('Rohan');
    await dialog.getByLabel('Last name').fill('Etoe');
    await dialog.getByLabel('E-mail').fill(email);
    await dialog.getByLabel('Phone').fill('+91 98111 22334');
    await dialog.getByLabel(/^Title/).fill('Dermatologist');
    await dialog.getByLabel(/password/i).first().fill('Doctor@4567');
    await dialog.getByRole('checkbox').first().check();
    await dialog.getByRole('button', { name: /Add doctor/ }).click();
    await expect(toast(page, /added|created/i)).toBeVisible();

    await page.getByPlaceholder(/Search/).first().fill('Etoe');
    await page.getByRole('row').filter({ hasText: 'Rohan Etoe' }).click();
    await expect(page).toHaveURL(/\/admin\/doctors\/[0-9a-f-]{36}$/);
    await page.getByRole('tab', { name: 'Schedule' }).click();
    const saturday = page.getByRole('switch', { name: 'Working on Saturday' });
    const was = await saturday.getAttribute('aria-checked');
    await saturday.click();
    await page.getByRole('button', { name: 'Save schedule' }).click();
    await expect(toast(page, 'Schedule saved.')).toBeVisible();
    await page.reload();
    await page.getByRole('tab', { name: 'Schedule' }).click();
    await expect(page.getByRole('switch', { name: 'Working on Saturday' })).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true');

    // the new doctor can sign in and sees the doctor area
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    await signIn(p2, { email, password: 'Doctor@4567' });
    await expect(p2).toHaveURL(/\/doctor$/);
    await ctx.close();
  });

  test('patients: register a walk-in, open the profile, deactivate', async ({ page, request }) => {
    const email = `walkin.${Date.now()}@example.test`;
    await page.goto('/admin/patients');
    await page.getByRole('button', { name: 'Add patient' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('First name').fill('Walk');
    await dialog.getByLabel('Last name').fill('Inpatient');
    await dialog.getByLabel('E-mail').fill(email);
    await dialog.getByLabel('Phone').fill('+91 97000 11111');
    await dialog.getByLabel('Temporary password').fill('Welcome123');
    await dialog.getByRole('button', { name: 'Add patient' }).click();
    await expect(toast(page, /Patient registered/)).toBeVisible();

    expect((await request.post('/api/auth/login', { data: { email, password: 'Welcome123' } })).status()).toBe(200);

    // saving opens the new patient's profile
    await expect(page).toHaveURL(/\/admin\/patients\/[0-9a-f-]{36}$/);
    await expect(page.getByText(email).first()).toBeVisible();
    await page.getByRole('button', { name: /Deactivate/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /Deactivate/ }).click();
    await expect(page.getByText('Inactive').first()).toBeVisible();
    // a deactivated account cannot sign in
    expect((await request.post('/api/auth/login', { data: { email, password: 'Welcome123' } })).status()).not.toBe(200);
  });

  test('admin books on behalf of a patient and it is confirmed immediately', async ({ page }) => {
    await page.goto('/admin/appointments/new');
    await page.locator('button[aria-pressed]').first().click();
    await page.getByRole('button', { name: /Any available doctor/ }).click();
    await page.getByRole('button', { name: 'Next month' }).click();
    await page.locator('button[aria-label*="time slots available"]').nth(2).click();
    await page.locator('button[aria-pressed]').filter({ hasText: /^\d{1,2}:\d{2}\s?(am|pm)$/i }).nth(3).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByPlaceholder(/Search by name/).fill('Menon');
    await page.getByRole('button', { name: /Priya Menon/ }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Confirm appointment' }).click();
    await expect(page.getByRole('heading', { name: 'Appointment confirmed' })).toBeVisible();
    await expect(page.getByTestId('booking-reference')).toHaveText(/^APT-/);
  });

  test('appointments list filters by status and paginates', async ({ page }) => {
    await page.goto('/admin/appointments');
    await expect(page.getByRole('row').nth(1)).toBeVisible();
    await page.getByLabel('Status').selectOption('CANCELLED');
    await expect(page.getByRole('row').nth(1)).toContainText('Cancelled');
    const badges = await page.locator('tbody tr').allTextContents();
    expect(badges.length).toBeGreaterThan(0);
    expect(badges.every((t) => t.includes('Cancelled'))).toBeTruthy();
    await page.getByRole('button', { name: 'Clear filters' }).first().click();
    const first = await page.locator('tbody tr').first().textContent();
    await page.getByRole('navigation', { name: 'Pagination' }).getByRole('button').last().click();
    await expect(page.locator('tbody tr').first()).not.toHaveText(first);
  });

  test('calendar shows appointments in day, week and month views with a details popup', async ({ page }) => {
    await page.goto('/admin/calendar');
    await expect(page.locator('.fc')).toBeVisible();
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await expect(page.locator('.fc-dayGridMonth-view')).toBeVisible();
    await expect(page.locator('.fc-event').first()).toBeVisible();
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page.locator('.fc-timeGridWeek-view')).toBeVisible();
    await page.getByRole('button', { name: 'Day', exact: true }).click();
    await expect(page.locator('.fc-timeGridDay-view')).toBeVisible();
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await page.locator('.fc-event').first().click();
    await expect(page.getByRole('dialog').getByText('Status history')).toBeVisible();
  });

  test('reports: every tab loads, totals match the API, CSV and PDF export download', async ({ page, request }) => {
    await page.goto('/admin/reports');
    for (const tab of ['Doctors', 'Services', 'Revenue', 'Cancellations', 'Patients', 'Appointments']) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.locator('tbody tr').first()).toBeVisible();
      await expect(page.getByText(/could not|failed to load/i)).toHaveCount(0);
    }
    const from = await page.locator('input[type="date"]').first().inputValue();
    const to = await page.locator('input[type="date"]').nth(1).inputValue();
    const token = await apiLogin(request, ADMIN);
    const { data } = await (await request.get(`/api/reports/appointments?from=${from}&to=${to}`, auth(token))).json();
    expect(data.summary.total).toBeGreaterThan(0);
    const card = page.locator('div').filter({ hasText: /^Appointments\d/ }).first();
    await expect(card).toContainText(new Intl.NumberFormat('en-IN').format(data.summary.total));

    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV' }).click()]);
    expect(csv.suggestedFilename()).toMatch(/\.csv$/);
    const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDF' }).click()]);
    expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  });

  test('settings are saved and applied', async ({ page }) => {
    await page.goto('/admin/settings');
    const name = page.getByLabel(/Clinic name|Business name/);
    const original = await name.inputValue();
    await name.fill(`${original} E2E`);
    await page.getByRole('button', { name: 'Save settings' }).first().click();
    await expect(toast(page, 'Settings saved.')).toBeVisible();
    const pub = await (await page.request.get('/api/settings')).json();
    expect(pub.data.businessName).toBe(`${original} E2E`);
    await name.fill(original);
    await page.getByRole('button', { name: 'Save settings' }).first().click();
    await expect(toast(page, 'Settings saved.')).toBeVisible();
  });

  test('notification log states honestly that e-mails were not sent', async ({ page }) => {
    await page.goto('/admin/notifications');
    await expect(page.getByText('E-mail delivery is not configured')).toBeVisible();
    await page.getByRole('button', { name: 'Run reminders now' }).click();
    await expect(toast(page, /No reminders are due|no e-mail was sent/)).toBeVisible();
    await page.getByRole('tab', { name: 'Delivery log' }).click();
    await expect(page.locator('li span', { hasText: 'Not e-mailed' }).first()).toBeVisible();
    await expect(page.locator('li span', { hasText: 'E-mail sent' })).toHaveCount(0);
  });
});

test.describe('doctor area', () => {
  test('doctor sees only own appointments and can manage availability', async ({ page, request }) => {
    await signIn(page, DOCTOR);
    await expect(page.getByText("Today's schedule")).toBeVisible();
    await page.goto('/doctor/appointments');
    await expect(page.locator('tbody tr').filter({ hasText: 'APT-' }).first()).toBeVisible();

    const token = await apiLogin(request, DOCTOR);
    const me = await (await request.get('/api/auth/me', auth(token))).json();
    const list = await (await request.get('/api/appointments?pageSize=100', auth(token))).json();
    expect(list.data.length).toBeGreaterThan(0);
    expect(list.data.every((a) => a.employee.id === me.data.employeeId)).toBeTruthy();

    await page.goto('/doctor/availability');
    await expect(page.getByRole('button', { name: 'Save schedule' })).toBeVisible();
    await page.goto('/doctor/calendar');
    await expect(page.locator('.fc')).toBeVisible();
    await page.goto('/doctor/patients');
    await expect(page.locator('tbody tr').first()).toBeVisible();
  });
});
