// Report and dashboard calculations against a small, fully known data set.
import { beforeAll, describe, expect, it } from 'vitest';
import { api, insertAppointment, makeAdmin, makeDoctor, makePatient, makeService, prisma, resetDb, utc } from './helpers.js';

let admin;
let drA;
let drB;
let s1;
let s2;
let p1;
let p2;
const RANGE = 'from=2025-03-01&to=2025-03-31';

/*
  date        time   doctor  service (fee)   patient  status      paid   refund
  2025-03-03  10:00  A       s1 (500)        p1       COMPLETED   500
  2025-03-03  11:00  A       s2 (1000)       p2       COMPLETED   1000
  2025-03-04  10:00  B       s1 (500)        p1       CANCELLED   –
  2025-03-10  10:00  B       s2 (1000)       p2       NO_SHOW     –
  2025-03-11  10:00  A       s1 (500)        p2       COMPLETED   500    200 (partial)
  2025-04-02  10:00  B       s1 (500)        p1       COMPLETED   500           <- outside March
*/
beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin();
  s1 = await makeService({ name: 'Consultation', price: 500 });
  s2 = await makeService({ name: 'Health check', price: 1000 });
  drA = await makeDoctor({ services: [s1, s2], firstName: 'Anita', lastName: 'Desai' });
  drB = await makeDoctor({ services: [s1, s2], firstName: 'Bharat', lastName: 'Kulkarni' });
  p1 = await makePatient({ firstName: 'Priya', lastName: 'Nair' });
  p2 = await makePatient({ firstName: 'Rahul', lastName: 'Mehta' });

  const add = (date, time, doctor, service, patient, status, paid = false, extra = {}) =>
    insertAppointment({ patient, doctor, service, start: utc(date, time), status, paid, ...extra });

  await add('2025-03-03', '10:00', drA, s1, p1, 'COMPLETED', true);
  await add('2025-03-03', '11:00', drA, s2, p2, 'COMPLETED', true);
  const cancelled = await add('2025-03-04', '10:00', drB, s1, p1, 'CANCELLED', false, {
    cancelReason: 'Travelling',
    cancelledAt: utc('2025-03-02', '09:00'),
  });
  await prisma.appointmentStatusHistory.create({
    data: { appointmentId: cancelled.id, fromStatus: 'CONFIRMED', toStatus: 'CANCELLED', changedById: p1.user.id, note: 'Travelling' },
  });
  await add('2025-03-10', '10:00', drB, s2, p2, 'NO_SHOW');
  const partial = await add('2025-03-11', '10:00', drA, s1, p2, 'COMPLETED', true);
  await prisma.payment.update({
    where: { id: partial.payments[0].id },
    data: { refundStatus: 'PROCESSED', refundAmount: 200, refundedAt: utc('2025-03-12', '10:00') },
  });
  await add('2025-04-02', '10:00', drB, s1, p1, 'COMPLETED', true);
});

const get = async (path) => {
  const res = await api.get(path, admin.token);
  expect(res.status, path).toBe(200);
  return res.body;
};

describe('appointments report', () => {
  it('summarises the selected date range', async () => {
    const { data } = await get(`/api/reports/appointments?${RANGE}`);
    expect(data.summary).toMatchObject({
      total: 5,
      byStatus: { PENDING: 0, CONFIRMED: 0, COMPLETED: 3, CANCELLED: 1, NO_SHOW: 1 },
      bookedValue: 3000, // everything except the cancelled 500
      cancellationRate: 20,
      noShowRate: 20,
    });
  });

  it('groups by day, week and month without gaps', async () => {
    const daily = (await get(`/api/reports/appointments?${RANGE}&groupBy=day`)).data.series;
    expect(daily).toHaveLength(31);
    expect(daily.find((d) => d.period === '2025-03-03')).toMatchObject({ total: 2, completed: 2 });
    expect(daily.find((d) => d.period === '2025-03-04')).toMatchObject({ total: 1, cancelled: 1 });
    expect(daily.find((d) => d.period === '2025-03-05').total).toBe(0);

    const weekly = (await get(`/api/reports/appointments?${RANGE}&groupBy=week`)).data.series;
    expect(weekly.find((w) => w.period === '2025-03-03').total).toBe(3); // Mon 3 – Sun 9
    expect(weekly.find((w) => w.period === '2025-03-10').total).toBe(2);

    const monthly = (await get('/api/reports/appointments?from=2025-03-01&to=2025-04-30&groupBy=month')).data.series;
    expect(monthly).toEqual([
      expect.objectContaining({ period: '2025-03', total: 5 }),
      expect.objectContaining({ period: '2025-04', total: 1 }),
    ]);
  });

  it('filters by status, doctor, service and search text', async () => {
    expect((await get(`/api/reports/appointments?${RANGE}&status=COMPLETED`)).data.summary.total).toBe(3);
    expect((await get(`/api/reports/appointments?${RANGE}&employeeId=${drB.employee.id}`)).data.summary.total).toBe(2);
    expect((await get(`/api/reports/appointments?${RANGE}&serviceId=${s2.id}`)).data.summary.total).toBe(2);
    expect((await get(`/api/reports/appointments?${RANGE}&search=priya`)).data.summary.total).toBe(2);
    expect((await get(`/api/reports/appointments?${RANGE}&search=kulkarni`)).data.summary.total).toBe(2);
  });

  it('paginates the rows', async () => {
    const page1 = await get(`/api/reports/appointments?${RANGE}&pageSize=2&sortOrder=asc`);
    expect(page1.data.rows).toHaveLength(2);
    expect(page1.meta).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
    expect(page1.data.rows[0]).toMatchObject({ date: '2025-03-03', time: '10:00', patient: 'Priya Nair', doctor: 'Anita Desai', service: 'Consultation', status: 'COMPLETED', price: 500, paymentStatus: 'PAID' });
    const page3 = await get(`/api/reports/appointments?${RANGE}&pageSize=2&page=3&sortOrder=asc`);
    expect(page3.data.rows).toHaveLength(1);
    expect(page3.data.rows[0].date).toBe('2025-03-11');
  });

  it('exports every matching row as CSV', async () => {
    const res = await api.get(`/api/reports/appointments?${RANGE}&format=csv&pageSize=2&sortOrder=asc`, admin.token);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="appointments_2025-03-01_to_2025-03-31\.csv"/);
    const lines = res.text.replace(/^﻿/, '').split('\r\n');
    expect(lines[0]).toBe('Reference,Date,Time,Patient,Doctor,Service,Status,Fee,Payment');
    expect(lines).toHaveLength(6); // header + all 5 rows, not just one page
    expect(lines[1]).toMatch(/,2025-03-03,10:00,Priya Nair,Anita Desai,Consultation,COMPLETED,500,PAID$/);
  });

  it('validates the date range', async () => {
    expect((await api.get('/api/reports/appointments?from=2025-03-31&to=2025-03-01', admin.token)).status).toBe(400);
    expect((await api.get('/api/reports/appointments?from=31-03-2025', admin.token)).status).toBe(400);
    expect((await api.get('/api/reports/appointments?from=2020-01-01&to=2025-03-01', admin.token)).status).toBe(400);
  });
});

describe('cancellations report', () => {
  it('lists cancelled appointments with reason and who cancelled', async () => {
    const { data, meta } = await get(`/api/reports/cancellations?${RANGE}`);
    expect(meta.total).toBe(1);
    expect(data.summary.total).toBe(1);
    expect(data.rows[0]).toMatchObject({
      date: '2025-03-04',
      patient: 'Priya Nair',
      doctor: 'Bharat Kulkarni',
      cancelReason: 'Travelling',
      cancelledOn: '2025-03-02',
      cancelledBy: 'Priya Nair (customer)',
    });
  });
});

describe('doctor-wise and service-wise reports', () => {
  it('counts bookings and net revenue per doctor', async () => {
    const { data } = await get(`/api/reports/employees?${RANGE}`);
    const a = data.rows.find((r) => r.id === drA.employee.id);
    const b = data.rows.find((r) => r.id === drB.employee.id);
    expect(a).toMatchObject({ name: 'Anita Desai', total: 3, completed: 3, cancelled: 0, noShow: 0, completionRate: 100, revenue: 1800 });
    expect(b).toMatchObject({ name: 'Bharat Kulkarni', total: 2, completed: 0, cancelled: 1, noShow: 1, completionRate: 0, revenue: 0 });
    expect(data.summary).toMatchObject({ total: 5, completed: 3, cancelled: 1, noShow: 1, revenue: 1800 });
    expect(data.rows[0].id).toBe(drA.employee.id); // sorted by bookings, descending
  });

  it('counts bookings and net revenue per service', async () => {
    const { data } = await get(`/api/reports/services?${RANGE}`);
    expect(data.rows.find((r) => r.id === s1.id)).toMatchObject({ total: 3, completed: 2, cancelled: 1, revenue: 800 });
    expect(data.rows.find((r) => r.id === s2.id)).toMatchObject({ total: 2, completed: 1, noShow: 1, revenue: 1000 });
  });

  it('supports search, sorting and CSV', async () => {
    expect((await get(`/api/reports/employees?${RANGE}&search=bharat`)).data.rows.map((r) => r.name)).toEqual(['Bharat Kulkarni']);
    expect((await get(`/api/reports/employees?${RANGE}&sortBy=name&sortOrder=desc`)).data.rows.map((r) => r.name)).toEqual(['Bharat Kulkarni', 'Anita Desai']);
    const csv = await api.get(`/api/reports/services?${RANGE}&format=csv`, admin.token);
    expect(csv.text).toContain('Service,Department,Bookings,Upcoming,Completed,Cancelled,No-show,Completion %,Net revenue');
    expect(csv.text).toContain('Consultation,,3,0,2,1,0,66.67,800');
  });
});

describe('revenue report', () => {
  it('calculates gross, refunds and net', async () => {
    const { data } = await get(`/api/reports/revenue?${RANGE}`);
    expect(data.currency).toBe('INR');
    expect(data.summary).toMatchObject({
      gross: 2000,
      refunds: 200,
      net: 1800,
      transactions: 3,
      byMethod: { CASH: 1800, ONLINE: 0 },
    });
    expect(data.series.find((d) => d.period === '2025-03-03')).toMatchObject({ gross: 1500, refunds: 0, net: 1500, transactions: 2 });
    expect(data.series.find((d) => d.period === '2025-03-11')).toMatchObject({ gross: 500, refunds: 200, net: 300 });
    expect(data.rows).toHaveLength(3);
  });

  it('groups by month and filters by doctor', async () => {
    const monthly = (await get('/api/reports/revenue?from=2025-03-01&to=2025-04-30&groupBy=month')).data;
    expect(monthly.series).toEqual([
      expect.objectContaining({ period: '2025-03', net: 1800 }),
      expect.objectContaining({ period: '2025-04', net: 500 }),
    ]);
    expect(monthly.summary.net).toBe(2300);
    expect((await get(`/api/reports/revenue?${RANGE}&employeeId=${drB.employee.id}`)).data.summary.net).toBe(0);
  });

  it('reports what is still outstanding', async () => {
    // only the no-show... is not collectable; pending payments of active/completed bookings count
    const pending = await insertAppointment({ patient: p1, doctor: drA, service: s1, start: utc('2025-03-20', '10:00'), status: 'COMPLETED' });
    const { data } = await get(`/api/reports/revenue?${RANGE}`);
    expect(data.summary.outstanding).toBe(500);
    await prisma.appointment.delete({ where: { id: pending.id } });
  });
});

describe('patient booking history report', () => {
  it('summarises bookings and spending per patient', async () => {
    const { data } = await get(`/api/reports/customers?${RANGE}`);
    expect(data.rows.find((r) => r.id === p1.customer.id)).toMatchObject({ name: 'Priya Nair', total: 2, completed: 1, cancelled: 1, spent: 500, lastVisit: '2025-03-03' });
    expect(data.rows.find((r) => r.id === p2.customer.id)).toMatchObject({ name: 'Rahul Mehta', total: 3, completed: 2, noShow: 1, spent: 1300, lastVisit: '2025-03-11' });
    expect(data.summary).toMatchObject({ patients: 2, bookings: 5, spent: 1800 });
  });

  it('searches by name', async () => {
    expect((await get(`/api/reports/customers?${RANGE}&search=rahul`)).data.rows.map((r) => r.name)).toEqual(['Rahul Mehta']);
  });
});

describe('admin dashboard', () => {
  it('shows totals from the database', async () => {
    const { data } = await get('/api/dashboard/admin');
    expect(data.totals).toMatchObject({
      appointments: 6,
      today: 0,
      upcoming: 0,
      completed: 4,
      cancelled: 1,
      noShow: 1,
      customers: 2,
      employees: 2,
      revenue: 2300, // 500 + 1000 + (500 - 200) + 500
    });
    expect(data.statusBreakdown.find((s) => s.status === 'COMPLETED').count).toBe(4);
    expect(data.monthly).toHaveLength(12);
    expect(data.recentAppointments).toHaveLength(6);
    expect(data.upcomingSchedule).toEqual([]);
  });

  it('counts today and upcoming appointments', async () => {
    const soon = await insertAppointment({ patient: p1, doctor: drA, service: s1, start: new Date(Date.now() + 60_000) });
    const later = await insertAppointment({ patient: p2, doctor: drA, service: s1, start: new Date(Date.now() + 10 * 86_400_000), status: 'PENDING' });
    const { data } = await get('/api/dashboard/admin');
    expect(data.totals.upcoming).toBe(2);
    expect(data.totals.today).toBeGreaterThanOrEqual(0);
    expect(data.upcomingSchedule.map((a) => a.id)).toEqual([soon.id, later.id]);
    expect(data.monthly.at(-1).total).toBeGreaterThanOrEqual(1);
    await prisma.appointment.deleteMany({ where: { id: { in: [soon.id, later.id] } } });
  });
});

describe('doctor dashboard', () => {
  it('shows only the doctor\'s own numbers', async () => {
    const next = await insertAppointment({ patient: p1, doctor: drA, service: s1, start: new Date(Date.now() + 3 * 86_400_000), status: 'PENDING' });
    const res = await api.get('/api/dashboard/employee', drA.token);
    expect(res.status).toBe(200);
    expect(res.body.data.totals).toMatchObject({ upcoming: 1, pending: 1, patients: 2 });
    expect(res.body.data.upcomingSchedule.map((a) => a.id)).toEqual([next.id]);

    const other = await api.get('/api/dashboard/employee', drB.token);
    expect(other.body.data.totals.upcoming).toBe(0);
    await prisma.appointment.delete({ where: { id: next.id } });
  });
});
