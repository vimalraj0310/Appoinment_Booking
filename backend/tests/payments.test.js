// Payment status, cash payments, refunds and the Razorpay integration
// (the Razorpay HTTP API is replaced by a stub; no real request is made).
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
} from './helpers.js';
import { env } from '../src/config/env.js';
import { verifySignature } from '../src/modules/payments/razorpay.js';

let admin;
let service;
let doctor;
let patient;
const MONDAY = nextWeekday(1);
const SECRET = 'test_razorpay_secret';

beforeEach(async () => {
  await resetDb();
  admin = await makeAdmin();
  service = await makeService({ price: 750 });
  doctor = await makeDoctor({ services: [service] });
  patient = await makePatient();
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(env, { RAZORPAY_KEY_ID: undefined, RAZORPAY_KEY_SECRET: undefined, razorpayConfigured: false });
});

const book = async (extra = {}, time = '10:00', who = patient) => {
  const res = await api.post('/api/appointments', who.token, bookingBody(who, service, MONDAY, time, extra));
  expect(res.status).toBe(201);
  return res.body.data;
};

const enableRazorpay = () => {
  Object.assign(env, { RAZORPAY_KEY_ID: 'rzp_test_abc123', RAZORPAY_KEY_SECRET: SECRET, razorpayConfigured: true });
  const calls = [];
  vi.stubGlobal('fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, auth: init.headers.Authorization });
    if (url.endsWith('/orders')) return new Response(JSON.stringify({ id: 'order_TEST1', amount: body.amount }), { status: 200 });
    if (url.includes('/refund')) return new Response(JSON.stringify({ id: 'rfnd_TEST1', amount: body.amount }), { status: 200 });
    return new Response(JSON.stringify({ error: { description: 'unexpected call' } }), { status: 400 });
  });
  return calls;
};
const sign = (orderId, paymentId) => crypto.createHmac('sha256', SECRET).update(`${orderId}|${paymentId}`).digest('hex');

describe('price and payment status', () => {
  it('a booking takes the service price and starts with a pending payment', async () => {
    const a = await book();
    expect(a.price).toBe(750);
    expect(a.payment).toMatchObject({ amount: 750, currency: 'INR', status: 'PENDING', method: 'CASH', refundStatus: 'NONE' });
  });

  it('the price is a snapshot: later price changes do not alter existing bookings', async () => {
    const a = await book();
    await prisma.service.update({ where: { id: service.id }, data: { price: 999 } });
    const again = await api.get(`/api/appointments/${a.id}`, patient.token);
    expect(again.body.data.price).toBe(750);
    expect(again.body.data.payment.amount).toBe(750);
  });

  it('a free service needs no payment', async () => {
    const free = await makeService({ price: 0 });
    await prisma.employeeService.create({ data: { employeeId: doctor.employee.id, serviceId: free.id } });
    const res = await api.post('/api/appointments', patient.token, bookingBody(patient, free, MONDAY, '12:00'));
    expect(res.body.data.payment).toMatchObject({ amount: 0, status: 'PAID' });
  });
});

describe('cash payments', () => {
  it('staff record a cash payment; patients cannot', async () => {
    const a = await book();
    expect((await api.post(`/api/payments/${a.payment.id}/mark-paid`, patient.token)).status).toBe(403);

    const res = await api.post(`/api/payments/${a.payment.id}/mark-paid`, doctor.token, { note: 'Paid at reception' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'PAID', method: 'CASH', note: 'Paid at reception' });
    expect(res.body.data.paidAt).toBeTruthy();

    const twice = await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('ALREADY_PAID');

    expect((await api.get(`/api/appointments/${a.id}`, patient.token)).body.data.payment.status).toBe('PAID');
  });

  it('a doctor cannot record payments for another doctor\'s appointment', async () => {
    const other = await makeDoctor({ services: [service] });
    const a = await book({ employeeId: doctor.employee.id });
    expect((await api.post(`/api/payments/${a.payment.id}/mark-paid`, other.token)).status).toBe(403);
  });
});

describe('cancellation and refunds', () => {
  it('cancelling an unpaid booking cancels the open payment', async () => {
    const a = await book();
    await api.patch(`/api/appointments/${a.id}/status`, patient.token, { status: 'CANCELLED' });
    const p = await prisma.payment.findUnique({ where: { id: a.payment.id } });
    expect(p).toMatchObject({ status: 'CANCELLED', refundStatus: 'NONE' });
    expect((await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token)).status).toBe(409);
  });

  it('cancelling a paid booking requests a refund, which the admin then processes', async () => {
    const a = await book();
    await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token);
    await api.patch(`/api/appointments/${a.id}/status`, admin.token, { status: 'CANCELLED', note: 'Doctor on leave' });

    let p = (await api.get(`/api/appointments/${a.id}`, admin.token)).body.data.payment;
    expect(p).toMatchObject({ status: 'PAID', refundStatus: 'REQUESTED' });
    expect((await api.get('/api/payments?refundStatus=REQUESTED', admin.token)).body.data).toHaveLength(1);

    expect((await api.post(`/api/payments/${a.payment.id}/refund`, patient.token)).status).toBe(403);
    const refund = await api.post(`/api/payments/${a.payment.id}/refund`, admin.token, { note: 'Refunded in cash' });
    expect(refund.status).toBe(200);
    expect(refund.body.data).toMatchObject({ status: 'REFUNDED', refundStatus: 'PROCESSED', refundAmount: 750 });
    expect(refund.body.data.refundedAt).toBeTruthy();

    const again = await api.post(`/api/payments/${a.payment.id}/refund`, admin.token);
    expect(again.status).toBe(409);
  });

  it('supports partial refunds and validates the amount', async () => {
    const a = await book();
    await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token);
    expect((await api.post(`/api/payments/${a.payment.id}/refund`, admin.token, { amount: 800 })).status).toBe(400);
    expect((await api.post(`/api/payments/${a.payment.id}/refund`, admin.token, { amount: -5 })).status).toBe(400);

    const res = await api.post(`/api/payments/${a.payment.id}/refund`, admin.token, { amount: 250 });
    expect(res.body.data).toMatchObject({ status: 'PAID', refundStatus: 'PROCESSED', refundAmount: 250 });
  });

  it('an unpaid payment cannot be refunded', async () => {
    const a = await book();
    const res = await api.post(`/api/payments/${a.payment.id}/refund`, admin.token);
    expect(res.status).toBe(409);
  });
});

describe('payment history', () => {
  it('admin lists transactions with filters and search', async () => {
    const p2 = await makePatient();
    const a = await book();
    const b = await book({}, '11:00', p2);
    await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token);

    const all = await api.get('/api/payments', admin.token);
    expect(all.body.meta.total).toBe(2);
    expect(all.body.data[0].appointment.reference).toBeTruthy();
    expect((await api.get('/api/payments?status=PAID', admin.token)).body.data.map((p) => p.id)).toEqual([a.payment.id]);
    expect((await api.get('/api/payments?status=PENDING', admin.token)).body.data.map((p) => p.id)).toEqual([b.payment.id]);
    expect((await api.get(`/api/payments?search=${b.reference}`, admin.token)).body.data.map((p) => p.id)).toEqual([b.payment.id]);
    expect((await api.get('/api/payments?method=ONLINE', admin.token)).body.data).toHaveLength(0);
  });

  it('an appointment shows all of its payment transactions', async () => {
    const a = await book();
    await api.post(`/api/payments/${a.payment.id}/mark-paid`, admin.token);
    const detail = await api.get(`/api/appointments/${a.id}`, admin.token);
    expect(detail.body.data.payments).toHaveLength(1);
    expect(detail.body.data.payments[0]).toMatchObject({ status: 'PAID', amount: 750 });
  });
});

describe('online payments (Razorpay)', () => {
  it('verifies signatures with HMAC-SHA256', () => {
    const signature = sign('order_1', 'pay_1');
    expect(verifySignature({ orderId: 'order_1', paymentId: 'pay_1', signature }, SECRET)).toBe(true);
    expect(verifySignature({ orderId: 'order_1', paymentId: 'pay_2', signature }, SECRET)).toBe(false);
    expect(verifySignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'forged' }, SECRET)).toBe(false);
    expect(verifySignature({ orderId: 'order_1', paymentId: 'pay_1', signature }, undefined)).toBe(false);
  });

  it('is clearly disabled when the keys are not configured', async () => {
    const config = await api.get('/api/payments/config');
    expect(config.body.data).toMatchObject({ onlinePayments: false, keyId: null });

    const a = await book({ paymentMethod: 'ONLINE' });
    const res = await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('ONLINE_PAYMENTS_DISABLED');
    // nothing was marked as paid
    expect((await prisma.payment.findUnique({ where: { id: a.payment.id } })).status).toBe('PENDING');
  });

  it('creates an order, verifies the payment and never exposes the secret', async () => {
    const calls = enableRazorpay();
    const config = await api.get('/api/payments/config');
    expect(config.body.data).toMatchObject({ onlinePayments: true, keyId: 'rzp_test_abc123', testMode: true });
    expect(JSON.stringify(config.body)).not.toContain(SECRET);

    const a = await book({ paymentMethod: 'ONLINE' });
    const order = await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    expect(order.status).toBe(200);
    expect(order.body.data).toMatchObject({ orderId: 'order_TEST1', amount: 75000, currency: 'INR', keyId: 'rzp_test_abc123' });
    expect(JSON.stringify(order.body)).not.toContain(SECRET);
    expect(calls[0].body).toMatchObject({ amount: 75000, currency: 'INR', receipt: a.reference }); // paise

    // asking again reuses the same order instead of creating a second one
    await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    expect(calls.filter((c) => c.url.endsWith('/orders'))).toHaveLength(1);

    const forged = await api.post('/api/payments/razorpay/verify', patient.token, {
      razorpay_order_id: 'order_TEST1',
      razorpay_payment_id: 'pay_TEST1',
      razorpay_signature: 'forged-signature',
    });
    expect(forged.status).toBe(400);
    expect(forged.body.error.code).toBe('INVALID_SIGNATURE');
    expect((await prisma.payment.findUnique({ where: { id: a.payment.id } })).status).toBe('PENDING');

    const verified = await api.post('/api/payments/razorpay/verify', patient.token, {
      razorpay_order_id: 'order_TEST1',
      razorpay_payment_id: 'pay_TEST1',
      razorpay_signature: sign('order_TEST1', 'pay_TEST1'),
    });
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({ status: 'PAID', method: 'ONLINE', providerPaymentId: 'pay_TEST1' });

    // no card data columns exist at all
    const columns = await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'payments'`;
    expect(columns.map((c) => c.column_name).join(',')).not.toMatch(/card|cvv|pan|expiry/i);

    const paidAlready = await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    expect(paidAlready.status).toBe(409);
  });

  it('another patient cannot pay for or verify someone else\'s booking', async () => {
    enableRazorpay();
    const other = await makePatient();
    const a = await book({ paymentMethod: 'ONLINE' });
    expect((await api.post('/api/payments/razorpay/order', other.token, { appointmentId: a.id })).status).toBe(404);

    await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    const res = await api.post('/api/payments/razorpay/verify', other.token, {
      razorpay_order_id: 'order_TEST1',
      razorpay_payment_id: 'pay_TEST1',
      razorpay_signature: sign('order_TEST1', 'pay_TEST1'),
    });
    expect(res.status).toBe(404);
  });

  it('refunds an online payment through the provider', async () => {
    const calls = enableRazorpay();
    const a = await book({ paymentMethod: 'ONLINE' });
    await api.post('/api/payments/razorpay/order', patient.token, { appointmentId: a.id });
    await api.post('/api/payments/razorpay/verify', patient.token, {
      razorpay_order_id: 'order_TEST1',
      razorpay_payment_id: 'pay_TEST1',
      razorpay_signature: sign('order_TEST1', 'pay_TEST1'),
    });

    const refund = await api.post(`/api/payments/${a.payment.id}/refund`, admin.token);
    expect(refund.status).toBe(200);
    expect(refund.body.data).toMatchObject({ status: 'REFUNDED', refundStatus: 'PROCESSED', refundAmount: 750 });
    const call = calls.find((c) => c.url.includes('/refund'));
    expect(call.url).toContain('/payments/pay_TEST1/refund');
    expect(call.body.amount).toBe(75000);
  });

  it('marks the refund as failed when the provider rejects it', async () => {
    enableRazorpay();
    const past = await insertAppointment({ patient, doctor, service, start: new Date(Date.now() - 86_400_000), status: 'COMPLETED' });
    await prisma.payment.update({
      where: { id: past.payments[0].id },
      data: { status: 'PAID', method: 'ONLINE', provider: 'razorpay', providerPaymentId: 'pay_OLD', paidAt: new Date() },
    });
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { description: 'Insufficient balance' } }), { status: 400 }));

    const res = await api.post(`/api/payments/${past.payments[0].id}/refund`, admin.token);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe('Insufficient balance');
    const p = await prisma.payment.findUnique({ where: { id: past.payments[0].id } });
    expect(p).toMatchObject({ status: 'PAID', refundStatus: 'FAILED', refundAmount: null });
  });
});
