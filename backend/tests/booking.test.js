// Availability calculation, the booking flow and double-booking prevention.
import { beforeEach, describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import {
  api,
  bookingBody,
  insertAppointment,
  makeAdmin,
  makeDoctor,
  makePatient,
  makeService,
  nextWeekday,
  prisma,
  resetDb,
  TZ,
  updateSettings,
  utc,
} from './helpers.js';

let service;
let doctor;
let patient;
const MONDAY = nextWeekday(1, 4);
const SUNDAY = DateTime.fromISO(MONDAY).minus({ days: 1 }).toISODate(); // always the day before MONDAY

beforeEach(async () => {
  await resetDb();
  service = await makeService(); // 30 min, no buffer, ₹500
  doctor = await makeDoctor({ services: [service] }); // Mon–Sat 09–17, lunch 13–14
  patient = await makePatient();
});

const slotsOn = async (date, { employeeId, serviceId = service.id, token } = {}) => {
  const res = await api.get(
    `/api/availability?serviceId=${serviceId}&date=${date}${employeeId ? `&employeeId=${employeeId}` : ''}`,
    token,
  );
  expect(res.status).toBe(200);
  return res.body.data.slots.map((s) => s.time);
};

const book = (who, date, time, extra) => api.post('/api/appointments', who.token, bookingBody(who, service, date, time, extra));

describe('availability calculation', () => {
  it('offers the working hours on the slot grid, without the lunch break', async () => {
    const slots = await slotsOn(MONDAY);
    expect(slots[0]).toBe('09:00');
    expect(slots).toContain('12:30'); // ends exactly when lunch starts
    expect(slots).not.toContain('12:45'); // would run into lunch
    expect(slots).not.toContain('13:00');
    expect(slots).not.toContain('13:45');
    expect(slots).toContain('14:00');
    expect(slots.at(-1)).toBe('16:30'); // ends at 17:00
    expect(slots).toHaveLength(26);
  });

  it('returns start and end instants in UTC for the business time zone', async () => {
    const res = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}`);
    const first = res.body.data.slots[0];
    expect(res.body.data.timezone).toBe(TZ);
    expect(DateTime.fromISO(first.startsAt, { zone: TZ }).toFormat('yyyy-LL-dd HH:mm')).toBe(`${MONDAY} 09:00`);
    expect(new Date(first.endsAt) - new Date(first.startsAt)).toBe(30 * 60_000);
  });

  it('has no slots on a day off, in the past, or beyond the booking horizon', async () => {
    expect(await slotsOn(SUNDAY)).toEqual([]);
    expect(await slotsOn('2020-01-06')).toEqual([]);
    const tooFar = DateTime.now().setZone(TZ).plus({ days: 90 }).toISODate();
    expect(await slotsOn(tooFar)).toEqual([]);
  });

  it('respects the minimum advance booking time', async () => {
    await updateSettings({ minAdvanceBookingMinutes: 7 * 24 * 60 });
    expect(await slotsOn(nextWeekday(1, 2))).toEqual([]);
    expect((await slotsOn(nextWeekday(1, 8))).length).toBeGreaterThan(0);
  });

  it('respects different working hours on different days', async () => {
    await prisma.employeeWorkingHour.update({
      where: { employeeId_dayOfWeek: { employeeId: doctor.employee.id, dayOfWeek: 2 } },
      data: { startTime: '14:00', endTime: '16:00' },
    });
    expect(await slotsOn(nextWeekday(2))).toEqual(['14:00', '14:15', '14:30', '14:45', '15:00', '15:15', '15:30']);
    expect((await slotsOn(MONDAY))[0]).toBe('09:00');
  });

  it('is limited by the clinic opening hours', async () => {
    const settings = await prisma.businessSettings.findFirst();
    await updateSettings({
      workingHours: settings.workingHours.map((d) => (d.dayOfWeek === 1 ? { ...d, open: '11:00', close: '15:00' } : d)),
    });
    const slots = await slotsOn(MONDAY);
    expect(slots[0]).toBe('11:00');
    expect(slots.at(-1)).toBe('14:30');
  });

  it('has no slots during a holiday and offers slots on a special working day', async () => {
    await prisma.employeeHoliday.create({
      data: { employeeId: doctor.employee.id, startDate: new Date(`${MONDAY}T00:00:00Z`), endDate: new Date(`${MONDAY}T00:00:00Z`) },
    });
    expect(await slotsOn(MONDAY)).toEqual([]);

    await prisma.employeeSpecialDay.create({
      data: { employeeId: doctor.employee.id, date: new Date(`${SUNDAY}T00:00:00Z`), startTime: '10:00', endTime: '11:00' },
    });
    expect(await slotsOn(SUNDAY)).toEqual(['10:00', '10:15', '10:30']);
  });

  it('never shows a slot that conflicts with an existing appointment', async () => {
    await insertAppointment({ patient, doctor, service, start: utc(MONDAY, '10:00') });
    const slots = await slotsOn(MONDAY);
    for (const taken of ['09:45', '10:00', '10:15']) expect(slots).not.toContain(taken);
    expect(slots).toContain('09:30');
    expect(slots).toContain('10:30');
  });

  it('keeps the buffer time free around appointments', async () => {
    const buffered = await makeService({ durationMinutes: 30, bufferMinutes: 15 });
    await prisma.employeeService.create({ data: { employeeId: doctor.employee.id, serviceId: buffered.id } });
    await insertAppointment({ patient, doctor, service: buffered, start: utc(MONDAY, '10:00') }); // blocks 10:00–10:45
    const slots = await slotsOn(MONDAY, { serviceId: buffered.id });
    expect(slots).toContain('09:15'); // 09:15–09:45 + 15 buffer = 10:00
    expect(slots).not.toContain('09:30'); // its buffer would run into 10:00
    expect(slots).not.toContain('10:30'); // still inside the previous buffer
    expect(slots).toContain('10:45');
  });

  it('cancelled appointments free their slot', async () => {
    await insertAppointment({ patient, doctor, service, start: utc(MONDAY, '10:00'), status: 'CANCELLED' });
    expect(await slotsOn(MONDAY)).toContain('10:00');
  });

  it('merges doctors for "any available doctor" and filters by doctor', async () => {
    const second = await makeDoctor({ services: [service] });
    await insertAppointment({ patient, doctor, service, start: utc(MONDAY, '10:00') });

    const res = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}`);
    const ten = res.body.data.slots.find((s) => s.time === '10:00');
    expect(ten.employeeIds).toEqual([second.employee.id]);

    expect(await slotsOn(MONDAY, { employeeId: doctor.employee.id })).not.toContain('10:00');
    expect(await slotsOn(MONDAY, { employeeId: second.employee.id })).toContain('10:00');
  });

  it('rejects a doctor who does not offer the service, and inactive services', async () => {
    const other = await makeDoctor();
    const res = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}&employeeId=${other.employee.id}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('EMPLOYEE_NOT_ELIGIBLE');

    await prisma.service.update({ where: { id: service.id }, data: { isActive: false } });
    expect((await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}`)).status).toBe(422);
  });

  it('summarises a date range for the date picker', async () => {
    const res = await api.get(`/api/availability/days?serviceId=${service.id}&from=${SUNDAY}&to=${MONDAY}`);
    const byDate = Object.fromEntries(res.body.data.days.map((d) => [d.date, d]));
    expect(byDate[SUNDAY].available).toBe(false);
    expect(byDate[MONDAY]).toMatchObject({ available: true, slots: 26 });
    expect((await api.get(`/api/availability/days?serviceId=${service.id}&from=2030-01-01&to=2030-12-31`)).status).toBe(400);
  });

  it('validates the query', async () => {
    expect((await api.get('/api/availability?date=2030-01-01')).status).toBe(400);
    expect((await api.get(`/api/availability?serviceId=${service.id}&date=01-01-2030`)).status).toBe(400);
    expect((await api.get(`/api/availability?serviceId=${service.id}&date=2030-02-31`)).status).toBe(400);
  });
});

describe('booking flow', () => {
  it('a patient books an appointment', async () => {
    const res = await book(patient, MONDAY, '10:00', { employeeId: doctor.employee.id, customerNotes: 'Persistent cough' });
    expect(res.status).toBe(201);
    const a = res.body.data;
    expect(a.reference).toMatch(/^APT-\d{6}-[A-Z2-9]{6}$/);
    expect(a).toMatchObject({
      status: 'PENDING',
      durationMinutes: 30,
      price: 500,
      currency: 'INR',
      customerNotes: 'Persistent cough',
      employee: { id: doctor.employee.id },
      customer: { id: patient.customer.id },
      payment: { status: 'PENDING', method: 'CASH', amount: 500 },
    });
    expect(DateTime.fromISO(a.startTime, { zone: TZ }).toFormat('yyyy-LL-dd HH:mm')).toBe(`${MONDAY} 10:00`);
    expect(a.internalNotes).toBeUndefined(); // staff-only field is not sent to patients

    const history = await prisma.appointmentStatusHistory.findMany({ where: { appointmentId: a.id } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ fromStatus: null, toStatus: 'PENDING', changedById: patient.user.id });

    // a notification record exists and honestly says nothing was sent
    const n = await prisma.notification.findFirst({ where: { appointmentId: a.id } });
    expect(n).toMatchObject({ type: 'BOOKING_CONFIRMATION', status: 'SKIPPED', recipient: patient.user.email, sentAt: null });
  });

  it('auto-confirms when the clinic enables it', async () => {
    await updateSettings({ autoConfirmBookings: true });
    expect((await book(patient, MONDAY, '10:00')).body.data.status).toBe('CONFIRMED');
  });

  it('generates unique reference numbers', async () => {
    const refs = new Set();
    for (const time of ['09:00', '09:30', '10:00', '10:30', '11:00']) {
      refs.add((await book(patient, MONDAY, time)).body.data.reference);
    }
    expect(refs.size).toBe(5);
  });

  it('re-checks availability on the server: off-grid, closed and past times are refused', async () => {
    for (const time of ['10:07', '13:15', '18:30', '08:00']) {
      const res = await book(patient, MONDAY, time);
      expect(res.status, time).toBe(409);
      expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
    }
    expect((await book(patient, SUNDAY, '10:00')).status).toBe(409);
    expect((await book(patient, '2020-01-06', '10:00')).status).toBe(409);
    expect(await prisma.appointment.count()).toBe(0);
  });

  it('validates the request body', async () => {
    const res = await api.post('/api/appointments', patient.token, { serviceId: 'x', date: 'tomorrow', time: '10am' });
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['serviceId', 'date', 'time', 'contactName', 'contactPhone', 'contactEmail']));
  });

  it('requires sign-in, and doctors cannot create bookings', async () => {
    expect((await api.post('/api/appointments', null, bookingBody(patient, service, MONDAY, '10:00'))).status).toBe(401);
    expect((await api.post('/api/appointments', doctor.token, bookingBody(patient, service, MONDAY, '10:00'))).status).toBe(403);
  });

  it('a patient cannot book for somebody else', async () => {
    const other = await makePatient();
    const res = await book(patient, MONDAY, '10:00', { customerId: other.customer.id });
    expect(res.status).toBe(201);
    expect(res.body.data.customer.id).toBe(patient.customer.id);
  });

  it('an admin books on behalf of a patient (confirmed immediately)', async () => {
    const admin = await makeAdmin();
    const missing = await api.post('/api/appointments', admin.token, bookingBody(patient, service, MONDAY, '10:00'));
    expect(missing.status).toBe(400);

    const res = await api.post('/api/appointments', admin.token, bookingBody(patient, service, MONDAY, '10:00', { customerId: patient.customer.id }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'CONFIRMED', customer: { id: patient.customer.id } });
  });

  it('refuses a doctor who does not offer the service', async () => {
    const other = await makeDoctor();
    const res = await book(patient, MONDAY, '10:00', { employeeId: other.employee.id });
    expect(res.status).toBe(422);
  });

  it('"any available doctor" assigns a free doctor', async () => {
    const second = await makeDoctor({ services: [service] });
    const p2 = await makePatient();
    const p3 = await makePatient();

    const first = await book(patient, MONDAY, '10:00');
    const next = await book(p2, MONDAY, '10:00');
    expect(first.status).toBe(201);
    expect(next.status).toBe(201);
    expect(new Set([first.body.data.employee.id, next.body.data.employee.id])).toEqual(
      new Set([doctor.employee.id, second.employee.id]),
    );

    const third = await book(p3, MONDAY, '10:00');
    expect(third.status).toBe(409);
  });
});

describe('double-booking prevention', () => {
  it('refuses a slot that is already taken, including overlapping starts', async () => {
    const p2 = await makePatient();
    expect((await book(patient, MONDAY, '10:00')).status).toBe(201);
    for (const time of ['10:00', '09:45', '10:15']) {
      const res = await book(p2, MONDAY, time);
      expect(res.status, time).toBe(409);
      expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
    }
    expect((await book(p2, MONDAY, '10:30')).status).toBe(201);
  });

  it('exactly one of many simultaneous requests for the same slot succeeds', async () => {
    const patients = await Promise.all(Array.from({ length: 8 }, () => makePatient()));
    const results = await Promise.all(patients.map((p) => book(p, MONDAY, '11:00', { employeeId: doctor.employee.id })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);
    expect(await prisma.appointment.count({ where: { employeeId: doctor.employee.id } })).toBe(1);
  });

  it('simultaneous "any doctor" requests never exceed the number of free doctors', async () => {
    await makeDoctor({ services: [service] });
    const patients = await Promise.all(Array.from({ length: 6 }, () => makePatient()));
    const results = await Promise.all(patients.map((p) => book(p, MONDAY, '15:00')));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);

    const booked = await prisma.appointment.findMany({ select: { employeeId: true } });
    expect(new Set(booked.map((b) => b.employeeId)).size).toBe(2); // one per doctor
  });

  it('a double-clicked submit creates only one booking', async () => {
    const results = await Promise.all([book(patient, MONDAY, '10:00'), book(patient, MONDAY, '10:00'), book(patient, MONDAY, '10:00')]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await prisma.appointment.count()).toBe(1);
  });

  it('a patient cannot hold two overlapping appointments with different doctors', async () => {
    const second = await makeDoctor({ services: [service] });
    expect((await book(patient, MONDAY, '10:00', { employeeId: doctor.employee.id })).status).toBe(201);
    const res = await book(patient, MONDAY, '10:15', { employeeId: second.employee.id });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CUSTOMER_OVERLAP');
    // a non-overlapping time with the other doctor is fine
    expect((await book(patient, MONDAY, '10:30', { employeeId: second.employee.id })).status).toBe(201);
  });

  it('the database itself rejects overlapping rows (exclusion constraints)', async () => {
    const p2 = await makePatient();
    await insertAppointment({ patient, doctor, service, start: utc(MONDAY, '10:00') });

    // same doctor, overlapping time, different patient
    await expect(insertAppointment({ patient: p2, doctor, service, start: utc(MONDAY, '10:15') })).rejects.toThrow(
      /appointments_no_employee_overlap/,
    );
    // same patient, overlapping time, different doctor
    const second = await makeDoctor({ services: [service] });
    await expect(insertAppointment({ patient, doctor: second, service, start: utc(MONDAY, '10:15') })).rejects.toThrow(
      /appointments_no_customer_overlap/,
    );
    // back-to-back is allowed
    await expect(insertAppointment({ patient: p2, doctor, service, start: utc(MONDAY, '10:30') })).resolves.toBeTruthy();
    // cancelled rows do not block
    await expect(
      insertAppointment({ patient: p2, doctor, service, start: utc(MONDAY, '10:00'), status: 'CANCELLED' }),
    ).resolves.toBeTruthy();
  });

  it('the database enforces the buffer of the earlier appointment', async () => {
    const buffered = await makeService({ durationMinutes: 30, bufferMinutes: 15 });
    const p2 = await makePatient();
    await insertAppointment({ patient, doctor, service: buffered, start: utc(MONDAY, '10:00') }); // blocked to 10:45
    await expect(insertAppointment({ patient: p2, doctor, service, start: utc(MONDAY, '10:30') })).rejects.toThrow(
      /appointments_no_employee_overlap/,
    );
  });
});
