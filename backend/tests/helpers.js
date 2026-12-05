import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { DateTime } from 'luxon';
import app from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { getSettings, SETTINGS_ID } from '../src/modules/settings/settings.service.js';

export { app, prisma };
export const TZ = 'Asia/Kolkata';
export const PASSWORD = 'Passw0rd!';

let passwordHash;
let seq = 0;
const next = () => (seq += 1);

/** Empties every table (except the migration history) between tests. */
export async function resetDb() {
  const tables = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
  await getSettings(); // recreate the default settings row
}

export const updateSettings = (data) => prisma.businessSettings.update({ where: { id: SETTINGS_ID }, data });

const roleId = async (name) => (await prisma.role.upsert({ where: { name }, update: {}, create: { name } })).id;

export const tokenFor = (user, role) =>
  jwt.sign({ role }, process.env.JWT_ACCESS_SECRET, { subject: user.id, algorithm: 'HS256', expiresIn: '15m' });

async function makeUser(role, overrides = {}) {
  passwordHash ??= await bcrypt.hash(PASSWORD, 4);
  const n = next();
  return prisma.user.create({
    data: {
      email: overrides.email ?? `${role.toLowerCase()}${n}@test.local`,
      passwordHash,
      firstName: overrides.firstName ?? role[0] + role.slice(1).toLowerCase(),
      lastName: overrides.lastName ?? `User${n}`,
      phone: overrides.phone ?? `+9198${String(10000000 + n)}`,
      roleId: await roleId(role),
      isActive: overrides.isActive ?? true,
    },
  });
}

export async function makeAdmin(overrides) {
  const user = await makeUser('ADMIN', overrides);
  return { user, token: tokenFor(user, 'ADMIN') };
}

export async function makePatient(overrides) {
  const user = await makeUser('CUSTOMER', overrides);
  const customer = await prisma.customer.create({ data: { userId: user.id } });
  return { user, customer, token: tokenFor(user, 'CUSTOMER') };
}

export async function makeService(overrides = {}) {
  const n = next();
  return prisma.service.create({
    data: { name: `Consultation ${n}`, durationMinutes: 30, bufferMinutes: 0, price: 500, ...overrides },
  });
}

/**
 * Doctor working Monday–Saturday 09:00–17:00 with lunch 13:00–14:00,
 * unless `week` / `breaks` say otherwise.
 */
export async function makeDoctor({ services = [], week, breaks, ...overrides } = {}) {
  const user = await makeUser('EMPLOYEE', overrides);
  const employee = await prisma.employee.create({
    data: {
      userId: user.id,
      title: 'General Physician',
      services: { create: services.map((s) => ({ serviceId: s.id })) },
      workingHours: {
        create:
          week ??
          [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
            dayOfWeek,
            isWorking: dayOfWeek !== 0,
            startTime: '09:00',
            endTime: '17:00',
          })),
      },
      breaks: {
        create:
          breaks ?? [1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, startTime: '13:00', endTime: '14:00' })),
      },
    },
  });
  return { user, employee, token: tokenFor(user, 'EMPLOYEE') };
}

/** "YYYY-MM-DD" of the next given weekday (0 = Sunday) at least `minDays` ahead. */
export function nextWeekday(dow, minDays = 3) {
  let d = DateTime.now().setZone(TZ).startOf('day').plus({ days: minDays });
  while (d.weekday % 7 !== dow) d = d.plus({ days: 1 });
  return d.toISODate();
}

export const utc = (date, time) => DateTime.fromISO(`${date}T${time}`, { zone: TZ }).toJSDate();

/** Inserts an appointment directly (e.g. in the past, which the API forbids). */
export async function insertAppointment({ patient, doctor, service, start, status = 'CONFIRMED', paid = false, ...rest }) {
  const end = new Date(start.getTime() + service.durationMinutes * 60_000);
  return prisma.appointment.create({
    data: {
      reference: `APT-TEST-${String(next()).padStart(6, '0')}`,
      customerId: patient.customer.id,
      employeeId: doctor.employee.id,
      serviceId: service.id,
      startTime: start,
      endTime: end,
      blockedUntil: new Date(end.getTime() + service.bufferMinutes * 60_000),
      status,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
      price: service.price,
      contactName: `${patient.user.firstName} ${patient.user.lastName}`,
      contactPhone: patient.user.phone,
      contactEmail: patient.user.email,
      payments: {
        create: {
          amount: service.price,
          method: 'CASH',
          status: paid ? 'PAID' : 'PENDING',
          paidAt: paid ? (rest.paidAt ?? start) : null,
        },
      },
      ...Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'paidAt')),
    },
    include: { payments: true },
  });
}

/* ------------------------------ HTTP helpers ------------------------------ */

const withAuth = (req, token) => (token ? req.set('Authorization', `Bearer ${token}`) : req);

export const api = {
  get: (url, token) => withAuth(request(app).get(url), token),
  post: (url, token, body) => withAuth(request(app).post(url), token).send(body ?? {}),
  put: (url, token, body) => withAuth(request(app).put(url), token).send(body ?? {}),
  patch: (url, token, body) => withAuth(request(app).patch(url), token).send(body ?? {}),
  delete: (url, token) => withAuth(request(app).delete(url), token),
};

export const bookingBody = (patient, service, date, time, extra = {}) => ({
  serviceId: service.id,
  date,
  time,
  contactName: `${patient.user.firstName} ${patient.user.lastName}`,
  contactPhone: patient.user.phone,
  contactEmail: patient.user.email,
  ...extra,
});
