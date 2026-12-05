import { prisma } from '../../lib/prisma.js';
import { badRequest, notFound, unprocessable } from '../../lib/errors.js';
import {
  addDays,
  dateOnlyFromDb,
  dateOnlyToDb,
  dayBounds,
  dayOfWeek,
  fromMinutes,
  localDate,
  localMinutes,
  toMinutes,
  zonedToUtc,
} from '../../lib/time.js';
import { getSettings } from '../settings/settings.service.js';
import { computeSlots, resolveWorkingWindow } from './engine.js';

export const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED'];

/**
 * Loads everything needed to compute availability for a date range in a few
 * queries. Pass a transaction client as `db` to re-check inside a booking
 * transaction.
 *
 * @param {object} p
 * @param {string} p.serviceId
 * @param {string|null} [p.employeeId]            restrict to one doctor
 * @param {string} p.from                         first date, "YYYY-MM-DD"
 * @param {string} p.to                           last date (inclusive)
 * @param {string|null} [p.excludeAppointmentId]  ignore this booking (reschedule)
 * @param {boolean} [p.allowInactive]             staff may use inactive service/doctor
 */
export async function loadContext({
  serviceId,
  employeeId = null,
  from,
  to,
  excludeAppointmentId = null,
  allowInactive = false,
  db = prisma,
}) {
  const [settings, service] = await Promise.all([
    getSettings(db),
    db.service.findFirst({ where: { id: serviceId, deletedAt: null } }),
  ]);
  if (!service) throw notFound('Service');
  if (!service.isActive && !allowInactive) throw unprocessable('This service is currently not available for booking.');

  const employees = await db.employee.findMany({
    where: {
      deletedAt: null,
      ...(allowInactive ? {} : { isActive: true, user: { isActive: true, deletedAt: null } }),
      services: { some: { serviceId } },
      ...(employeeId ? { id: employeeId } : {}),
    },
    select: {
      id: true,
      workingHours: true,
      breaks: true,
      holidays: { where: { startDate: { lte: dateOnlyToDb(to) }, endDate: { gte: dateOnlyToDb(from) } } },
      specialDays: { where: { date: { gte: dateOnlyToDb(from), lte: dateOnlyToDb(to) } } },
    },
  });
  if (employeeId && employees.length === 0) {
    throw unprocessable('The selected doctor does not offer this service or is not available.', 'EMPLOYEE_NOT_ELIGIBLE');
  }

  const tz = settings.timezone;
  const rangeStart = dayBounds(from, tz).start;
  const rangeEnd = dayBounds(to, tz).end;

  const appointments = employees.length
    ? await db.appointment.findMany({
        where: {
          deletedAt: null,
          status: { in: ACTIVE_STATUSES },
          employeeId: { in: employees.map((e) => e.id) },
          startTime: { lt: rangeEnd },
          blockedUntil: { gt: rangeStart },
          ...(excludeAppointmentId ? { NOT: { id: excludeAppointmentId } } : {}),
        },
        select: { employeeId: true, startTime: true, blockedUntil: true },
      })
    : [];

  const busyByEmployee = new Map(employees.map((e) => [e.id, []]));
  for (const a of appointments) busyByEmployee.get(a.employeeId).push(a);

  return {
    settings,
    tz,
    service,
    employees: employees.map((e) => ({
      id: e.id,
      weekly: new Map(e.workingHours.map((w) => [w.dayOfWeek, w])),
      breaks: e.breaks,
      holidays: e.holidays.map((h) => ({
        startDate: dateOnlyFromDb(h.startDate),
        endDate: dateOnlyFromDb(h.endDate),
      })),
      specialDays: new Map(e.specialDays.map((s) => [dateOnlyFromDb(s.date), s])),
      busy: busyByEmployee.get(e.id),
    })),
  };
}

/** Appointments of one doctor as minute ranges on `date` (clamped to the day). */
function busyRangesOn(appointments, date, tz) {
  const ranges = [];
  for (const a of appointments) {
    const startDate = localDate(a.startTime, tz);
    const endDate = localDate(a.blockedUntil, tz);
    if (endDate < date || startDate > date) continue;
    const start = startDate < date ? 0 : localMinutes(a.startTime, tz);
    const end = endDate > date ? 1440 : localMinutes(a.blockedUntil, tz);
    if (start < end) ranges.push({ start, end });
  }
  return ranges;
}

/**
 * Bookable slots for one date.
 *
 * `staff: true` (admin booking on behalf of a patient) skips the minimum and
 * maximum advance-booking rules but still never offers a time in the past.
 *
 * @returns {{ time: string, startsAt: string, endsAt: string, employeeIds: string[] }[]}
 */
export function slotsForDate(ctx, date, { now = new Date(), staff = false } = {}) {
  const { settings, tz, service } = ctx;
  const today = localDate(now, tz);
  if (date < today) return [];
  if (!staff && date > addDays(today, settings.maxAdvanceBookingDays)) return [];

  const earliestInstant = staff ? now.getTime() : now.getTime() + settings.minAdvanceBookingMinutes * 60_000;
  const dow = dayOfWeek(date);
  const businessDay = (settings.workingHours ?? []).find((d) => d.dayOfWeek === dow);
  const merged = new Map();

  for (const e of ctx.employees) {
    const window = resolveWorkingWindow({
      date,
      weekly: e.weekly.get(dow),
      specialDay: e.specialDays.get(date),
      holidays: e.holidays,
      businessDay,
    });
    if (!window) continue;

    const starts = computeSlots({
      window,
      breaks: e.breaks
        .filter((b) => b.dayOfWeek === dow)
        .map((b) => ({ start: toMinutes(b.startTime), end: toMinutes(b.endTime) })),
      busy: busyRangesOn(e.busy, date, tz),
      duration: service.durationMinutes,
      buffer: service.bufferMinutes,
      interval: settings.slotIntervalMinutes,
    });

    for (const minutes of starts) {
      const startsAt = zonedToUtc(date, minutes, tz);
      if (startsAt.getTime() < earliestInstant) continue;
      let slot = merged.get(minutes);
      if (!slot) {
        slot = {
          time: fromMinutes(minutes),
          startsAt: startsAt.toISOString(),
          endsAt: new Date(startsAt.getTime() + service.durationMinutes * 60_000).toISOString(),
          employeeIds: [],
        };
        merged.set(minutes, slot);
      }
      slot.employeeIds.push(e.id);
    }
  }
  return [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([, slot]) => slot);
}

export async function getDayAvailability({ serviceId, employeeId, date, excludeAppointmentId, staff }) {
  const ctx = await loadContext({ serviceId, employeeId, from: date, to: date, excludeAppointmentId, allowInactive: false });
  return {
    date,
    timezone: ctx.tz,
    service: {
      id: ctx.service.id,
      durationMinutes: ctx.service.durationMinutes,
      bufferMinutes: ctx.service.bufferMinutes,
    },
    slots: slotsForDate(ctx, date, { staff }),
  };
}

export async function getRangeAvailability({ serviceId, employeeId, from, to, excludeAppointmentId, staff }) {
  if (to < from) throw badRequest('"to" must not be before "from".');
  if (addDays(from, 62) < to) throw badRequest('Date range is too large (maximum 62 days).');
  const ctx = await loadContext({ serviceId, employeeId, from, to, excludeAppointmentId });
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const count = slotsForDate(ctx, d, { staff }).length;
    days.push({ date: d, available: count > 0, slots: count });
  }
  return { timezone: ctx.tz, days };
}
