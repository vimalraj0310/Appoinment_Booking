import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { conflict, forbidden, notFound } from '../../lib/errors.js';
import { pageArgs, pageMeta } from '../../lib/http.js';
import { dateOnlyFromDb, dateOnlyToDb } from '../../lib/time.js';
import { getRoleId, hashPassword, revokeAllSessions } from '../auth/auth.service.js';

const include = {
  user: {
    select: { id: true, email: true, firstName: true, lastName: true, phone: true, isActive: true, lastLoginAt: true },
  },
};

const serialize = (c) => ({
  id: c.id,
  userId: c.user.id,
  firstName: c.user.firstName,
  lastName: c.user.lastName,
  name: `${c.user.firstName} ${c.user.lastName}`,
  email: c.user.email,
  phone: c.user.phone,
  isActive: c.user.isActive,
  dateOfBirth: dateOnlyFromDb(c.dateOfBirth),
  gender: c.gender,
  bloodGroup: c.bloodGroup,
  address: c.address,
  notes: c.notes,
  lastLoginAt: c.user.lastLoginAt,
  createdAt: c.createdAt,
});

/** Doctors may only see patients they have (or had) an appointment with. */
const scopeFor = (actor) =>
  actor.role === 'EMPLOYEE' ? { appointments: { some: { employeeId: actor.employeeId, deletedAt: null } } } : {};

export async function listCustomers(q, actor) {
  const where = {
    deletedAt: null,
    ...scopeFor(actor),
    ...(q.isActive === undefined ? {} : { user: { isActive: q.isActive } }),
    ...(q.search
      ? {
          OR: [
            { user: { firstName: { contains: q.search, mode: 'insensitive' } } },
            { user: { lastName: { contains: q.search, mode: 'insensitive' } } },
            { user: { email: { contains: q.search, mode: 'insensitive' } } },
            { user: { phone: { contains: q.search } } },
          ],
        }
      : {}),
    ...(q.hasBookings === undefined
      ? {}
      : q.hasBookings
        ? { appointments: { some: { deletedAt: null, ...(actor.role === 'EMPLOYEE' ? { employeeId: actor.employeeId } : {}) } } }
        : { appointments: { none: { deletedAt: null } } }),
  };
  const orderBy =
    q.sortBy === 'createdAt'
      ? { createdAt: q.sortOrder }
      : [{ user: { firstName: q.sortOrder } }, { user: { lastName: q.sortOrder } }];

  const [rows, total] = await Promise.all([
    prisma.customer.findMany({ where, include, orderBy, ...pageArgs(q) }),
    prisma.customer.count({ where }),
  ]);

  // Booking totals for the listed patients in one grouped query.
  const ids = rows.map((r) => r.id);
  const apptScope = actor.role === 'EMPLOYEE' ? { employeeId: actor.employeeId } : {};
  const [counts, last] = await Promise.all([
    prisma.appointment.groupBy({
      by: ['customerId'],
      where: { customerId: { in: ids }, deletedAt: null, ...apptScope },
      _count: { _all: true },
    }),
    prisma.appointment.groupBy({
      by: ['customerId'],
      where: { customerId: { in: ids }, deletedAt: null, status: 'COMPLETED', ...apptScope },
      _max: { startTime: true },
    }),
  ]);
  const countMap = new Map(counts.map((c) => [c.customerId, c._count._all]));
  const lastMap = new Map(last.map((c) => [c.customerId, c._max.startTime]));

  return {
    rows: rows.map((c) => ({
      ...serialize(c),
      // staff notes are for admins only
      notes: actor.role === 'ADMIN' ? c.notes : undefined,
      totalBookings: countMap.get(c.id) ?? 0,
      lastVisitAt: lastMap.get(c.id) ?? null,
    })),
    meta: pageMeta(q, total),
  };
}

export async function getCustomer(id, actor) {
  const c = await prisma.customer.findFirst({ where: { id, deletedAt: null }, include });
  if (!c) throw notFound('Patient');

  const apptScope = actor.role === 'EMPLOYEE' ? { employeeId: actor.employeeId } : {};
  if (actor.role === 'EMPLOYEE') {
    const shared = await prisma.appointment.count({ where: { customerId: id, deletedAt: null, ...apptScope } });
    if (!shared) throw forbidden('You can only view patients who have an appointment with you.');
  }

  const [byStatus, paid, lastVisit] = await Promise.all([
    prisma.appointment.groupBy({
      by: ['status'],
      where: { customerId: id, deletedAt: null, ...apptScope },
      _count: { _all: true },
    }),
    actor.role === 'ADMIN'
      ? prisma.payment.aggregate({
          where: { status: 'PAID', appointment: { customerId: id, deletedAt: null } },
          _sum: { amount: true },
        })
      : null,
    prisma.appointment.findFirst({
      where: { customerId: id, deletedAt: null, status: 'COMPLETED', ...apptScope },
      orderBy: { startTime: 'desc' },
      select: { startTime: true },
    }),
  ]);
  const count = (s) => byStatus.find((b) => b.status === s)?._count._all ?? 0;

  return {
    ...serialize(c),
    notes: actor.role === 'ADMIN' ? c.notes : undefined,
    stats: {
      totalBookings: byStatus.reduce((n, b) => n + b._count._all, 0),
      pending: count('PENDING'),
      confirmed: count('CONFIRMED'),
      completed: count('COMPLETED'),
      cancelled: count('CANCELLED'),
      noShow: count('NO_SHOW'),
      totalSpent: paid ? Number(paid._sum.amount ?? 0) : undefined,
      lastVisitAt: lastVisit?.startTime ?? null,
    },
  };
}

/** Admin registers a patient (e.g. a walk-in). */
export async function createCustomer(data) {
  const email = data.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict('An account with this e-mail address already exists.', 'EMAIL_TAKEN');
  }
  // Without a temporary password the account gets an unusable one and the
  // patient sets their own through "Forgot password".
  const unusablePassword = data.password || crypto.randomBytes(32).toString('hex');
  const c = await prisma.customer.create({
    data: {
      dateOfBirth: data.dateOfBirth ? dateOnlyToDb(data.dateOfBirth) : null,
      gender: data.gender ?? null,
      bloodGroup: data.bloodGroup ?? null,
      address: data.address,
      notes: data.notes,
      user: {
        create: {
          email,
          passwordHash: await hashPassword(unusablePassword),
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone,
          roleId: await getRoleId('CUSTOMER'),
        },
      },
    },
    include,
  });
  return serialize(c);
}

export async function updateCustomer(id, data) {
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null }, include });
  if (!existing) throw notFound('Patient');
  const email = data.email.toLowerCase();
  if (email !== existing.user.email && (await prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
    throw conflict('An account with this e-mail address already exists.', 'EMAIL_TAKEN');
  }
  const c = await prisma.customer.update({
    where: { id },
    data: {
      dateOfBirth: data.dateOfBirth ? dateOnlyToDb(data.dateOfBirth) : null,
      gender: data.gender ?? null,
      bloodGroup: data.bloodGroup ?? null,
      address: data.address,
      notes: data.notes,
      user: { update: { email, firstName: data.firstName, lastName: data.lastName, phone: data.phone } },
    },
    include,
  });
  return serialize(c);
}

export async function setCustomerActive(id, isActive) {
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Patient');
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: existing.userId }, data: { isActive } });
    if (!isActive) await revokeAllSessions(existing.userId, tx);
  });
  const c = await prisma.customer.findUnique({ where: { id }, include });
  return serialize(c);
}
