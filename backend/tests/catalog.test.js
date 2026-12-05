// CRUD tests: departments, services, doctors (incl. schedule), patients, settings, media.
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  api,
  app,
  insertAppointment,
  makeAdmin,
  makeDoctor,
  makePatient,
  makeService,
  nextWeekday,
  PASSWORD,
  prisma,
  resetDb,
  utc,
} from './helpers.js';

let admin;
beforeEach(async () => {
  await resetDb();
  admin = await makeAdmin();
});

// 1x1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

describe('departments', () => {
  it('create, update, list, delete', async () => {
    const created = await api.post('/api/categories', admin.token, { name: 'Cardiology', description: 'Heart care' });
    expect(created.status).toBe(201);
    const id = created.body.data.id;

    expect((await api.post('/api/categories', admin.token, { name: 'cardiology' })).status).toBe(409);

    const updated = await api.put(`/api/categories/${id}`, admin.token, { name: 'Cardiology & Vascular', isActive: true });
    expect(updated.body.data.name).toBe('Cardiology & Vascular');

    expect((await api.get('/api/categories')).body.data).toHaveLength(1);

    expect((await api.delete(`/api/categories/${id}`, admin.token)).status).toBe(200);
    expect((await api.get('/api/categories', admin.token)).body.data).toHaveLength(0);
  });

  it('cannot delete a department that still has services', async () => {
    const cat = await prisma.serviceCategory.create({ data: { name: 'Dental' } });
    await makeService({ categoryId: cat.id });
    const res = await api.delete(`/api/categories/${cat.id}`, admin.token);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CATEGORY_IN_USE');
  });
});

describe('services', () => {
  const body = (extra = {}) => ({
    name: 'General Consultation',
    description: 'Initial visit',
    durationMinutes: 30,
    bufferMinutes: 10,
    price: 600,
    ...extra,
  });

  it('creates a service with department, image and eligible doctors', async () => {
    const cat = await prisma.serviceCategory.create({ data: { name: 'General Medicine' } });
    const doctor = await makeDoctor();
    const upload = await request(app)
      .post('/api/media')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', PNG, { filename: 'consult.png', contentType: 'image/png' });
    expect(upload.status).toBe(201);

    const res = await api.post(
      '/api/services',
      admin.token,
      body({ categoryId: cat.id, imageId: upload.body.data.id, employeeIds: [doctor.employee.id] }),
    );
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'General Consultation',
      durationMinutes: 30,
      bufferMinutes: 10,
      price: 600,
      category: { name: 'General Medicine' },
      imageUrl: `/api/media/${upload.body.data.id}`,
    });
    expect(res.body.data.employees.map((e) => e.id)).toEqual([doctor.employee.id]);

    // the image is served publicly with the sniffed content type
    const image = await request(app).get(res.body.data.imageUrl);
    expect(image.status).toBe(200);
    expect(image.headers['content-type']).toBe('image/png');
  });

  it('validates duration, price and buffer', async () => {
    const res = await api.post('/api/services', admin.token, body({ durationMinutes: 0, price: -5, bufferMinutes: -1 }));
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['durationMinutes', 'price', 'bufferMinutes']));
  });

  it('updates a service and replaces its doctors', async () => {
    const d1 = await makeDoctor();
    const d2 = await makeDoctor();
    const created = await api.post('/api/services', admin.token, body({ employeeIds: [d1.employee.id] }));
    const id = created.body.data.id;
    const res = await api.put(`/api/services/${id}`, admin.token, body({ price: 750, employeeIds: [d2.employee.id] }));
    expect(res.status).toBe(200);
    expect(res.body.data.price).toBe(750);
    expect(res.body.data.employees.map((e) => e.id)).toEqual([d2.employee.id]);
  });

  it('a deactivated service disappears from the public list but not from the admin list', async () => {
    const s = await makeService();
    expect((await api.patch(`/api/services/${s.id}/status`, admin.token, { isActive: false })).status).toBe(200);
    expect((await api.get('/api/services')).body.data).toHaveLength(0);
    expect((await api.get(`/api/services/${s.id}`)).status).toBe(404);
    expect((await api.get('/api/services?includeInactive=true', admin.token)).body.data).toHaveLength(1);
    // a patient cannot use includeInactive
    const patient = await makePatient();
    expect((await api.get('/api/services?includeInactive=true', patient.token)).body.data).toHaveLength(0);
  });

  it('soft-deletes a service, but not while it has upcoming appointments', async () => {
    const s = await makeService();
    const doctor = await makeDoctor({ services: [s] });
    const patient = await makePatient();
    const appt = await insertAppointment({ patient, doctor, service: s, start: utc(nextWeekday(1), '10:00') });

    const blocked = await api.delete(`/api/services/${s.id}`, admin.token);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('SERVICE_IN_USE');

    await prisma.appointment.update({ where: { id: appt.id }, data: { status: 'CANCELLED' } });
    expect((await api.delete(`/api/services/${s.id}`, admin.token)).status).toBe(200);
    expect((await api.get('/api/services?includeInactive=true', admin.token)).body.data).toHaveLength(0);
    // the row is kept (soft delete) so history stays intact
    expect((await prisma.service.findUnique({ where: { id: s.id } })).deletedAt).not.toBeNull();
  });

  it('supports search, filtering, sorting and pagination', async () => {
    const cat = await prisma.serviceCategory.create({ data: { name: 'Dermatology' } });
    await makeService({ name: 'Skin check', price: 900, categoryId: cat.id });
    await makeService({ name: 'Acne treatment', price: 400, categoryId: cat.id });
    await makeService({ name: 'ECG', price: 300 });

    expect((await api.get('/api/services?search=skin')).body.data.map((s) => s.name)).toEqual(['Skin check']);
    expect((await api.get(`/api/services?categoryId=${cat.id}`)).body.data).toHaveLength(2);
    expect((await api.get('/api/services?sortBy=price&sortOrder=desc')).body.data.map((s) => s.price)).toEqual([900, 400, 300]);

    const page2 = await api.get('/api/services?pageSize=2&page=2&sortBy=name&sortOrder=asc');
    expect(page2.body.data.map((s) => s.name)).toEqual(['Skin check']);
    expect(page2.body.meta).toMatchObject({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  });

  it('rejects uploads that are not real images and files over 2 MB', async () => {
    const fake = await request(app)
      .post('/api/media')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', Buffer.from('<svg onload=alert(1)>'), { filename: 'x.png', contentType: 'image/png' });
    expect(fake.status).toBe(400);
    expect(fake.body.error.code).toBe('UNSUPPORTED_FILE');

    const big = await request(app)
      .post('/api/media')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10)]), { filename: 'big.png', contentType: 'image/png' });
    expect(big.status).toBe(400);
    expect(big.body.error.code).toBe('UPLOAD_ERROR');
  });
});

describe('doctors', () => {
  const body = (extra = {}) => ({
    firstName: 'Anita',
    lastName: 'Desai',
    email: 'anita.desai@test.local',
    phone: '+919811122233',
    title: 'Cardiologist',
    qualification: 'MBBS, MD',
    password: 'Doctor123',
    ...extra,
  });

  it('creates a doctor who can sign in, with a default weekly schedule', async () => {
    const s = await makeService();
    const res = await api.post('/api/employees', admin.token, body({ serviceIds: [s.id] }));
    expect(res.status).toBe(201);
    expect(res.body.data.services.map((x) => x.id)).toEqual([s.id]);

    const login = await api.post('/api/auth/login', null, { email: 'anita.desai@test.local', password: 'Doctor123' });
    expect(login.status).toBe(200);
    expect(login.body.data.user.role).toBe('EMPLOYEE');

    const schedule = await api.get(`/api/employees/${res.body.data.id}/schedule`, admin.token);
    expect(schedule.body.data.workingHours).toHaveLength(7);
    expect(schedule.body.data.workingHours[0].isWorking).toBe(false); // Sunday
    expect(schedule.body.data.breaks.length).toBeGreaterThan(0);
  });

  it('rejects a duplicate e-mail', async () => {
    await api.post('/api/employees', admin.token, body());
    expect((await api.post('/api/employees', admin.token, body())).status).toBe(409);
  });

  it('updates details and service assignments', async () => {
    const s1 = await makeService();
    const s2 = await makeService();
    const created = await api.post('/api/employees', admin.token, body({ serviceIds: [s1.id] }));
    const { password, ...rest } = body();
    const res = await api.put(`/api/employees/${created.body.data.id}`, admin.token, {
      ...rest,
      title: 'Senior Cardiologist',
      serviceIds: [s2.id],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe('Senior Cardiologist');
    expect(res.body.data.services.map((x) => x.id)).toEqual([s2.id]);
  });

  it('deactivating blocks sign-in and hides the doctor from booking', async () => {
    const doctor = await makeDoctor();
    const res = await api.patch(`/api/employees/${doctor.employee.id}/status`, admin.token, { isActive: false });
    expect(res.status).toBe(200);
    expect((await api.get('/api/employees')).body.data).toHaveLength(0);
    expect((await api.post('/api/auth/login', null, { email: doctor.user.email, password: PASSWORD })).status).toBe(403);
    expect((await api.get('/api/appointments', doctor.token)).status).toBe(403);

    await api.patch(`/api/employees/${doctor.employee.id}/status`, admin.token, { isActive: true });
    expect((await api.get('/api/employees')).body.data).toHaveLength(1);
  });

  const week = (override = {}) =>
    [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      dayOfWeek,
      isWorking: dayOfWeek >= 1 && dayOfWeek <= 5,
      startTime: '10:00',
      endTime: '16:00',
      ...(override[dayOfWeek] ?? {}),
    }));

  it('sets working days, different hours per day and lunch breaks', async () => {
    const doctor = await makeDoctor();
    const res = await api.put(`/api/employees/${doctor.employee.id}/schedule`, admin.token, {
      workingHours: week({ 3: { startTime: '12:00', endTime: '20:00' } }),
      breaks: [{ dayOfWeek: 1, startTime: '12:30', endTime: '13:15', label: 'Lunch' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.workingHours[3]).toMatchObject({ startTime: '12:00', endTime: '20:00', isWorking: true });
    expect(res.body.data.workingHours[6].isWorking).toBe(false);
    expect(res.body.data.breaks).toHaveLength(1);
  });

  it('rejects invalid schedules', async () => {
    const doctor = await makeDoctor();
    const url = `/api/employees/${doctor.employee.id}/schedule`;
    // end before start
    expect((await api.put(url, admin.token, { workingHours: week({ 1: { startTime: '18:00', endTime: '09:00' } }), breaks: [] })).status).toBe(400);
    // break outside working hours
    expect((await api.put(url, admin.token, { workingHours: week(), breaks: [{ dayOfWeek: 1, startTime: '08:00', endTime: '09:00' }] })).status).toBe(400);
    // break on a day off
    expect((await api.put(url, admin.token, { workingHours: week(), breaks: [{ dayOfWeek: 0, startTime: '12:00', endTime: '13:00' }] })).status).toBe(400);
    // only six days
    expect((await api.put(url, admin.token, { workingHours: week().slice(1), breaks: [] })).status).toBe(400);
  });

  it('adds and removes holidays and special working days', async () => {
    const doctor = await makeDoctor();
    const base = `/api/employees/${doctor.employee.id}`;
    const holiday = await api.post(`${base}/holidays`, admin.token, { startDate: '2031-01-10', endDate: '2031-01-12', reason: 'Conference' });
    expect(holiday.status).toBe(201);
    expect((await api.post(`${base}/holidays`, admin.token, { startDate: '2031-01-12', endDate: '2031-01-10' })).status).toBe(400);

    const special = await api.post(`${base}/special-days`, admin.token, { date: '2031-01-19', startTime: '10:00', endTime: '13:00' });
    expect(special.status).toBe(201);
    expect((await api.post(`${base}/special-days`, admin.token, { date: '2031-01-19', startTime: '10:00', endTime: '13:00' })).status).toBe(409);

    let schedule = (await api.get(`${base}/schedule`, admin.token)).body.data;
    expect(schedule.holidays).toHaveLength(1);
    expect(schedule.specialDays).toHaveLength(1);

    expect((await api.delete(`${base}/holidays/${holiday.body.data.id}`, admin.token)).status).toBe(200);
    expect((await api.delete(`${base}/special-days/${special.body.data.id}`, admin.token)).status).toBe(200);
    schedule = (await api.get(`${base}/schedule`, admin.token)).body.data;
    expect(schedule.holidays).toHaveLength(0);
    expect(schedule.specialDays).toHaveLength(0);
  });

  it('a doctor manages only their own availability', async () => {
    const me = await makeDoctor();
    const other = await makeDoctor();
    expect((await api.get('/api/employees/me/schedule', me.token)).status).toBe(200);
    expect((await api.put('/api/employees/me/schedule', me.token, { workingHours: week(), breaks: [] })).status).toBe(200);
    expect((await api.post('/api/employees/me/holidays', me.token, { startDate: '2031-02-01', endDate: '2031-02-02' })).status).toBe(201);

    expect((await api.get(`/api/employees/${other.employee.id}/schedule`, me.token)).status).toBe(403);
    expect((await api.put(`/api/employees/${other.employee.id}/schedule`, me.token, { workingHours: week(), breaks: [] })).status).toBe(403);
    expect((await api.post(`/api/employees/${other.employee.id}/holidays`, me.token, { startDate: '2031-02-01', endDate: '2031-02-02' })).status).toBe(403);

    const patient = await makePatient();
    expect((await api.get(`/api/employees/${me.employee.id}/schedule`, patient.token)).status).toBe(403);
  });
});

describe('patients', () => {
  it('admin lists, searches and filters patients with booking totals', async () => {
    const s = await makeService();
    const doctor = await makeDoctor({ services: [s] });
    const asha = await makePatient({ firstName: 'Asha', lastName: 'Rao' });
    const vikram = await makePatient({ firstName: 'Vikram', lastName: 'Shah' });
    await insertAppointment({ patient: asha, doctor, service: s, start: utc(nextWeekday(1), '10:00') });
    await insertAppointment({ patient: asha, doctor, service: s, start: utc(nextWeekday(2), '10:00') });

    const all = await api.get('/api/customers', admin.token);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data.find((c) => c.id === asha.customer.id).totalBookings).toBe(2);

    expect((await api.get('/api/customers?search=vikr', admin.token)).body.data.map((c) => c.id)).toEqual([vikram.customer.id]);
    expect((await api.get(`/api/customers?search=${encodeURIComponent(asha.user.email)}`, admin.token)).body.data).toHaveLength(1);
    expect((await api.get('/api/customers?hasBookings=true', admin.token)).body.data.map((c) => c.id)).toEqual([asha.customer.id]);
    expect((await api.get('/api/customers?hasBookings=false', admin.token)).body.data.map((c) => c.id)).toEqual([vikram.customer.id]);
  });

  it('shows a profile with contact details and statistics', async () => {
    const s = await makeService({ price: 800 });
    const doctor = await makeDoctor({ services: [s] });
    const patient = await makePatient();
    await insertAppointment({ patient, doctor, service: s, start: new Date(Date.now() - 5 * 86_400_000), status: 'COMPLETED', paid: true });
    await insertAppointment({ patient, doctor, service: s, start: new Date(Date.now() - 3 * 86_400_000), status: 'CANCELLED' });

    const res = await api.get(`/api/customers/${patient.customer.id}`, admin.token);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ email: patient.user.email, phone: patient.user.phone });
    expect(res.body.data.stats).toMatchObject({ totalBookings: 2, completed: 1, cancelled: 1, totalSpent: 800 });
  });

  it('activates and deactivates accounts', async () => {
    const patient = await makePatient();
    const off = await api.patch(`/api/customers/${patient.customer.id}/status`, admin.token, { isActive: false });
    expect(off.body.data.isActive).toBe(false);
    expect((await api.post('/api/auth/login', null, { email: patient.user.email, password: PASSWORD })).status).toBe(403);
    expect((await api.get('/api/customers?isActive=false', admin.token)).body.data).toHaveLength(1);

    await api.patch(`/api/customers/${patient.customer.id}/status`, admin.token, { isActive: true });
    expect((await api.post('/api/auth/login', null, { email: patient.user.email, password: PASSWORD })).status).toBe(200);
  });

  it('admin can register and edit a patient', async () => {
    const created = await api.post('/api/customers', admin.token, {
      firstName: 'Walk',
      lastName: 'In',
      email: 'walkin@test.local',
      phone: '+919800011122',
      notes: 'Prefers morning slots',
    });
    expect(created.status).toBe(201);
    const res = await api.put(`/api/customers/${created.body.data.id}`, admin.token, {
      firstName: 'Walk',
      lastName: 'In',
      email: 'walkin@test.local',
      phone: '+919800011122',
      bloodGroup: 'B+',
      notes: 'Allergic to penicillin',
    });
    expect(res.body.data).toMatchObject({ bloodGroup: 'B+', notes: 'Allergic to penicillin' });
  });

  it('a doctor only sees patients they have an appointment with, and never staff notes', async () => {
    const s = await makeService();
    const doctor = await makeDoctor({ services: [s] });
    const otherDoctor = await makeDoctor({ services: [s] });
    const mine = await makePatient();
    const notMine = await makePatient();
    await prisma.customer.update({ where: { id: mine.customer.id }, data: { notes: 'admin-only note' } });
    await insertAppointment({ patient: mine, doctor, service: s, start: utc(nextWeekday(1), '10:00') });
    await insertAppointment({ patient: notMine, doctor: otherDoctor, service: s, start: utc(nextWeekday(1), '11:00') });

    const list = await api.get('/api/customers', doctor.token);
    expect(list.body.data.map((c) => c.id)).toEqual([mine.customer.id]);
    expect(JSON.stringify(list.body)).not.toContain('admin-only note');

    expect((await api.get(`/api/customers/${mine.customer.id}`, doctor.token)).status).toBe(200);
    expect((await api.get(`/api/customers/${notMine.customer.id}`, doctor.token)).status).toBe(403);
    expect((await api.patch(`/api/customers/${mine.customer.id}/status`, doctor.token, { isActive: false })).status).toBe(403);
  });
});

describe('business settings', () => {
  const valid = () => ({
    businessName: 'Sunrise Hospital',
    address: '1 Lake Road, Pune',
    phone: '+91 20 5550 1234',
    email: 'hello@sunrise.test',
    timezone: 'Asia/Kolkata',
    currency: 'inr',
    workingHours: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, isOpen: dayOfWeek !== 0, open: '08:00', close: '20:00' })),
    cancellationPolicy: 'Cancel at least 12 hours before.',
    cancellationWindowHours: 12,
    minAdvanceBookingMinutes: 120,
    maxAdvanceBookingDays: 30,
    slotIntervalMinutes: 30,
    autoConfirmBookings: true,
    reminderHoursBefore: 24,
  });

  it('has INR and Asia/Kolkata as defaults', async () => {
    const res = await api.get('/api/settings');
    expect(res.body.data).toMatchObject({ currency: 'INR', timezone: 'Asia/Kolkata' });
    expect(res.body.data.integrations).toEqual({ email: false, onlinePayments: false });
  });

  it('admin updates every setting', async () => {
    const res = await api.put('/api/settings', admin.token, valid());
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      businessName: 'Sunrise Hospital',
      currency: 'INR',
      cancellationWindowHours: 12,
      minAdvanceBookingMinutes: 120,
      maxAdvanceBookingDays: 30,
      slotIntervalMinutes: 30,
      autoConfirmBookings: true,
    });
    expect((await api.get('/api/settings')).body.data.businessName).toBe('Sunrise Hospital');
  });

  it('validates time zone, currency and opening hours', async () => {
    expect((await api.put('/api/settings', admin.token, { ...valid(), timezone: 'Mars/Olympus' })).status).toBe(400);
    expect((await api.put('/api/settings', admin.token, { ...valid(), currency: 'RUPEES' })).status).toBe(400);
    const badHours = valid();
    badHours.workingHours[1] = { dayOfWeek: 1, isOpen: true, open: '20:00', close: '08:00' };
    expect((await api.put('/api/settings', admin.token, badHours)).status).toBe(400);
  });
});
