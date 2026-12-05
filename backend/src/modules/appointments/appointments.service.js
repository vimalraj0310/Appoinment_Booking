import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { ApiError, badRequest, conflict, forbidden, notFound, unprocessable } from '../../lib/errors.js';
import { pageArgs, pageMeta } from '../../lib/http.js';
import { dayBounds, formatDateTime, localDate, toMinutes, toWallClock, zonedToUtc } from '../../lib/time.js';
import { overlapError } from '../../middleware/error.js';
import { ACTIVE_STATUSES, loadContext, slotsForDate } from '../availability/availability.service.js';
import { getSettings } from '../settings/settings.service.js';
import { notifyAppointment } from '../notifications/notifications.service.js';

const SLOT_TAKEN = 'This time slot is no longer available. Please choose another slot.';

const include = {
  service: { select: { id: true, name: true, category: { select: { id: true, name: true } } } },
  employee: { select: { id: true, title: true, user: { select: { firstName: true, lastName: true } } } },
  customer: { select: { id: true, user: { select: { firstName: true, lastName: true, email: true, phone: true } } } },
  payments: { orderBy: { createdAt: 'desc' } },
};

const detailInclude = {
  ...include,
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    include: { changedBy: { select: { firstName: true, lastName: true, role: { select: { name: true } } } } },
  },
};

/* ------------------------------ permissions ------------------------------ */

const isStaffOf = (actor, a) => actor.role === 'ADMIN' || (actor.role === 'EMPLOYEE' && actor.employeeId === a.employeeId);
const isOwner = (actor, a) => actor.role === 'CUSTOMER' && actor.customerId === a.customerId;

/** What the given user may do with this appointment right now. */
export function permissionsFor(actor, a, settings, now = new Date()) {
  const active = ACTIVE_STATUSES.includes(a.status);
  const started = a.startTime <= now;
  const insideWindow = a.startTime.getTime() - now.getTime() >= settings.cancellationWindowHours * 3_600_000;
  const admin = actor.role === 'ADMIN';
  const staff = isStaffOf(actor, a);
  const ownerMayChange = isOwner(actor, a) && active && insideWindow;
  return {
    canConfirm: staff && a.status === 'PENDING',
    canComplete: staff && a.status === 'CONFIRMED' && started,
    canMarkNoShow: staff && a.status === 'CONFIRMED' && started,
    canCancel: (admin && active) || ownerMayChange,
    canReschedule: (admin && active) || ownerMayChange,
    canEditInternalNotes: staff,
    canRecordPayment: staff,
    canDelete: admin && !active,
  };
}

/** The payment that best represents the appointment's payment state. */
const currentPayment = (payments = []) =>
  payments.find((p) => p.status === 'PAID' || p.status === 'REFUNDED') ?? payments[0] ?? null;

export const serializePayment = (p) => ({
  id: p.id,
  amount: Number(p.amount),
  currency: p.currency,
  method: p.method,
  status: p.status,
  provider: p.provider,
  providerOrderId: p.providerOrderId,
  providerPaymentId: p.providerPaymentId,
  refundStatus: p.refundStatus,
  refundAmount: p.refundAmount === null ? null : Number(p.refundAmount),
  refundedAt: p.refundedAt,
  paidAt: p.paidAt,
  note: p.note,
  createdAt: p.createdAt,
});

export function serializeAppointment(a, actor, settings) {
  const staff = actor.role !== 'CUSTOMER';
  const payment = currentPayment(a.payments);
  return {
    id: a.id,
    reference: a.reference,
    status: a.status,
    startTime: a.startTime,
    endTime: a.endTime,
    durationMinutes: a.durationMinutes,
    bufferMinutes: a.bufferMinutes,
    price: Number(a.price),
    currency: a.currency,
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    contactEmail: a.contactEmail,
    customerNotes: a.customerNotes,
    // internal notes never leave the staff side
    ...(staff ? { internalNotes: a.internalNotes } : {}),
    cancelReason: a.cancelReason,
    cancelledAt: a.cancelledAt,
    createdAt: a.createdAt,
    service: { id: a.service.id, name: a.service.name, category: a.service.category?.name ?? null },
    employee: {
      id: a.employee.id,
      name: `${a.employee.user.firstName} ${a.employee.user.lastName}`,
      title: a.employee.title,
    },
    customer: {
      id: a.customer.id,
      name: `${a.customer.user.firstName} ${a.customer.user.lastName}`,
      email: a.customer.user.email,
      phone: a.customer.user.phone,
    },
    payment: payment ? serializePayment(payment) : null,
    permissions: permissionsFor(actor, a, settings),
    ...(a.statusHistory
      ? {
          statusHistory: a.statusHistory.map((h) => ({
            id: h.id,
            fromStatus: h.fromStatus,
            toStatus: h.toStatus,
            note: h.note,
            createdAt: h.createdAt,
            changedBy: h.changedBy
              ? { name: `${h.changedBy.firstName} ${h.changedBy.lastName}`, role: h.changedBy.role.name }
              : null,
          })),
          payments: a.payments.map(serializePayment),
        }
      : {}),
  };
}

/** Row-level access: everyone only ever sees their own appointments. */
const scopeFor = (actor) => {
  if (actor.role === 'ADMIN') return {};
  if (actor.role === 'EMPLOYEE') return { employeeId: actor.employeeId ?? '00000000-0000-0000-0000-000000000000' };
  return { customerId: actor.customerId ?? '00000000-0000-0000-0000-000000000000' };
};

async function findVisible(actor, id, inc = include) {
  const a = await prisma.appointment.findFirst({ where: { id, deletedAt: null, ...scopeFor(actor) }, include: inc });
  // 404 (not 403) so that ids of other people's appointments are not confirmed.
  if (!a) throw notFound('Appointment');
  return a;
}

/* --------------------------------- reads --------------------------------- */

export async function listAppointments(actor, q) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const now = new Date();
  const time = {};
  if (q.from) time.gte = dayBounds(q.from, tz).start;
  if (q.to) time.lt = dayBounds(q.to, tz).end;
  if (q.scope === 'upcoming') time.gte = time.gte && time.gte > now ? time.gte : now;
  if (q.scope === 'past') time.lt = time.lt && time.lt < now ? time.lt : now;

  const where = {
    deletedAt: null,
    ...scopeFor(actor),
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.scope === 'upcoming' && !q.status?.length ? { status: { in: ACTIVE_STATUSES } } : {}),
    ...(actor.role === 'ADMIN' && q.employeeId ? { employeeId: q.employeeId } : {}),
    ...(actor.role !== 'CUSTOMER' && q.customerId ? { customerId: q.customerId } : {}),
    ...(q.serviceId ? { serviceId: q.serviceId } : {}),
    ...(Object.keys(time).length ? { startTime: time } : {}),
    ...(q.search
      ? {
          OR: [
            { reference: { contains: q.search, mode: 'insensitive' } },
            { contactName: { contains: q.search, mode: 'insensitive' } },
            { contactPhone: { contains: q.search } },
            { service: { name: { contains: q.search, mode: 'insensitive' } } },
            { customer: { user: { firstName: { contains: q.search, mode: 'insensitive' } } } },
            { customer: { user: { lastName: { contains: q.search, mode: 'insensitive' } } } },
            { employee: { user: { firstName: { contains: q.search, mode: 'insensitive' } } } },
            { employee: { user: { lastName: { contains: q.search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.appointment.findMany({
      where,
      include,
      orderBy: [{ [q.sortBy]: q.sortOrder }, { id: 'asc' }],
      ...pageArgs(q),
    }),
    prisma.appointment.count({ where }),
  ]);
  return { rows: rows.map((a) => serializeAppointment(a, actor, settings)), meta: pageMeta(q, total) };
}

export async function getAppointment(actor, id) {
  const [a, settings] = await Promise.all([findVisible(actor, id, detailInclude), getSettings()]);
  return serializeAppointment(a, actor, settings);
}

/** Lightweight events for the calendar. Times are business-zone wall clock. */
export async function calendarEvents(actor, q) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const rows = await prisma.appointment.findMany({
    where: {
      deletedAt: null,
      ...scopeFor(actor),
      startTime: { gte: dayBounds(q.from, tz).start, lt: dayBounds(q.to, tz).end },
      ...(actor.role === 'ADMIN' && q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.serviceId ? { serviceId: q.serviceId } : {}),
      ...(q.status?.length ? { status: { in: q.status } } : {}),
    },
    select: {
      id: true,
      reference: true,
      status: true,
      startTime: true,
      endTime: true,
      contactName: true,
      employeeId: true,
      serviceId: true,
      service: { select: { name: true } },
      employee: { select: { user: { select: { firstName: true, lastName: true } } } },
    },
    orderBy: { startTime: 'asc' },
    take: 3000,
  });
  return {
    timezone: tz,
    now: toWallClock(new Date(), tz),
    events: rows.map((a) => ({
      id: a.id,
      reference: a.reference,
      status: a.status,
      start: toWallClock(a.startTime, tz),
      end: toWallClock(a.endTime, tz),
      patientName: a.contactName,
      serviceId: a.serviceId,
      serviceName: a.service.name,
      employeeId: a.employeeId,
      employeeName: `${a.employee.user.firstName} ${a.employee.user.lastName}`,
    })),
  };
}

/* -------------------------------- booking -------------------------------- */

const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
function generateReference(date) {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (const b of bytes) suffix += REF_ALPHABET[b % REF_ALPHABET.length];
  return `APT-${date.replaceAll('-', '').slice(2)}-${suffix}`;
}

/** Serialises all bookings for one doctor / one patient within a transaction. */
const lock = (tx, key) => tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;

async function assertCustomerFree(tx, customerId, start, end, excludeId) {
  const clash = await tx.appointment.findFirst({
    where: {
      customerId,
      deletedAt: null,
      status: { in: ACTIVE_STATUSES },
      startTime: { lt: end },
      endTime: { gt: start },
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { reference: true },
  });
  if (clash) {
    throw conflict(
      `There is already an appointment (${clash.reference}) that overlaps with this time.`,
      'CUSTOMER_OVERLAP',
    );
  }
}

/**
 * The authoritative availability check. Runs inside the booking transaction
 * after the doctor's lock is held, so no other booking for this doctor can
 * slip in between the check and the insert.
 */
async function assertSlotFree(tx, { serviceId, employeeId, date, time, staff, excludeAppointmentId }) {
  const ctx = await loadContext({
    serviceId,
    employeeId,
    from: date,
    to: date,
    excludeAppointmentId,
    allowInactive: Boolean(excludeAppointmentId) && staff,
    db: tx,
  });
  const slot = slotsForDate(ctx, date, { staff }).find((s) => s.time === time);
  if (!slot || !slot.employeeIds.includes(employeeId)) throw conflict(SLOT_TAKEN, 'SLOT_UNAVAILABLE');
  return ctx;
}

const runTx = (fn) => prisma.$transaction(fn, { maxWait: 10_000, timeout: 20_000 });

/** Converts low-level errors of a booking transaction into API errors. */
function translateBookingError(e) {
  if (e instanceof ApiError) return e;
  const overlap = overlapError(e);
  if (overlap) return overlap;
  return e;
}

export async function createAppointment(actor, input) {
  // 1. Who is the patient?
  let customerId;
  if (actor.role === 'CUSTOMER') {
    customerId = actor.customerId;
  } else if (actor.role === 'ADMIN') {
    if (!input.customerId) throw badRequest('Select a patient for this appointment.');
    const c = await prisma.customer.findFirst({
      where: { id: input.customerId, deletedAt: null },
      select: { id: true, user: { select: { isActive: true } } },
    });
    if (!c) throw badRequest('Selected patient does not exist.');
    if (!c.user.isActive) throw unprocessable('This patient account is deactivated.');
    customerId = c.id;
  } else {
    throw forbidden('Only patients and administrators can create appointments.');
  }
  const staff = actor.role === 'ADMIN';

  // 2. First availability check (outside the transaction) – also resolves
  //    "any available doctor" to concrete candidates.
  const ctx = await loadContext({
    serviceId: input.serviceId,
    employeeId: input.employeeId ?? null,
    from: input.date,
    to: input.date,
  });
  const slot = slotsForDate(ctx, input.date, { staff }).find((s) => s.time === input.time);
  if (!slot) throw conflict(SLOT_TAKEN, 'SLOT_UNAVAILABLE');

  // Least busy doctor first when the patient chose "any available doctor".
  const load = new Map(ctx.employees.map((e) => [e.id, e.busy.length]));
  const candidates = [...slot.employeeIds].sort((a, b) => load.get(a) - load.get(b));

  const { settings, tz, service } = ctx;
  const start = zonedToUtc(input.date, toMinutes(input.time), tz);
  const end = new Date(start.getTime() + service.durationMinutes * 60_000);
  const blockedUntil = new Date(end.getTime() + service.bufferMinutes * 60_000);
  const status = staff || settings.autoConfirmBookings ? 'CONFIRMED' : 'PENDING';
  const free = Number(service.price) === 0;

  // 3. Book inside a transaction. Try the next candidate doctor if someone
  //    else took the slot in the meantime.
  let lastError;
  for (const employeeId of candidates) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const appointment = await runTx(async (tx) => {
          await lock(tx, `employee:${employeeId}`);
          await lock(tx, `customer:${customerId}`);
          await assertSlotFree(tx, { serviceId: service.id, employeeId, date: input.date, time: input.time, staff });
          await assertCustomerFree(tx, customerId, start, end);

          return tx.appointment.create({
            data: {
              reference: generateReference(input.date),
              customerId,
              employeeId,
              serviceId: service.id,
              startTime: start,
              endTime: end,
              blockedUntil,
              status,
              durationMinutes: service.durationMinutes,
              bufferMinutes: service.bufferMinutes,
              price: service.price,
              currency: settings.currency,
              contactName: input.contactName,
              contactPhone: input.contactPhone,
              contactEmail: input.contactEmail,
              customerNotes: input.customerNotes,
              statusHistory: {
                create: {
                  fromStatus: null,
                  toStatus: status,
                  changedById: actor.id,
                  note: staff ? 'Booked by the clinic' : 'Booked online by the patient',
                },
              },
              payments: {
                create: {
                  amount: service.price,
                  currency: settings.currency,
                  method: free ? 'CASH' : input.paymentMethod,
                  provider: !free && input.paymentMethod === 'ONLINE' ? 'razorpay' : null,
                  status: free ? 'PAID' : 'PENDING',
                  paidAt: free ? new Date() : null,
                  note: free ? 'No charge' : null,
                },
              },
            },
            include,
          });
        });

        await notifyAppointment(appointment.id, 'BOOKING_CONFIRMATION');
        return serializeAppointment(appointment, actor, settings);
      } catch (raw) {
        const e = translateBookingError(raw);
        lastError = e;
        // Reference collision (unique constraint): generate a new one and retry.
        const refCollision =
          raw instanceof Prisma.PrismaClientKnownRequestError &&
          raw.code === 'P2002' &&
          String(raw.meta?.target ?? '').includes('reference');
        if (refCollision) continue;
        // Slot taken for this doctor: move on to the next candidate.
        if (e instanceof ApiError && e.code === 'SLOT_UNAVAILABLE' && !/patient already/.test(e.message)) break;
        throw e;
      }
    }
  }
  throw lastError ?? conflict(SLOT_TAKEN, 'SLOT_UNAVAILABLE');
}

/* ------------------------------ status changes ------------------------------ */

const TRANSITIONS = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'NO_SHOW', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

const PERMISSION_FOR = {
  CONFIRMED: 'canConfirm',
  COMPLETED: 'canComplete',
  NO_SHOW: 'canMarkNoShow',
  CANCELLED: 'canCancel',
};

const label = (s) => s.replace('_', '-').toLowerCase();

export async function changeStatus(actor, id, { status, note }) {
  const [a, settings] = await Promise.all([findVisible(actor, id), getSettings()]);

  if (a.status === status) throw conflict(`This appointment is already ${label(status)}.`, 'INVALID_TRANSITION');
  if (!TRANSITIONS[a.status].includes(status)) {
    throw conflict(`A ${label(a.status)} appointment cannot be changed to ${label(status)}.`, 'INVALID_TRANSITION');
  }

  const perms = permissionsFor(actor, a, settings);
  if (!perms[PERMISSION_FOR[status]]) {
    if (status === 'CANCELLED' && isOwner(actor, a)) {
      throw forbidden(
        `Appointments can only be cancelled online up to ${settings.cancellationWindowHours} hours before the start time. Please contact the clinic.`,
        'CANCELLATION_WINDOW_PASSED',
      );
    }
    if ((status === 'COMPLETED' || status === 'NO_SHOW') && isStaffOf(actor, a)) {
      throw unprocessable(`An appointment can only be marked ${label(status)} after its start time.`, 'TOO_EARLY');
    }
    throw forbidden();
  }

  await runTx(async (tx) => {
    // Guard against two people changing the status at the same moment.
    const { count } = await tx.appointment.updateMany({
      where: { id, status: a.status },
      data: {
        status,
        ...(status === 'CANCELLED' ? { cancelledAt: new Date(), cancelReason: note ?? null } : {}),
      },
    });
    if (count === 0) throw conflict('This appointment was just updated by someone else. Please reload.', 'STALE');

    await tx.appointmentStatusHistory.create({
      data: { appointmentId: id, fromStatus: a.status, toStatus: status, changedById: actor.id, note: note ?? null },
    });

    if (status === 'CANCELLED') {
      // Unpaid: nothing to collect any more. Paid: a refund is now due.
      await tx.payment.updateMany({ where: { appointmentId: id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      await tx.payment.updateMany({
        where: { appointmentId: id, status: 'PAID', refundStatus: 'NONE', amount: { gt: 0 } },
        data: { refundStatus: 'REQUESTED' },
      });
    }
  });

  if (status === 'CONFIRMED') await notifyAppointment(id, 'APPOINTMENT_CONFIRMED');
  if (status === 'CANCELLED') await notifyAppointment(id, 'CANCELLATION');
  return getAppointment(actor, id);
}

/* -------------------------------- reschedule -------------------------------- */

export async function rescheduleAppointment(actor, id, { date, time, employeeId }) {
  const [a, settings] = await Promise.all([findVisible(actor, id), getSettings()]);
  const perms = permissionsFor(actor, a, settings);
  if (!perms.canReschedule) {
    if (!ACTIVE_STATUSES.includes(a.status)) {
      throw conflict(`A ${label(a.status)} appointment cannot be rescheduled.`, 'INVALID_TRANSITION');
    }
    if (isOwner(actor, a)) {
      throw forbidden(
        `Appointments can only be rescheduled online up to ${settings.cancellationWindowHours} hours before the start time. Please contact the clinic.`,
        'CANCELLATION_WINDOW_PASSED',
      );
    }
    throw forbidden();
  }

  const staff = actor.role === 'ADMIN';
  const tz = settings.timezone;
  const newEmployeeId = employeeId ?? a.employeeId;
  const start = zonedToUtc(date, toMinutes(time), tz);
  if (start.getTime() === a.startTime.getTime() && newEmployeeId === a.employeeId) {
    throw badRequest('Choose a different date or time to reschedule.');
  }
  const end = new Date(start.getTime() + a.durationMinutes * 60_000);
  const blockedUntil = new Date(end.getTime() + a.bufferMinutes * 60_000);

  try {
    await runTx(async (tx) => {
      // Lock both doctors in a stable order when the doctor changes.
      for (const key of [...new Set([a.employeeId, newEmployeeId])].sort()) await lock(tx, `employee:${key}`);
      await lock(tx, `customer:${a.customerId}`);

      const fresh = await tx.appointment.findUnique({ where: { id }, select: { status: true, startTime: true } });
      if (!ACTIVE_STATUSES.includes(fresh.status) || fresh.startTime.getTime() !== a.startTime.getTime()) {
        throw conflict('This appointment was just updated by someone else. Please reload.', 'STALE');
      }

      await assertSlotFree(tx, {
        serviceId: a.serviceId,
        employeeId: newEmployeeId,
        date,
        time,
        staff,
        excludeAppointmentId: id,
      });
      await assertCustomerFree(tx, a.customerId, start, end, id);

      await tx.appointment.update({
        where: { id },
        data: { employeeId: newEmployeeId, startTime: start, endTime: end, blockedUntil, reminderSentAt: null },
      });
      await tx.appointmentStatusHistory.create({
        data: {
          appointmentId: id,
          fromStatus: a.status,
          toStatus: a.status,
          changedById: actor.id,
          note: `Rescheduled from ${formatDateTime(a.startTime, tz)} to ${formatDateTime(start, tz)}${
            newEmployeeId !== a.employeeId ? ' (doctor changed)' : ''
          }`,
        },
      });
    });
  } catch (e) {
    throw translateBookingError(e);
  }

  await notifyAppointment(id, 'RESCHEDULE');
  return getAppointment(actor, id);
}

/* ---------------------------------- notes ---------------------------------- */

export async function updateNotes(actor, id, { internalNotes, customerNotes }) {
  const a = await findVisible(actor, id);
  const data = {};
  if (internalNotes !== undefined) {
    if (!isStaffOf(actor, a)) throw forbidden('Only clinic staff can edit internal notes.');
    data.internalNotes = internalNotes;
  }
  if (customerNotes !== undefined) {
    if (actor.role === 'EMPLOYEE') throw forbidden();
    if (isOwner(actor, a) && !ACTIVE_STATUSES.includes(a.status)) {
      throw conflict('Notes can only be changed while the appointment is active.', 'INVALID_TRANSITION');
    }
    data.customerNotes = customerNotes;
  }
  if (Object.keys(data).length) await prisma.appointment.update({ where: { id }, data });
  return getAppointment(actor, id);
}

/* ---------------------------------- delete ---------------------------------- */

/** Admin-only soft delete of a finished / cancelled appointment record. */
export async function deleteAppointment(actor, id) {
  const a = await findVisible(actor, id);
  if (ACTIVE_STATUSES.includes(a.status)) {
    throw conflict('Cancel this appointment before deleting it.', 'APPOINTMENT_ACTIVE');
  }
  await prisma.appointment.update({ where: { id }, data: { deletedAt: new Date() } });
}

export const __test = { generateReference, localDate };
