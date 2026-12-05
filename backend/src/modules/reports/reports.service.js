import { DateTime } from 'luxon';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { badRequest } from '../../lib/errors.js';
import { pageMeta } from '../../lib/http.js';
import { addDays, dayBounds, localDate } from '../../lib/time.js';
import { getSettings } from '../settings/settings.service.js';

const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];
const MAX_ROWS = 50_000; // safety cap for one report

const round2 = (n) => Math.round(n * 100) / 100;
const pct = (part, whole) => (whole ? round2((part / whole) * 100) : 0);

/** Resolves the date range (defaults: last 30 days) into UTC bounds. */
async function resolveRange(q) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const today = localDate(new Date(), tz);
  const to = q.to ?? today;
  const from = q.from ?? addDays(to, -29);
  if (to < from) throw badRequest('"to" must not be before "from".');
  if (addDays(from, 731) < to) throw badRequest('Date range is too large (maximum 2 years).');
  return { settings, tz, from, to, start: dayBounds(from, tz).start, end: dayBounds(to, tz).end };
}

const periodKey = (date, tz, groupBy) => {
  const dt = DateTime.fromJSDate(date, { zone: tz });
  if (groupBy === 'month') return dt.toFormat('yyyy-LL');
  if (groupBy === 'week') return dt.startOf('week').toISODate(); // Monday
  return dt.toISODate();
};

/** Every period between from and to, so charts have no gaps. */
function periodsBetween(from, to, tz, groupBy) {
  const keys = [];
  const unit = groupBy === 'month' ? 'month' : groupBy === 'week' ? 'week' : 'day';
  let cursor = DateTime.fromISO(from, { zone: tz }).startOf(unit);
  const last = DateTime.fromISO(to, { zone: tz });
  while (cursor <= last) {
    keys.push(groupBy === 'month' ? cursor.toFormat('yyyy-LL') : cursor.toISODate());
    cursor = cursor.plus({ [`${unit}s`]: 1 });
  }
  return keys;
}

const paginate = (rows, q) =>
  q.all ? rows : rows.slice((q.page - 1) * q.pageSize, (q.page - 1) * q.pageSize + q.pageSize);

const fmtDate = (d, tz) => (d ? DateTime.fromJSDate(d, { zone: tz }).toFormat('yyyy-LL-dd') : '');
const fmtTime = (d, tz) => (d ? DateTime.fromJSDate(d, { zone: tz }).toFormat('HH:mm') : '');
const fullName = (u) => `${u.firstName} ${u.lastName}`;

const paymentState = (payments) => {
  const p = payments.find((x) => x.status === 'PAID' || x.status === 'REFUNDED') ?? payments[0];
  return p ? p.status : 'NONE';
};

/* --------------------------- appointments report --------------------------- */

function appointmentWhere(q, range, extra = {}) {
  return {
    deletedAt: null,
    startTime: { gte: range.start, lt: range.end },
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.employeeId ? { employeeId: q.employeeId } : {}),
    ...(q.serviceId ? { serviceId: q.serviceId } : {}),
    ...(q.search
      ? {
          OR: [
            { reference: { contains: q.search, mode: 'insensitive' } },
            { contactName: { contains: q.search, mode: 'insensitive' } },
            { service: { name: { contains: q.search, mode: 'insensitive' } } },
            { employee: { user: { firstName: { contains: q.search, mode: 'insensitive' } } } },
            { employee: { user: { lastName: { contains: q.search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
    ...extra,
  };
}

const rowInclude = {
  service: { select: { name: true } },
  employee: { select: { user: { select: { firstName: true, lastName: true } } } },
  payments: { select: { status: true }, orderBy: { createdAt: 'desc' } },
  statusHistory: {
    where: { toStatus: 'CANCELLED' },
    select: { changedBy: { select: { firstName: true, lastName: true, role: { select: { name: true } } } } },
    take: 1,
  },
};

const flatRow = (a, tz) => {
  const cancelledBy = a.statusHistory?.[0]?.changedBy;
  return {
    id: a.id,
    reference: a.reference,
    date: fmtDate(a.startTime, tz),
    time: fmtTime(a.startTime, tz),
    patient: a.contactName,
    doctor: fullName(a.employee.user),
    service: a.service.name,
    status: a.status,
    price: Number(a.price),
    paymentStatus: paymentState(a.payments),
    cancelReason: a.cancelReason ?? '',
    cancelledOn: fmtDate(a.cancelledAt, tz),
    cancelledBy: cancelledBy ? `${fullName(cancelledBy)} (${cancelledBy.role.name.toLowerCase()})` : '',
  };
};

/** Daily / weekly / monthly appointment counts plus the matching bookings. */
export async function appointmentsReport(q, extraWhere = {}) {
  const range = await resolveRange(q);
  const { tz } = range;
  const where = appointmentWhere(q, range, extraWhere);

  const [light, total, rows] = await Promise.all([
    prisma.appointment.findMany({ where, select: { startTime: true, status: true, price: true }, take: MAX_ROWS }),
    prisma.appointment.count({ where }),
    prisma.appointment.findMany({
      where,
      include: rowInclude,
      orderBy: [{ startTime: q.sortOrder }, { id: 'asc' }],
      ...(q.all ? { take: MAX_ROWS } : { skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    }),
  ]);

  const blank = () => ({ total: 0, PENDING: 0, CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0, value: 0 });
  const buckets = new Map(periodsBetween(range.from, range.to, tz, q.groupBy).map((k) => [k, blank()]));
  const summary = blank();
  for (const a of light) {
    const key = periodKey(a.startTime, tz, q.groupBy);
    const b = buckets.get(key) ?? buckets.set(key, blank()).get(key);
    for (const target of [b, summary]) {
      target.total += 1;
      target[a.status] += 1;
      if (a.status !== 'CANCELLED') target.value += Number(a.price);
    }
  }

  return {
    range: { from: range.from, to: range.to, timezone: tz, groupBy: q.groupBy },
    summary: {
      total: summary.total,
      byStatus: Object.fromEntries(STATUSES.map((s) => [s, summary[s]])),
      bookedValue: round2(summary.value),
      cancellationRate: pct(summary.CANCELLED, summary.total),
      noShowRate: pct(summary.NO_SHOW, summary.total),
    },
    series: [...buckets.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, b]) => ({
        period,
        total: b.total,
        pending: b.PENDING,
        confirmed: b.CONFIRMED,
        completed: b.COMPLETED,
        cancelled: b.CANCELLED,
        noShow: b.NO_SHOW,
      })),
    rows: rows.map((a) => flatRow(a, tz)),
    meta: pageMeta(q, total),
  };
}

export const cancellationsReport = (q) => appointmentsReport({ ...q, status: ['CANCELLED'] });

/* ----------------------- doctor-wise / service-wise ----------------------- */

async function groupedReport(q, { key, entities }) {
  const range = await resolveRange(q);
  const where = { deletedAt: null, startTime: { gte: range.start, lt: range.end } };

  const [byStatus, paid] = await Promise.all([
    prisma.appointment.groupBy({ by: [key, 'status'], where, _count: { _all: true } }),
    // net revenue = paid amount minus processed refunds, per doctor / service
    prisma.payment.findMany({
      where: { paidAt: { not: null }, status: { in: ['PAID', 'REFUNDED'] }, appointment: where },
      select: { amount: true, refundAmount: true, refundStatus: true, appointment: { select: { [key]: true } } },
      take: MAX_ROWS,
    }),
  ]);

  const stats = new Map();
  const get = (id) => {
    if (!stats.has(id)) stats.set(id, { total: 0, PENDING: 0, CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0, revenue: 0 });
    return stats.get(id);
  };
  for (const g of byStatus) {
    const s = get(g[key]);
    s.total += g._count._all;
    s[g.status] += g._count._all;
  }
  for (const p of paid) {
    const refund = p.refundStatus === 'PROCESSED' ? Number(p.refundAmount ?? 0) : 0;
    get(p.appointment[key]).revenue += Number(p.amount) - refund;
  }

  const search = q.search?.toLowerCase();
  let rows = entities
    .filter((e) => !search || e.name.toLowerCase().includes(search) || (e.subtitle ?? '').toLowerCase().includes(search))
    .map((e) => {
      const s = stats.get(e.id) ?? get(e.id);
      return {
        id: e.id,
        name: e.name,
        subtitle: e.subtitle ?? '',
        total: s.total,
        upcoming: s.PENDING + s.CONFIRMED,
        completed: s.COMPLETED,
        cancelled: s.CANCELLED,
        noShow: s.NO_SHOW,
        completionRate: pct(s.COMPLETED, s.total),
        revenue: round2(s.revenue),
      };
    });

  const dir = q.sortOrder === 'asc' ? 1 : -1;
  rows.sort((a, b) =>
    q.sortBy === 'name' ? dir * a.name.localeCompare(b.name) : dir * (a[q.sortBy] - b[q.sortBy]) || a.name.localeCompare(b.name),
  );

  const totals = rows.reduce(
    (t, r) => ({
      total: t.total + r.total,
      completed: t.completed + r.completed,
      cancelled: t.cancelled + r.cancelled,
      noShow: t.noShow + r.noShow,
      revenue: round2(t.revenue + r.revenue),
    }),
    { total: 0, completed: 0, cancelled: 0, noShow: 0, revenue: 0 },
  );

  return {
    range: { from: range.from, to: range.to, timezone: range.tz },
    summary: totals,
    // chart: top 10 by bookings
    series: [...rows].sort((a, b) => b.total - a.total).slice(0, 10).map((r) => ({ name: r.name, total: r.total, completed: r.completed, cancelled: r.cancelled, revenue: r.revenue })),
    rows: paginate(rows, q),
    meta: pageMeta(q, rows.length),
  };
}

export async function employeesReport(q) {
  const employees = await prisma.employee.findMany({
    where: { deletedAt: null },
    select: { id: true, title: true, user: { select: { firstName: true, lastName: true } } },
  });
  return groupedReport(q, {
    key: 'employeeId',
    entities: employees.map((e) => ({ id: e.id, name: fullName(e.user), subtitle: e.title })),
  });
}

export async function servicesReport(q) {
  const services = await prisma.service.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, category: { select: { name: true } } },
  });
  return groupedReport(q, {
    key: 'serviceId',
    entities: services.map((s) => ({ id: s.id, name: s.name, subtitle: s.category?.name })),
  });
}

/* ------------------------------ revenue report ------------------------------ */

/**
 * Revenue is counted on the day the money was received (paidAt).
 *   gross   = payments received
 *   refunds = processed refunds on those payments
 *   net     = gross - refunds
 */
export async function revenueReport(q) {
  const range = await resolveRange(q);
  const { tz } = range;
  const where = {
    paidAt: { gte: range.start, lt: range.end },
    status: { in: ['PAID', 'REFUNDED'] },
    appointment: {
      deletedAt: null,
      ...(q.employeeId ? { employeeId: q.employeeId } : {}),
      ...(q.serviceId ? { serviceId: q.serviceId } : {}),
    },
    ...(q.method ? { method: q.method } : {}),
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

  const [light, total, rows, outstanding] = await Promise.all([
    prisma.payment.findMany({
      where,
      select: { paidAt: true, amount: true, method: true, refundAmount: true, refundStatus: true },
      take: MAX_ROWS,
    }),
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      include: {
        appointment: {
          select: {
            reference: true,
            contactName: true,
            service: { select: { name: true } },
            employee: { select: { user: { select: { firstName: true, lastName: true } } } },
          },
        },
      },
      orderBy: [{ paidAt: q.sortOrder }, { id: 'asc' }],
      ...(q.all ? { take: MAX_ROWS } : { skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    }),
    // still to be collected for active / completed appointments in the range
    prisma.payment.aggregate({
      where: {
        status: 'PENDING',
        appointment: { deletedAt: null, status: { in: ['PENDING', 'CONFIRMED', 'COMPLETED'] }, startTime: { gte: range.start, lt: range.end } },
      },
      _sum: { amount: true },
    }),
  ]);

  const blank = () => ({ gross: 0, refunds: 0, count: 0 });
  const buckets = new Map(periodsBetween(range.from, range.to, tz, q.groupBy).map((k) => [k, blank()]));
  const sum = { ...blank(), CASH: 0, ONLINE: 0 };
  for (const p of light) {
    const key = periodKey(p.paidAt, tz, q.groupBy);
    const b = buckets.get(key) ?? buckets.set(key, blank()).get(key);
    const amount = Number(p.amount);
    const refund = p.refundStatus === 'PROCESSED' ? Number(p.refundAmount ?? 0) : 0;
    for (const target of [b, sum]) {
      target.gross += amount;
      target.refunds += refund;
      target.count += 1;
    }
    sum[p.method] += amount - refund;
  }

  return {
    range: { from: range.from, to: range.to, timezone: tz, groupBy: q.groupBy },
    currency: range.settings.currency,
    summary: {
      gross: round2(sum.gross),
      refunds: round2(sum.refunds),
      net: round2(sum.gross - sum.refunds),
      transactions: sum.count,
      byMethod: { CASH: round2(sum.CASH), ONLINE: round2(sum.ONLINE) },
      outstanding: round2(Number(outstanding._sum.amount ?? 0)),
    },
    series: [...buckets.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([period, b]) => ({
        period,
        gross: round2(b.gross),
        refunds: round2(b.refunds),
        net: round2(b.gross - b.refunds),
        transactions: b.count,
      })),
    rows: rows.map((p) => {
      const refund = p.refundStatus === 'PROCESSED' ? Number(p.refundAmount ?? 0) : 0;
      return {
        id: p.id,
        paidOn: fmtDate(p.paidAt, tz),
        paidAt: fmtTime(p.paidAt, tz),
        reference: p.appointment.reference,
        patient: p.appointment.contactName,
        doctor: fullName(p.appointment.employee.user),
        service: p.appointment.service.name,
        method: p.method,
        status: p.status,
        amount: Number(p.amount),
        refundStatus: p.refundStatus,
        refunded: refund,
        net: round2(Number(p.amount) - refund),
      };
    }),
    meta: pageMeta(q, total),
  };
}

/* ------------------------- patient booking history ------------------------- */

export async function customersReport(q) {
  const range = await resolveRange(q);
  const { tz } = range;
  const where = { deletedAt: null, startTime: { gte: range.start, lt: range.end } };

  const [byStatus, lastVisits, paid, customers] = await Promise.all([
    prisma.appointment.groupBy({ by: ['customerId', 'status'], where, _count: { _all: true } }),
    prisma.appointment.groupBy({ by: ['customerId'], where: { ...where, status: 'COMPLETED' }, _max: { startTime: true } }),
    prisma.payment.findMany({
      where: { paidAt: { not: null }, status: { in: ['PAID', 'REFUNDED'] }, appointment: where },
      select: { amount: true, refundAmount: true, refundStatus: true, appointment: { select: { customerId: true } } },
      take: MAX_ROWS,
    }),
    prisma.customer.findMany({
      where: {
        deletedAt: null,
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
      },
      select: { id: true, user: { select: { firstName: true, lastName: true, email: true, phone: true } } },
    }),
  ]);

  const stats = new Map();
  const get = (id) => {
    if (!stats.has(id)) stats.set(id, { total: 0, PENDING: 0, CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0, spent: 0 });
    return stats.get(id);
  };
  for (const g of byStatus) {
    const s = get(g.customerId);
    s.total += g._count._all;
    s[g.status] += g._count._all;
  }
  for (const p of paid) {
    const refund = p.refundStatus === 'PROCESSED' ? Number(p.refundAmount ?? 0) : 0;
    get(p.appointment.customerId).spent += Number(p.amount) - refund;
  }
  const last = new Map(lastVisits.map((l) => [l.customerId, l._max.startTime]));

  let rows = customers.map((c) => {
    const s = stats.get(c.id) ?? { total: 0, PENDING: 0, CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, NO_SHOW: 0, spent: 0 };
    return {
      id: c.id,
      name: fullName(c.user),
      email: c.user.email,
      phone: c.user.phone ?? '',
      total: s.total,
      upcoming: s.PENDING + s.CONFIRMED,
      completed: s.COMPLETED,
      cancelled: s.CANCELLED,
      noShow: s.NO_SHOW,
      spent: round2(s.spent),
      lastVisit: fmtDate(last.get(c.id), tz),
    };
  });
  // Only patients with bookings in the period, unless searching for someone.
  if (!q.search) rows = rows.filter((r) => r.total > 0);

  const dir = q.sortOrder === 'asc' ? 1 : -1;
  rows.sort((a, b) =>
    q.sortBy === 'name' ? dir * a.name.localeCompare(b.name) : dir * (a[q.sortBy] - b[q.sortBy]) || a.name.localeCompare(b.name),
  );

  return {
    range: { from: range.from, to: range.to, timezone: tz },
    summary: {
      patients: rows.length,
      bookings: rows.reduce((n, r) => n + r.total, 0),
      spent: round2(rows.reduce((n, r) => n + r.spent, 0)),
    },
    series: [...rows].sort((a, b) => b.total - a.total).slice(0, 10).map((r) => ({ name: r.name, total: r.total, spent: r.spent })),
    rows: paginate(rows, q),
    meta: pageMeta(q, rows.length),
  };
}

/* --------------------------------- dashboards --------------------------------- */

async function netRevenue(where = {}) {
  const [paid, refunded] = await Promise.all([
    prisma.payment.aggregate({
      where: { status: { in: ['PAID', 'REFUNDED'] }, paidAt: { not: null }, appointment: { deletedAt: null }, ...where },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: { refundStatus: 'PROCESSED', paidAt: { not: null }, appointment: { deletedAt: null }, ...where },
      _sum: { refundAmount: true },
    }),
  ]);
  return round2(Number(paid._sum.amount ?? 0) - Number(refunded._sum.refundAmount ?? 0));
}

const dashboardRowInclude = {
  service: { select: { name: true } },
  employee: { select: { user: { select: { firstName: true, lastName: true } } } },
};
const dashboardRow = (a) => ({
  id: a.id,
  reference: a.reference,
  status: a.status,
  startTime: a.startTime,
  endTime: a.endTime,
  createdAt: a.createdAt,
  patient: a.contactName,
  patientPhone: a.contactPhone,
  doctor: fullName(a.employee.user),
  service: a.service.name,
  price: Number(a.price),
});

export async function adminDashboard() {
  const settings = await getSettings();
  const tz = settings.timezone;
  const now = new Date();
  const today = dayBounds(localDate(now, tz), tz);
  const monthStart = DateTime.fromJSDate(now, { zone: tz }).startOf('month');
  const firstMonth = monthStart.minus({ months: 11 });
  const base = { deletedAt: null };

  const [byStatus, todayCount, upcoming, customers, employees, totalRevenue, monthRevenue, monthlyRaw, recent, schedule, refundRequests] =
    await Promise.all([
      prisma.appointment.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
      prisma.appointment.count({ where: { ...base, startTime: { gte: today.start, lt: today.end }, status: { not: 'CANCELLED' } } }),
      prisma.appointment.count({ where: { ...base, startTime: { gt: now }, status: { in: ['PENDING', 'CONFIRMED'] } } }),
      prisma.customer.count({ where: { deletedAt: null } }),
      prisma.employee.count({ where: { deletedAt: null, isActive: true } }),
      netRevenue(),
      netRevenue({ paidAt: { gte: monthStart.toJSDate() } }),
      prisma.$queryRaw(Prisma.sql`
        SELECT to_char(date_trunc('month', a.start_time AT TIME ZONE ${tz}), 'YYYY-MM') AS period,
               count(*)::int AS total,
               count(*) FILTER (WHERE a.status = 'COMPLETED')::int AS completed,
               count(*) FILTER (WHERE a.status = 'CANCELLED')::int AS cancelled
        FROM appointments a
        WHERE a.deleted_at IS NULL AND a.start_time >= ${firstMonth.toJSDate()}
        GROUP BY 1`),
      prisma.appointment.findMany({ where: base, include: dashboardRowInclude, orderBy: { createdAt: 'desc' }, take: 8 }),
      prisma.appointment.findMany({
        where: { ...base, startTime: { gt: now }, status: { in: ['PENDING', 'CONFIRMED'] } },
        include: dashboardRowInclude,
        orderBy: { startTime: 'asc' },
        take: 8,
      }),
      prisma.payment.count({ where: { refundStatus: 'REQUESTED', appointment: { deletedAt: null } } }),
    ]);

  const count = (s) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const monthlyMap = new Map(monthlyRaw.map((m) => [m.period, m]));
  const monthly = [];
  for (let i = 0; i < 12; i += 1) {
    const m = firstMonth.plus({ months: i });
    const key = m.toFormat('yyyy-LL');
    const row = monthlyMap.get(key);
    monthly.push({
      period: key,
      label: m.toFormat('LLL yy'),
      total: row?.total ?? 0,
      completed: row?.completed ?? 0,
      cancelled: row?.cancelled ?? 0,
    });
  }

  return {
    currency: settings.currency,
    timezone: tz,
    totals: {
      appointments: byStatus.reduce((n, b) => n + b._count._all, 0),
      today: todayCount,
      upcoming,
      pending: count('PENDING'),
      confirmed: count('CONFIRMED'),
      completed: count('COMPLETED'),
      cancelled: count('CANCELLED'),
      noShow: count('NO_SHOW'),
      customers,
      employees,
      revenue: totalRevenue,
      revenueThisMonth: monthRevenue,
      refundRequests,
    },
    statusBreakdown: STATUSES.map((status) => ({ status, count: count(status) })),
    monthly,
    recentAppointments: recent.map(dashboardRow),
    upcomingSchedule: schedule.map(dashboardRow),
  };
}

export async function employeeDashboard(employeeId) {
  const settings = await getSettings();
  const tz = settings.timezone;
  const now = new Date();
  const today = dayBounds(localDate(now, tz), tz);
  const monthStart = DateTime.fromJSDate(now, { zone: tz }).startOf('month').toJSDate();
  const base = { deletedAt: null, employeeId };

  const [todayList, upcoming, pending, completedMonth, noShowMonth, patients, next] = await Promise.all([
    prisma.appointment.findMany({
      where: { ...base, startTime: { gte: today.start, lt: today.end }, status: { not: 'CANCELLED' } },
      include: dashboardRowInclude,
      orderBy: { startTime: 'asc' },
    }),
    prisma.appointment.count({ where: { ...base, startTime: { gt: now }, status: { in: ['PENDING', 'CONFIRMED'] } } }),
    prisma.appointment.count({ where: { ...base, status: 'PENDING' } }),
    prisma.appointment.count({ where: { ...base, status: 'COMPLETED', startTime: { gte: monthStart } } }),
    prisma.appointment.count({ where: { ...base, status: 'NO_SHOW', startTime: { gte: monthStart } } }),
    prisma.appointment.findMany({ where: base, distinct: ['customerId'], select: { customerId: true } }),
    prisma.appointment.findMany({
      where: { ...base, startTime: { gte: today.end }, status: { in: ['PENDING', 'CONFIRMED'] } },
      include: dashboardRowInclude,
      orderBy: { startTime: 'asc' },
      take: 8,
    }),
  ]);

  return {
    timezone: tz,
    totals: {
      today: todayList.length,
      upcoming,
      pending,
      completedThisMonth: completedMonth,
      noShowThisMonth: noShowMonth,
      patients: patients.length,
    },
    todaySchedule: todayList.map(dashboardRow),
    upcomingSchedule: next.map(dashboardRow),
  };
}
