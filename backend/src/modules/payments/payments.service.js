import { prisma } from '../../lib/prisma.js';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { pageArgs, pageMeta } from '../../lib/http.js';
import { dayBounds } from '../../lib/time.js';
import { env } from '../../config/env.js';
import { getSettings } from '../settings/settings.service.js';
import { serializePayment } from '../appointments/appointments.service.js';
import * as razorpay from './razorpay.js';

const ACTIVE = ['PENDING', 'CONFIRMED'];

const paymentInclude = {
  appointment: {
    select: {
      id: true,
      reference: true,
      status: true,
      startTime: true,
      customerId: true,
      employeeId: true,
      contactName: true,
      contactEmail: true,
      contactPhone: true,
      service: { select: { name: true } },
    },
  },
};

const serialize = (p) => ({
  ...serializePayment(p),
  appointment: {
    id: p.appointment.id,
    reference: p.appointment.reference,
    status: p.appointment.status,
    startTime: p.appointment.startTime,
    patientName: p.appointment.contactName,
    serviceName: p.appointment.service.name,
  },
});

const canAccess = (actor, appointment) =>
  actor.role === 'ADMIN' ||
  (actor.role === 'EMPLOYEE' && actor.employeeId === appointment.employeeId) ||
  (actor.role === 'CUSTOMER' && actor.customerId === appointment.customerId);

export const paymentConfig = () => ({
  onlinePayments: env.razorpayConfigured,
  provider: 'razorpay',
  // The key id is public by design (it is used by Razorpay Checkout in the
  // browser). The key secret never leaves the server.
  keyId: env.razorpayConfigured ? env.RAZORPAY_KEY_ID : null,
  testMode: env.razorpayConfigured ? env.RAZORPAY_KEY_ID.startsWith('rzp_test_') : null,
});

export async function listPayments(q) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const created = {};
  if (q.from) created.gte = dayBounds(q.from, tz).start;
  if (q.to) created.lt = dayBounds(q.to, tz).end;
  const where = {
    appointment: { deletedAt: null },
    ...(q.status ? { status: q.status } : {}),
    ...(q.method ? { method: q.method } : {}),
    ...(q.refundStatus ? { refundStatus: q.refundStatus } : {}),
    ...(Object.keys(created).length ? { createdAt: created } : {}),
    ...(q.search
      ? {
          OR: [
            { appointment: { reference: { contains: q.search, mode: 'insensitive' } } },
            { appointment: { contactName: { contains: q.search, mode: 'insensitive' } } },
            { providerPaymentId: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: paymentInclude,
      orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
      ...pageArgs(q),
    }),
    prisma.payment.count({ where }),
  ]);
  return { rows: rows.map(serialize), meta: pageMeta(q, total) };
}

async function findPayment(id) {
  const p = await prisma.payment.findFirst({ where: { id, appointment: { deletedAt: null } }, include: paymentInclude });
  if (!p) throw notFound('Payment');
  return p;
}

/** Staff records that the patient paid at the clinic (cash / at the desk). */
export async function markPaidInCash(actor, paymentId, { note }) {
  const p = await findPayment(paymentId);
  if (actor.role === 'CUSTOMER' || !canAccess(actor, p.appointment)) throw forbidden();
  if (p.status === 'PAID') throw conflict('This payment is already marked as paid.', 'ALREADY_PAID');
  if (p.status !== 'PENDING') throw conflict(`A ${p.status.toLowerCase()} payment cannot be marked as paid.`, 'INVALID_STATE');
  if (p.appointment.status === 'CANCELLED') throw conflict('The appointment is cancelled.', 'INVALID_STATE');

  const { count } = await prisma.payment.updateMany({
    where: { id: p.id, status: 'PENDING' },
    data: { status: 'PAID', method: 'CASH', provider: null, paidAt: new Date(), note: note ?? p.note },
  });
  if (!count) throw conflict('This payment was just updated by someone else.', 'STALE');
  return serialize(await findPayment(p.id));
}

/** Creates (or reuses) a Razorpay order for the appointment's open payment. */
export async function createOnlineOrder(actor, appointmentId) {
  const appointment = await prisma.appointment.findFirst({
    where: { id: appointmentId, deletedAt: null },
    include: { payments: { orderBy: { createdAt: 'desc' } } },
  });
  // 404 for foreign appointments so ids cannot be probed.
  if (!appointment || !canAccess(actor, appointment)) throw notFound('Appointment');
  if (!ACTIVE.includes(appointment.status)) throw conflict('This appointment is no longer active.', 'INVALID_STATE');
  if (appointment.payments.some((p) => p.status === 'PAID')) {
    throw conflict('This appointment is already paid.', 'ALREADY_PAID');
  }
  if (!razorpay.razorpayEnabled()) {
    throw new ApiError(503, 'ONLINE_PAYMENTS_DISABLED', 'Online payments are not configured. Please pay at the clinic.');
  }

  const settings = await getSettings();
  let payment = appointment.payments.find((p) => p.status === 'PENDING');
  if (!payment) {
    payment = await prisma.payment.create({
      data: { appointmentId, amount: appointment.price, currency: appointment.currency, method: 'ONLINE', provider: 'razorpay' },
    });
  }

  if (!payment.providerOrderId) {
    const order = await razorpay.createOrder({
      amount: Number(payment.amount),
      currency: payment.currency,
      receipt: appointment.reference,
      notes: { appointmentId: appointment.id, reference: appointment.reference },
    });
    payment = await prisma.payment.update({
      where: { id: payment.id },
      data: { providerOrderId: order.id, method: 'ONLINE', provider: 'razorpay' },
    });
  }

  return {
    paymentId: payment.id,
    orderId: payment.providerOrderId,
    amount: Math.round(Number(payment.amount) * 100),
    currency: payment.currency,
    keyId: env.RAZORPAY_KEY_ID,
    name: settings.businessName,
    description: `Appointment ${appointment.reference}`,
    prefill: { name: appointment.contactName, email: appointment.contactEmail, contact: appointment.contactPhone },
  };
}

/** Confirms an online payment after Razorpay Checkout returns to the browser. */
export async function verifyOnlinePayment(actor, { orderId, paymentId, signature }) {
  const p = await prisma.payment.findUnique({ where: { providerOrderId: orderId }, include: paymentInclude });
  if (!p || p.appointment === null || !canAccess(actor, p.appointment)) throw notFound('Payment');
  if (p.status === 'PAID') return serialize(p); // idempotent

  if (!razorpay.verifySignature({ orderId, paymentId, signature })) {
    throw badRequest('Payment verification failed. If money was debited, please contact the clinic.', undefined, 'INVALID_SIGNATURE');
  }
  await prisma.payment.update({
    where: { id: p.id },
    data: { status: 'PAID', paidAt: new Date(), providerPaymentId: paymentId, method: 'ONLINE', provider: 'razorpay' },
  });
  return serialize(await findPayment(p.id));
}

/**
 * Admin refunds a paid payment (fully or partly).
 * Cash: recorded only. Online: the refund is created at Razorpay first and
 * the payment is marked refunded only if Razorpay accepts it.
 */
export async function refundPayment(paymentId, { amount, note }) {
  const p = await findPayment(paymentId);
  if (p.status !== 'PAID') throw conflict('Only paid payments can be refunded.', 'INVALID_STATE');
  if (p.refundStatus === 'PROCESSED') throw conflict('This payment has already been refunded.', 'ALREADY_REFUNDED');

  const total = Number(p.amount);
  const refundAmount = amount ?? total;
  if (refundAmount <= 0 || refundAmount > total) {
    throw badRequest(`Refund amount must be between 0.01 and ${total.toFixed(2)}.`);
  }

  let providerRefundId = null;
  if (p.method === 'ONLINE') {
    try {
      const refund = await razorpay.createRefund({
        paymentId: p.providerPaymentId,
        amount: refundAmount,
        notes: { reference: p.appointment.reference },
      });
      providerRefundId = refund.id;
    } catch (e) {
      await prisma.payment.update({ where: { id: p.id }, data: { refundStatus: 'FAILED' } });
      throw e;
    }
  }

  await prisma.payment.update({
    where: { id: p.id },
    data: {
      refundStatus: 'PROCESSED',
      refundAmount,
      refundedAt: new Date(),
      providerRefundId,
      status: refundAmount === total ? 'REFUNDED' : 'PAID',
      note: note ?? p.note,
    },
  });
  return serialize(await findPayment(p.id));
}
