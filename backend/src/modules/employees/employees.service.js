import { prisma } from '../../lib/prisma.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { pageArgs, pageMeta } from '../../lib/http.js';
import { dateOnlyFromDb, dateOnlyToDb } from '../../lib/time.js';
import { getRoleId, hashPassword, revokeAllSessions } from '../auth/auth.service.js';
import { mediaUrl } from '../settings/settings.service.js';

const include = {
  user: { select: { id: true, email: true, firstName: true, lastName: true, phone: true, isActive: true, lastLoginAt: true } },
  services: {
    where: { service: { deletedAt: null } },
    select: { service: { select: { id: true, name: true, isActive: true } } },
  },
};

/** Fields safe to show on the public booking pages. */
export const serializePublicEmployee = (e) => ({
  id: e.id,
  firstName: e.user.firstName,
  lastName: e.user.lastName,
  name: `${e.user.firstName} ${e.user.lastName}`,
  title: e.title,
  qualification: e.qualification,
  bio: e.bio,
  avatarUrl: mediaUrl(e.avatarId),
  services: (e.services ?? []).map(({ service }) => ({ id: service.id, name: service.name })),
});

export const serializeEmployee = (e) => ({
  ...serializePublicEmployee(e),
  userId: e.user.id,
  email: e.user.email,
  phone: e.user.phone,
  avatarId: e.avatarId,
  isActive: e.isActive,
  lastLoginAt: e.user.lastLoginAt,
  createdAt: e.createdAt,
});

const DEFAULT_WEEK = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isWorking: dayOfWeek !== 0,
  startTime: '09:00',
  endTime: '17:00',
}));
const DEFAULT_BREAKS = [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startTime: '13:00',
  endTime: '14:00',
  label: 'Lunch break',
}));

export async function listEmployees(q, { admin }) {
  const where = {
    deletedAt: null,
    ...(admin
      ? q.isActive === undefined
        ? {}
        : { isActive: q.isActive }
      : { isActive: true, user: { isActive: true, deletedAt: null } }),
    ...(q.serviceId ? { services: { some: { serviceId: q.serviceId } } } : {}),
    ...(q.search
      ? {
          AND: [
            {
              OR: [
                { user: { firstName: { contains: q.search, mode: 'insensitive' } } },
                { user: { lastName: { contains: q.search, mode: 'insensitive' } } },
                { title: { contains: q.search, mode: 'insensitive' } },
                ...(admin ? [{ user: { email: { contains: q.search, mode: 'insensitive' } } }] : []),
              ],
            },
          ],
        }
      : {}),
  };
  const orderBy =
    q.sortBy === 'createdAt' ? { createdAt: q.sortOrder } : [{ user: { firstName: q.sortOrder } }, { user: { lastName: q.sortOrder } }];
  const [rows, total] = await Promise.all([
    prisma.employee.findMany({ where, include, orderBy, ...pageArgs(q) }),
    prisma.employee.count({ where }),
  ]);
  return { rows: rows.map(admin ? serializeEmployee : serializePublicEmployee), meta: pageMeta(q, total) };
}

export async function getEmployee(id, { full }) {
  const e = await prisma.employee.findFirst({
    where: { id, deletedAt: null, ...(full ? {} : { isActive: true, user: { isActive: true } }) },
    include,
  });
  if (!e) throw notFound('Doctor');
  return full ? serializeEmployee(e) : serializePublicEmployee(e);
}

async function assertRelations({ serviceIds, avatarId }) {
  if (serviceIds?.length) {
    const count = await prisma.service.count({ where: { id: { in: serviceIds }, deletedAt: null } });
    if (count !== new Set(serviceIds).size) throw badRequest('One or more selected services do not exist.');
  }
  if (avatarId) {
    const m = await prisma.mediaFile.findUnique({ where: { id: avatarId }, select: { id: true } });
    if (!m) throw badRequest('Uploaded photo was not found. Please upload it again.');
  }
}

export async function createEmployee(data) {
  const email = data.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    throw conflict('An account with this e-mail address already exists.', 'EMAIL_TAKEN');
  }
  await assertRelations(data);

  const e = await prisma.employee.create({
    data: {
      title: data.title,
      qualification: data.qualification,
      bio: data.bio,
      ...(data.avatarId ? { avatar: { connect: { id: data.avatarId } } } : {}),
      isActive: data.isActive,
      user: {
        create: {
          email,
          passwordHash: await hashPassword(data.password),
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone,
          isActive: data.isActive,
          roleId: await getRoleId('EMPLOYEE'),
        },
      },
      services: { create: [...new Set(data.serviceIds)].map((serviceId) => ({ serviceId })) },
      workingHours: { create: DEFAULT_WEEK },
      breaks: { create: DEFAULT_BREAKS },
    },
    include,
  });
  return serializeEmployee(e);
}

export async function updateEmployee(id, data) {
  const existing = await prisma.employee.findFirst({ where: { id, deletedAt: null }, include: { user: true } });
  if (!existing) throw notFound('Doctor');
  const email = data.email.toLowerCase();
  if (email !== existing.user.email && (await prisma.user.findUnique({ where: { email }, select: { id: true } }))) {
    throw conflict('An account with this e-mail address already exists.', 'EMAIL_TAKEN');
  }
  await assertRelations(data);
  const passwordHash = data.password ? await hashPassword(data.password) : undefined;

  const e = await prisma.$transaction(async (tx) => {
    await tx.employeeService.deleteMany({ where: { employeeId: id } });
    await tx.employeeService.createMany({
      data: [...new Set(data.serviceIds)].map((serviceId) => ({ employeeId: id, serviceId })),
    });
    if (passwordHash) await revokeAllSessions(existing.userId, tx);
    return tx.employee.update({
      where: { id },
      data: {
        title: data.title,
        qualification: data.qualification,
        bio: data.bio,
        avatar: data.avatarId ? { connect: { id: data.avatarId } } : { disconnect: true },
        user: {
          update: {
            email,
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone,
            ...(passwordHash ? { passwordHash } : {}),
          },
        },
      },
      include,
    });
  });
  return serializeEmployee(e);
}

/** Deactivating also blocks sign-in and hides the doctor from booking. */
export async function setEmployeeActive(id, isActive) {
  const existing = await prisma.employee.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw notFound('Doctor');
  const e = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: existing.userId }, data: { isActive } });
    if (!isActive) await revokeAllSessions(existing.userId, tx);
    return tx.employee.update({ where: { id }, data: { isActive }, include });
  });
  const upcoming = await prisma.appointment.count({
    where: { employeeId: id, deletedAt: null, status: { in: ['PENDING', 'CONFIRMED'] }, startTime: { gt: new Date() } },
  });
  return { ...serializeEmployee(e), upcomingAppointments: upcoming };
}

/* ------------------------------- schedule ------------------------------- */

async function assertEmployee(id) {
  const e = await prisma.employee.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!e) throw notFound('Doctor');
}

export async function getSchedule(id) {
  await assertEmployee(id);
  const [workingHours, breaks, holidays, specialDays] = await Promise.all([
    prisma.employeeWorkingHour.findMany({ where: { employeeId: id }, orderBy: { dayOfWeek: 'asc' } }),
    prisma.employeeBreak.findMany({ where: { employeeId: id }, orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] }),
    prisma.employeeHoliday.findMany({ where: { employeeId: id }, orderBy: { startDate: 'asc' } }),
    prisma.employeeSpecialDay.findMany({ where: { employeeId: id }, orderBy: { date: 'asc' } }),
  ]);
  const byDay = new Map(workingHours.map((w) => [w.dayOfWeek, w]));
  return {
    // Always seven rows, so the UI can render a full week.
    workingHours: [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const w = byDay.get(d);
      return {
        dayOfWeek: d,
        isWorking: w?.isWorking ?? false,
        startTime: w?.startTime ?? '09:00',
        endTime: w?.endTime ?? '17:00',
      };
    }),
    breaks: breaks.map((b) => ({
      id: b.id,
      dayOfWeek: b.dayOfWeek,
      startTime: b.startTime,
      endTime: b.endTime,
      label: b.label,
    })),
    holidays: holidays.map((h) => ({
      id: h.id,
      startDate: dateOnlyFromDb(h.startDate),
      endDate: dateOnlyFromDb(h.endDate),
      reason: h.reason,
    })),
    specialDays: specialDays.map((s) => ({
      id: s.id,
      date: dateOnlyFromDb(s.date),
      startTime: s.startTime,
      endTime: s.endTime,
      note: s.note,
    })),
  };
}

export async function replaceSchedule(id, { workingHours, breaks }) {
  await assertEmployee(id);
  const byDay = new Map(workingHours.map((w) => [w.dayOfWeek, w]));
  for (const b of breaks) {
    const day = byDay.get(b.dayOfWeek);
    if (!day?.isWorking) throw badRequest('A break is set on a day that is not a working day.');
    if (b.startTime < day.startTime || b.endTime > day.endTime) {
      throw badRequest(`The break ${b.startTime}–${b.endTime} is outside the working hours of that day.`);
    }
  }
  await prisma.$transaction([
    prisma.employeeWorkingHour.deleteMany({ where: { employeeId: id } }),
    prisma.employeeWorkingHour.createMany({ data: workingHours.map((w) => ({ ...w, employeeId: id })) }),
    prisma.employeeBreak.deleteMany({ where: { employeeId: id } }),
    prisma.employeeBreak.createMany({ data: breaks.map((b) => ({ ...b, employeeId: id })) }),
  ]);
  return getSchedule(id);
}

export async function addHoliday(id, { startDate, endDate, reason }) {
  await assertEmployee(id);
  const start = dateOnlyToDb(startDate);
  const end = dateOnlyToDb(endDate);
  const h = await prisma.employeeHoliday.create({ data: { employeeId: id, startDate: start, endDate: end, reason } });
  // Tell the caller about bookings that already exist inside the time off.
  const affected = await prisma.appointment.count({
    where: {
      employeeId: id,
      deletedAt: null,
      status: { in: ['PENDING', 'CONFIRMED'] },
      // generous UTC bounds (±1 day) – this is only an advisory count
      startTime: { gte: new Date(start.getTime() - 86_400_000), lt: new Date(end.getTime() + 2 * 86_400_000) },
    },
  });
  return { id: h.id, startDate, endDate, reason: h.reason, possiblyAffectedAppointments: affected };
}

export async function removeHoliday(id, holidayId) {
  const { count } = await prisma.employeeHoliday.deleteMany({ where: { id: holidayId, employeeId: id } });
  if (!count) throw notFound('Holiday');
}

export async function addSpecialDay(id, { date, startTime, endTime, note }) {
  await assertEmployee(id);
  const existing = await prisma.employeeSpecialDay.findUnique({
    where: { employeeId_date: { employeeId: id, date: dateOnlyToDb(date) } },
  });
  if (existing) throw conflict('A special working day already exists for this date.', 'DUPLICATE');
  const s = await prisma.employeeSpecialDay.create({
    data: { employeeId: id, date: dateOnlyToDb(date), startTime, endTime, note },
  });
  return { id: s.id, date, startTime, endTime, note: s.note };
}

export async function removeSpecialDay(id, specialDayId) {
  const { count } = await prisma.employeeSpecialDay.deleteMany({ where: { id: specialDayId, employeeId: id } });
  if (!count) throw notFound('Special working day');
}
