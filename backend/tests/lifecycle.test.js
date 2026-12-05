// Appointment management: ownership, status changes, cancellation rules,
// rescheduling, status history, notifications, calendar.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
import { __setTransportForTests } from '../src/modules/notifications/mailer.js';

let admin;
let service;
let doctor;
let patient;
const MONDAY = nextWeekday(1);
const TUESDAY = DateTime.fromISO(MONDAY).plus({ days: 1 }).toISODate(); // always the day after MONDAY
const hoursFromNow = (h) => new Date(Date.now() + h * 3_600_000);

beforeEach(async () => {
  await resetDb();
  admin = await makeAdmin();
  service = await makeService();
  doctor = await makeDoctor({ services: [service] });
  patient = await makePatient();
});
afterEach(() => __setTransportForTests(undefined));

const book = async (who = patient, date = MONDAY, time = '10:00', extra = {}) => {
  const res = await api.post('/api/appointments', who.token, bookingBody(who, service, date, time, extra));
  expect(res.status).toBe(201);
  return res.body.data;
};
const setStatus = (token, id, status, note) => api.patch(`/api/appointments/${id}/status`, token, { status, note });

describe('ownership and visibility', () => {
  it('patients only see their own appointments', async () => {
    const other = await makePatient();
    const mine = await book(patient, MONDAY, '10:00');
    const theirs = await book(other, MONDAY, '11:00');

    const list = await api.get('/api/appointments', patient.token);
    expect(list.body.data.map((a) => a.id)).toEqual([mine.id]);

    // 404, not 403: the id of somebody else's appointment is not confirmed
    expect((await api.get(`/api/appointments/${theirs.id}`, patient.token)).status).toBe(404);
    expect((await setStatus(patient.token, theirs.id, 'CANCELLED')).status).toBe(404);
    expect((await api.put(`/api/appointments/${theirs.id}`, patient.token, { date: TUESDAY, time: '10:00' })).status).toBe(404);
    // a filter cannot widen the scope
    const sneaky = await api.get(`/api/appointments?customerId=${other.customer.id}`, patient.token);
    expect(sneaky.body.data.map((a) => a.id)).toEqual([mine.id]);
  });

  it('doctors only see appointments assigned to them', async () => {
    const otherDoctor = await makeDoctor({ services: [service] });
    const mine = await book(patient, MONDAY, '10:00', { employeeId: doctor.employee.id });
    const theirs = await book(await makePatient(), MONDAY, '10:00', { employeeId: otherDoctor.employee.id });

    expect((await api.get('/api/appointments', doctor.token)).body.data.map((a) => a.id)).toEqual([mine.id]);
    expect((await api.get(`/api/appointments/${theirs.id}`, doctor.token)).status).toBe(404);
    expect((await setStatus(doctor.token, theirs.id, 'CONFIRMED')).status).toBe(404);
    const sneaky = await api.get(`/api/appointments?employeeId=${otherDoctor.employee.id}`, doctor.token);
    expect(sneaky.body.data.map((a) => a.id)).toEqual([mine.id]);

    // the doctor sees the patient's contact details for their own appointment
    const detail = await api.get(`/api/appointments/${mine.id}`, doctor.token);
    expect(detail.body.data.customer).toMatchObject({ email: patient.user.email, phone: patient.user.phone });
  });

  it('admins see everything and can filter, search, sort and paginate', async () => {
    const p2 = await makePatient({ firstName: 'Zubin', lastName: 'Mistry' });
    const a1 = await book(patient, MONDAY, '10:00');
    const a2 = await book(p2, MONDAY, '11:00');
    const a3 = await book(p2, TUESDAY, '09:00');
    await setStatus(admin.token, a2.id, 'CONFIRMED');

    const all = await api.get('/api/appointments?sortBy=startTime&sortOrder=asc', admin.token);
    expect(all.body.data.map((a) => a.id)).toEqual([a1.id, a2.id, a3.id]);
    expect(all.body.meta.total).toBe(3);

    expect((await api.get('/api/appointments?status=CONFIRMED', admin.token)).body.data.map((a) => a.id)).toEqual([a2.id]);
    expect((await api.get('/api/appointments?status=PENDING,CONFIRMED', admin.token)).body.meta.total).toBe(3);
    expect((await api.get(`/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, admin.token)).body.data.map((a) => a.id)).toEqual([a3.id]);
    expect((await api.get(`/api/appointments?customerId=${p2.customer.id}`, admin.token)).body.meta.total).toBe(2);
    expect((await api.get('/api/appointments?search=zubin', admin.token)).body.meta.total).toBe(2);
    expect((await api.get(`/api/appointments?search=${a1.reference}`, admin.token)).body.data.map((a) => a.id)).toEqual([a1.id]);

    const page = await api.get('/api/appointments?pageSize=2&page=2&sortBy=startTime&sortOrder=asc', admin.token);
    expect(page.body.data.map((a) => a.id)).toEqual([a3.id]);
    expect((await api.get('/api/appointments?status=BOGUS', admin.token)).status).toBe(400);
  });

  it('internal notes are visible to staff only', async () => {
    const a = await book();
    const saved = await api.put(`/api/appointments/${a.id}`, admin.token, { internalNotes: 'Check blood pressure history' });
    expect(saved.body.data.internalNotes).toBe('Check blood pressure history');
    expect((await api.get(`/api/appointments/${a.id}`, doctor.token)).body.data.internalNotes).toBe('Check blood pressure history');

    const asPatient = await api.get(`/api/appointments/${a.id}`, patient.token);
    expect(asPatient.body.data.internalNotes).toBeUndefined();
    expect(JSON.stringify(asPatient.body)).not.toContain('blood pressure');
    expect((await api.put(`/api/appointments/${a.id}`, patient.token, { internalNotes: 'hack' })).status).toBe(403);
  });
});

describe('status changes', () => {
  it('admin and the assigned doctor can confirm; the patient cannot', async () => {
    const a = await book();
    expect((await setStatus(patient.token, a.id, 'CONFIRMED')).status).toBe(403);
    const res = await setStatus(doctor.token, a.id, 'CONFIRMED');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CONFIRMED');

    const b = await book(patient, MONDAY, '11:00');
    expect((await setStatus(admin.token, b.id, 'CONFIRMED')).body.data.status).toBe('CONFIRMED');
  });

  it('completed / no-show are only possible after the start time', async () => {
    const a = await book();
    await setStatus(admin.token, a.id, 'CONFIRMED');
    const early = await setStatus(admin.token, a.id, 'COMPLETED');
    expect(early.status).toBe(422);
    expect(early.body.error.code).toBe('TOO_EARLY');

    const past = await insertAppointment({ patient, doctor, service, start: hoursFromNow(-2) });
    expect((await setStatus(doctor.token, past.id, 'COMPLETED')).body.data.status).toBe('COMPLETED');

    const past2 = await insertAppointment({ patient, doctor, service, start: hoursFromNow(-5) });
    expect((await setStatus(admin.token, past2.id, 'NO_SHOW')).body.data.status).toBe('NO_SHOW');
  });

  it('refuses invalid transitions', async () => {
    const done = await insertAppointment({ patient, doctor, service, start: hoursFromNow(-3), status: 'COMPLETED' });
    for (const status of ['PENDING', 'CONFIRMED', 'CANCELLED', 'NO_SHOW']) {
      const res = await setStatus(admin.token, done.id, status);
      expect(res.status, status).toBe(409);
      expect(res.body.error.code).toBe('INVALID_TRANSITION');
    }
    const pending = await book();
    expect((await setStatus(admin.token, pending.id, 'COMPLETED')).status).toBe(409); // must be confirmed first
    expect((await setStatus(admin.token, pending.id, 'PENDING')).status).toBe(409);
  });

  it('doctors cannot cancel; only the permitted statuses', async () => {
    const a = await book();
    expect((await setStatus(doctor.token, a.id, 'CANCELLED')).status).toBe(403);
  });

  it('keeps a full status history with who and why', async () => {
    const a = await book();
    await setStatus(doctor.token, a.id, 'CONFIRMED');
    await setStatus(admin.token, a.id, 'CANCELLED', 'Doctor unavailable');

    const detail = await api.get(`/api/appointments/${a.id}`, admin.token);
    expect(detail.body.data.statusHistory.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      [null, 'PENDING'],
      ['PENDING', 'CONFIRMED'],
      ['CONFIRMED', 'CANCELLED'],
    ]);
    expect(detail.body.data.statusHistory[1].changedBy.role).toBe('EMPLOYEE');
    expect(detail.body.data.statusHistory[2]).toMatchObject({ note: 'Doctor unavailable', changedBy: { role: 'ADMIN' } });
    expect(detail.body.data).toMatchObject({ status: 'CANCELLED', cancelReason: 'Doctor unavailable' });
  });
});

describe('cancellation rules', () => {
  it('a patient can cancel outside the cancellation window; the slot becomes free again', async () => {
    const a = await book();
    expect(a.permissions.canCancel).toBe(true);
    const res = await setStatus(patient.token, a.id, 'CANCELLED', 'Feeling better');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');

    const slots = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}`);
    expect(slots.body.data.slots.map((s) => s.time)).toContain('10:00');
    // and someone else can take it
    expect((await api.post('/api/appointments', (await makePatient()).token, bookingBody(patient, service, MONDAY, '10:00'))).status).toBe(201);
  });

  it('a patient cannot cancel inside the cancellation window, but the admin can', async () => {
    // default window is 24 h; this appointment starts in 5 h
    const soon = await insertAppointment({ patient, doctor, service, start: hoursFromNow(5) });
    const detail = await api.get(`/api/appointments/${soon.id}`, patient.token);
    expect(detail.body.data.permissions).toMatchObject({ canCancel: false, canReschedule: false });

    const res = await setStatus(patient.token, soon.id, 'CANCELLED');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');

    expect((await setStatus(admin.token, soon.id, 'CANCELLED', 'Requested by phone')).status).toBe(200);
  });

  it('the window follows the business setting', async () => {
    await updateSettings({ cancellationWindowHours: 2 });
    const soon = await insertAppointment({ patient, doctor, service, start: hoursFromNow(5) });
    expect((await setStatus(patient.token, soon.id, 'CANCELLED')).status).toBe(200);
  });

  it('a cancelled appointment cannot be cancelled again', async () => {
    const a = await book();
    await setStatus(patient.token, a.id, 'CANCELLED');
    expect((await setStatus(patient.token, a.id, 'CANCELLED')).status).toBe(409);
  });
});

describe('rescheduling', () => {
  it('a patient moves an appointment to a free slot', async () => {
    const a = await book();
    const res = await api.put(`/api/appointments/${a.id}`, patient.token, { date: TUESDAY, time: '15:00' });
    expect(res.status).toBe(200);
    expect(DateTime.fromISO(res.body.data.startTime, { zone: TZ }).toFormat('yyyy-LL-dd HH:mm')).toBe(`${TUESDAY} 15:00`);
    expect(new Date(res.body.data.endTime) - new Date(res.body.data.startTime)).toBe(30 * 60_000);
    expect(res.body.data.reference).toBe(a.reference); // same booking
    expect(res.body.data.statusHistory.at(-1).note).toMatch(/Rescheduled from/);

    const monday = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}`);
    const tuesday = await api.get(`/api/availability?serviceId=${service.id}&date=${TUESDAY}`);
    expect(monday.body.data.slots.map((s) => s.time)).toContain('10:00'); // old slot is free
    expect(tuesday.body.data.slots.map((s) => s.time)).not.toContain('15:00'); // new slot is taken
  });

  it('can move within its own time range (the booking does not block itself)', async () => {
    const a = await book();
    const res = await api.put(`/api/appointments/${a.id}`, patient.token, { date: MONDAY, time: '10:15' });
    expect(res.status).toBe(200);
  });

  it('refuses a taken slot, an unavailable time and an unchanged time', async () => {
    const a = await book(patient, MONDAY, '10:00');
    await book(await makePatient(), MONDAY, '11:00');

    const taken = await api.put(`/api/appointments/${a.id}`, patient.token, { date: MONDAY, time: '11:00' });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('SLOT_UNAVAILABLE');
    expect((await api.put(`/api/appointments/${a.id}`, patient.token, { date: MONDAY, time: '13:15' })).status).toBe(409); // lunch
    expect((await api.put(`/api/appointments/${a.id}`, patient.token, { date: MONDAY, time: '10:00' })).status).toBe(400);
    expect((await api.put(`/api/appointments/${a.id}`, patient.token, { date: MONDAY })).status).toBe(400); // time missing

    // nothing changed
    const still = await api.get(`/api/appointments/${a.id}`, patient.token);
    expect(still.body.data.startTime).toBe(a.startTime);
  });

  it('follows the cancellation window for patients; admins are not limited', async () => {
    const soon = await insertAppointment({ patient, doctor, service, start: hoursFromNow(5) });
    const res = await api.put(`/api/appointments/${soon.id}`, patient.token, { date: TUESDAY, time: '15:00' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CANCELLATION_WINDOW_PASSED');
    expect((await api.put(`/api/appointments/${soon.id}`, admin.token, { date: TUESDAY, time: '15:00' })).status).toBe(200);
  });

  it('cancelled and completed appointments cannot be rescheduled', async () => {
    const a = await book();
    await setStatus(patient.token, a.id, 'CANCELLED');
    expect((await api.put(`/api/appointments/${a.id}`, admin.token, { date: TUESDAY, time: '15:00' })).status).toBe(409);
  });

  it('an admin can move an appointment to another doctor', async () => {
    const second = await makeDoctor({ services: [service] });
    const a = await book(patient, MONDAY, '10:00', { employeeId: doctor.employee.id });
    const res = await api.put(`/api/appointments/${a.id}`, admin.token, { date: MONDAY, time: '10:00', employeeId: second.employee.id });
    expect(res.status).toBe(200);
    expect(res.body.data.employee.id).toBe(second.employee.id);
    // the first doctor is free again, the second one is not
    const free = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}&employeeId=${doctor.employee.id}`);
    const busy = await api.get(`/api/availability?serviceId=${service.id}&date=${MONDAY}&employeeId=${second.employee.id}`);
    expect(free.body.data.slots.map((s) => s.time)).toContain('10:00');
    expect(busy.body.data.slots.map((s) => s.time)).not.toContain('10:00');
  });

  it('two simultaneous reschedules into the same slot: only one wins', async () => {
    const p2 = await makePatient();
    const a = await book(patient, MONDAY, '09:00');
    const b = await book(p2, MONDAY, '11:00');
    const [r1, r2] = await Promise.all([
      api.put(`/api/appointments/${a.id}`, patient.token, { date: TUESDAY, time: '15:00' }),
      api.put(`/api/appointments/${b.id}`, p2.token, { date: TUESDAY, time: '15:00' }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
  });
});

describe('deleting', () => {
  it('only an admin can delete, and only inactive appointments', async () => {
    const a = await book();
    expect((await api.delete(`/api/appointments/${a.id}`, patient.token)).status).toBe(403);
    expect((await api.delete(`/api/appointments/${a.id}`, doctor.token)).status).toBe(403);
    expect((await api.delete(`/api/appointments/${a.id}`, admin.token)).status).toBe(409);

    await setStatus(admin.token, a.id, 'CANCELLED');
    expect((await api.delete(`/api/appointments/${a.id}`, admin.token)).status).toBe(200);
    expect((await api.get(`/api/appointments/${a.id}`, admin.token)).status).toBe(404);
    expect((await prisma.appointment.findUnique({ where: { id: a.id } })).deletedAt).not.toBeNull(); // soft delete
  });
});

describe('notifications', () => {
  const types = async (appointmentId) =>
    (await prisma.notification.findMany({ where: { appointmentId }, orderBy: { createdAt: 'asc' } })).map((n) => [n.type, n.status]);

  it('records every event and never claims an e-mail was sent without a provider', async () => {
    const a = await book();
    await setStatus(admin.token, a.id, 'CONFIRMED');
    await api.put(`/api/appointments/${a.id}`, patient.token, { date: TUESDAY, time: '15:00' });
    await setStatus(patient.token, a.id, 'CANCELLED');

    expect(await types(a.id)).toEqual([
      ['BOOKING_CONFIRMATION', 'SKIPPED'],
      ['APPOINTMENT_CONFIRMED', 'SKIPPED'],
      ['RESCHEDULE', 'SKIPPED'],
      ['CANCELLATION', 'SKIPPED'],
    ]);
    const rows = await prisma.notification.findMany({ where: { appointmentId: a.id } });
    for (const n of rows) {
      expect(n.sentAt).toBeNull();
      expect(n.error).toMatch(/not configured/i);
    }
  });

  it('marks notifications SENT when the provider accepts them and FAILED when it does not', async () => {
    const sent = [];
    __setTransportForTests({ sendMail: async (m) => sent.push(m) });
    const a = await book();
    expect(await types(a.id)).toEqual([['BOOKING_CONFIRMATION', 'SENT']]);
    expect(sent[0]).toMatchObject({ to: patient.user.email });
    expect(sent[0].text).toContain(a.reference);

    __setTransportForTests({
      sendMail: async () => {
        throw new Error('SMTP connection refused');
      },
    });
    // a failing provider must not fail the business operation
    const res = await setStatus(admin.token, a.id, 'CONFIRMED');
    expect(res.status).toBe(200);
    const failed = await prisma.notification.findFirst({ where: { appointmentId: a.id, type: 'APPOINTMENT_CONFIRMED' } });
    expect(failed).toMatchObject({ status: 'FAILED', error: 'SMTP connection refused', sentAt: null });
  });

  it('users read their own notifications; admins can see the delivery log', async () => {
    const other = await makePatient();
    const a = await book();
    await book(other, MONDAY, '11:00');

    const mine = await api.get('/api/notifications', patient.token);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0]).toMatchObject({ type: 'BOOKING_CONFIRMATION', appointmentReference: a.reference });
    expect(mine.body.meta).toMatchObject({ unread: 1, emailConfigured: false });

    // scope=all is ignored for non-admins
    expect((await api.get('/api/notifications?scope=all', patient.token)).body.data).toHaveLength(1);
    expect((await api.get('/api/notifications?scope=all', admin.token)).body.data).toHaveLength(2);

    const id = mine.body.data[0].id;
    expect((await api.patch(`/api/notifications/${id}/read`, other.token)).status).toBe(404);
    expect((await api.patch(`/api/notifications/${id}/read`, patient.token)).status).toBe(200);
    expect((await api.get('/api/notifications', patient.token)).body.meta.unread).toBe(0);
  });

  it('sends each upcoming-appointment reminder once', async () => {
    const sent = [];
    __setTransportForTests({ sendMail: async (m) => sent.push(m) });
    const p2 = await makePatient();
    const dueSoon = await insertAppointment({ patient, doctor, service, start: hoursFromNow(6) });
    await insertAppointment({ patient: p2, doctor, service, start: hoursFromNow(72) }); // outside the 24 h window
    await insertAppointment({ patient: p2, doctor, service, start: hoursFromNow(8), status: 'CANCELLED' });

    const first = await api.post('/api/notifications/reminders/run', admin.token);
    expect(first.body.data).toMatchObject({ due: 1, sent: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toMatch(/Reminder/);
    expect((await prisma.appointment.findUnique({ where: { id: dueSoon.id } })).reminderSentAt).not.toBeNull();

    const second = await api.post('/api/notifications/reminders/run', admin.token);
    expect(second.body.data).toMatchObject({ due: 0, sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it('without a provider, reminders are recorded once as SKIPPED and stay due', async () => {
    const due = await insertAppointment({ patient, doctor, service, start: hoursFromNow(6) });
    const first = await api.post('/api/notifications/reminders/run', admin.token);
    expect(first.body.data).toMatchObject({ due: 1, sent: 0, skipped: 1, emailConfigured: false });
    await api.post('/api/notifications/reminders/run', admin.token);
    expect(await prisma.notification.count({ where: { appointmentId: due.id, type: 'REMINDER' } })).toBe(1);
    expect((await prisma.appointment.findUnique({ where: { id: due.id } })).reminderSentAt).toBeNull();
  });
});

describe('calendar', () => {
  it('returns events in clinic wall-clock time, scoped by role, with filters', async () => {
    const otherService = await makeService();
    const otherDoctor = await makeDoctor({ services: [service, otherService] });
    const p2 = await makePatient();
    await book(patient, MONDAY, '10:00', { employeeId: doctor.employee.id });
    await api.post('/api/appointments', p2.token, bookingBody(p2, otherService, MONDAY, '11:00', { employeeId: otherDoctor.employee.id }));

    const url = `/api/appointments/calendar?from=${MONDAY}&to=${MONDAY}`;
    const all = await api.get(url, admin.token);
    expect(all.body.data.events).toHaveLength(2);
    expect(all.body.data.events[0]).toMatchObject({ start: `${MONDAY}T10:00:00`, end: `${MONDAY}T10:30:00`, status: 'PENDING' });

    expect((await api.get(`${url}&employeeId=${otherDoctor.employee.id}`, admin.token)).body.data.events).toHaveLength(1);
    expect((await api.get(`${url}&serviceId=${otherService.id}`, admin.token)).body.data.events).toHaveLength(1);
    expect((await api.get(`${url}&status=CONFIRMED`, admin.token)).body.data.events).toHaveLength(0);

    // a doctor only gets their own, even when asking for another doctor
    const mine = await api.get(`${url}&employeeId=${otherDoctor.employee.id}`, doctor.token);
    expect(mine.body.data.events.map((e) => e.employeeId)).toEqual([doctor.employee.id]);

    expect((await api.get(`/api/appointments/calendar?from=${TUESDAY}&to=${MONDAY}`, admin.token)).status).toBe(400);
  });
});
