import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, makeAdmin, makeDoctor, makePatient, PASSWORD, prisma, resetDb } from './helpers.js';

const newUser = { firstName: 'Asha', lastName: 'Rao', email: 'Asha.Rao@Example.com', phone: '+91 98765 43210', password: 'Secret123' };
const refreshCookie = (res) => (res.headers['set-cookie'] ?? []).find((c) => c.startsWith('refresh_token='));

beforeEach(resetDb);

describe('registration', () => {
  it('creates a patient account, hashes the password and starts a session', async () => {
    const res = await api.post('/api/auth/register', null, newUser);
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: 'asha.rao@example.com', role: 'CUSTOMER' });
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.customerId).toBeTruthy();

    const cookie = refreshCookie(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const stored = await prisma.user.findUnique({ where: { email: 'asha.rao@example.com' } });
    expect(stored.passwordHash).not.toContain('Secret123');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/); // bcrypt
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
  });

  it('rejects a duplicate e-mail address (case-insensitive)', async () => {
    await api.post('/api/auth/register', null, newUser);
    const res = await api.post('/api/auth/register', null, { ...newUser, email: 'ASHA.RAO@example.com' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('validates input and reports each field', async () => {
    const res = await api.post('/api/auth/register', null, { firstName: '', lastName: 'X', email: 'nope', phone: '12', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['firstName', 'email', 'phone', 'password']));
  });

  it('cannot be used to create an admin', async () => {
    const res = await api.post('/api/auth/register', null, { ...newUser, role: 'ADMIN', roleId: 'x' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.role).toBe('CUSTOMER');
  });
});

describe('login and sessions', () => {
  it('logs in with correct credentials', async () => {
    const { user } = await makePatient();
    const res = await api.post('/api/auth/login', null, { email: user.email, password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect(refreshCookie(res)).toBeTruthy();
  });

  it('gives the same error for a wrong password and an unknown e-mail', async () => {
    const { user } = await makePatient();
    const wrong = await api.post('/api/auth/login', null, { email: user.email, password: 'Wrong12345' });
    const unknown = await api.post('/api/auth/login', null, { email: 'nobody@test.local', password: 'Wrong12345' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toEqual(unknown.body.error);
  });

  it('refuses a deactivated account, also with an existing access token', async () => {
    const { user, token } = await makePatient();
    await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
    const login = await api.post('/api/auth/login', null, { email: user.email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('ACCOUNT_DISABLED');
    const me = await api.get('/api/auth/me', token);
    expect(me.status).toBe(403);
  });

  it('returns the current user for a valid token and 401 otherwise', async () => {
    const { user, token } = await makePatient();
    expect((await api.get('/api/auth/me', token)).body.data.id).toBe(user.id);
    expect((await api.get('/api/auth/me')).status).toBe(401);
    expect((await api.get('/api/auth/me', 'not-a-token')).status).toBe(401);
  });

  it('rotates the refresh token and rejects the old one', async () => {
    const { user } = await makePatient();
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    const oldCookie = refreshCookie(login).split(';')[0];

    const refreshed = await agent.post('/api/auth/refresh');
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();

    // replaying the old refresh token must fail
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', oldCookie);
    expect(replay.status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const { user } = await makePatient();
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').send({ email: user.email, password: PASSWORD });
    const cookie = refreshCookie(login).split(';')[0];

    expect((await agent.post('/api/auth/logout')).status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', cookie)).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh')).status).toBe(401);
  });

  it('only stores a hash of the refresh token', async () => {
    const { user } = await makePatient();
    const login = await api.post('/api/auth/login', null, { email: user.email, password: PASSWORD });
    const raw = refreshCookie(login).split(';')[0].split('=')[1];
    const sessions = await prisma.session.findMany({ where: { userId: user.id } });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].tokenHash).not.toBe(raw);
  });
});

describe('password reset', () => {
  it('resets the password with a valid token, once', async () => {
    const { user } = await makePatient();
    const forgot = await api.post('/api/auth/forgot-password', null, { email: user.email });
    expect(forgot.status).toBe(200);
    // No e-mail provider in tests: the API says so instead of pretending.
    expect(forgot.body.data.emailConfigured).toBe(false);
    expect(forgot.body.data.message).toMatch(/not configured/i);
    const token = new URL(forgot.body.data.devResetUrl).searchParams.get('token');

    const notification = await prisma.notification.findFirst({ where: { userId: user.id, type: 'PASSWORD_RESET' } });
    expect(notification.status).toBe('SKIPPED');
    expect(notification.body).not.toContain(token); // the secret link is not stored

    const reset = await api.post('/api/auth/reset-password', null, { token, password: 'NewSecret123' });
    expect(reset.status).toBe(200);

    expect((await api.post('/api/auth/login', null, { email: user.email, password: PASSWORD })).status).toBe(401);
    expect((await api.post('/api/auth/login', null, { email: user.email, password: 'NewSecret123' })).status).toBe(200);

    const again = await api.post('/api/auth/reset-password', null, { token, password: 'Another123' });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('does not reveal whether an account exists', async () => {
    const { user } = await makePatient();
    const known = await api.post('/api/auth/forgot-password', null, { email: user.email });
    const unknown = await api.post('/api/auth/forgot-password', null, { email: 'ghost@test.local' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.data.message).toBe(known.body.data.message);
    expect(unknown.body.data.devResetUrl).toBeUndefined();
  });

  it('rejects expired and unknown tokens', async () => {
    const { user } = await makePatient();
    const forgot = await api.post('/api/auth/forgot-password', null, { email: user.email });
    const token = new URL(forgot.body.data.devResetUrl).searchParams.get('token');
    await prisma.passwordResetToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await api.post('/api/auth/reset-password', null, { token, password: 'NewSecret123' })).status).toBe(400);
    expect((await api.post('/api/auth/reset-password', null, { token: 'x'.repeat(40), password: 'NewSecret123' })).status).toBe(400);
  });

  it('change-password needs the current password', async () => {
    const { user, token } = await makePatient();
    const bad = await api.post('/api/auth/change-password', token, { currentPassword: 'Wrong12345', newPassword: 'NewSecret123' });
    expect(bad.status).toBe(400);
    const good = await api.post('/api/auth/change-password', token, { currentPassword: PASSWORD, newPassword: 'NewSecret123' });
    expect(good.status).toBe(200);
    expect((await api.post('/api/auth/login', null, { email: user.email, password: 'NewSecret123' })).status).toBe(200);
  });
});

describe('profile', () => {
  it('a patient can update their own profile', async () => {
    const { token } = await makePatient();
    const res = await api.put('/api/auth/profile', token, {
      firstName: 'Meera',
      lastName: 'Iyer',
      phone: '+919812345678',
      dateOfBirth: '1990-04-12',
      gender: 'Female',
      bloodGroup: 'O+',
      address: '12 MG Road, Bengaluru',
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ firstName: 'Meera', profile: { dateOfBirth: '1990-04-12', bloodGroup: 'O+' } });
  });

  it('rejects a date of birth in the future', async () => {
    const { token } = await makePatient();
    const res = await api.put('/api/auth/profile', token, { firstName: 'A', lastName: 'B', phone: '+919812345678', dateOfBirth: '2999-01-01' });
    expect(res.status).toBe(400);
  });
});

describe('role-based access control', () => {
  it('enforces roles on the backend for every protected area', async () => {
    const admin = await makeAdmin();
    const doctor = await makeDoctor();
    const patient = await makePatient();

    // [method, url, body, { ADMIN, EMPLOYEE, CUSTOMER, anonymous }]
    const matrix = [
      ['get', '/api/dashboard/admin', null, [200, 403, 403, 401]],
      ['get', '/api/dashboard/employee', null, [403, 200, 403, 401]],
      ['get', '/api/customers', null, [200, 200, 403, 401]],
      ['get', '/api/reports/appointments', null, [200, 403, 403, 401]],
      ['get', '/api/reports/revenue', null, [200, 403, 403, 401]],
      ['get', '/api/payments', null, [200, 403, 403, 401]],
      ['post', '/api/services', {}, [400, 403, 403, 401]],
      ['post', '/api/categories', {}, [400, 403, 403, 401]],
      ['post', '/api/employees', {}, [400, 403, 403, 401]],
      ['put', '/api/settings', {}, [400, 403, 403, 401]],
      ['post', '/api/notifications/reminders/run', {}, [200, 403, 403, 401]],
      ['get', '/api/appointments', null, [200, 200, 200, 401]],
      ['get', '/api/notifications', null, [200, 200, 200, 401]],
      // public endpoints
      ['get', '/api/services', null, [200, 200, 200, 200]],
      ['get', '/api/employees', null, [200, 200, 200, 200]],
      ['get', '/api/settings', null, [200, 200, 200, 200]],
    ];
    const tokens = [admin.token, doctor.token, patient.token, undefined];
    for (const [method, url, body, expected] of matrix) {
      for (let i = 0; i < tokens.length; i += 1) {
        const res = await api[method](url, tokens[i], body ?? undefined);
        expect(res.status, `${method.toUpperCase()} ${url} as ${['ADMIN', 'EMPLOYEE', 'CUSTOMER', 'anonymous'][i]}`).toBe(expected[i]);
      }
    }
  });

  it('protects the cron endpoint with its secret', async () => {
    expect((await api.get('/api/cron/reminders')).status).toBe(401);
    expect((await api.get('/api/cron/reminders', 'wrong')).status).toBe(401);
    expect((await api.get('/api/cron/reminders', 'test-cron-secret')).status).toBe(200);
  });

  it('never exposes password hashes in list responses', async () => {
    const admin = await makeAdmin();
    await makeDoctor();
    await makePatient();
    for (const url of ['/api/employees', '/api/customers']) {
      const res = await api.get(url, admin.token);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|\$2[aby]\$/);
    }
  });

  it('the public doctor list hides contact details', async () => {
    await makeDoctor();
    const res = await api.get('/api/employees');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].email).toBeUndefined();
    expect(res.body.data[0].phone).toBeUndefined();
  });
});
