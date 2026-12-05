import { Router } from 'express';
import { z } from 'zod';
import { authenticate, optionalAuth, requireRole, isAdmin, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { created, ok, paginationQuery, queryBool } from '../../lib/http.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { HHMM, isValidDate } from '../../lib/time.js';
import { emailSchema, nameSchema, passwordSchema, phoneSchema } from '../auth/auth.routes.js';
import * as svc from './employees.service.js';

const router = Router();
const adminOnly = [authenticate, requireRole(ROLES.ADMIN)];

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const baseSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: nameSchema('Last name'),
  email: emailSchema,
  phone: phoneSchema,
  title: optionalText(120),
  qualification: optionalText(200),
  bio: optionalText(2000),
  avatarId: z.string().uuid().nullish().transform((v) => v || null),
  serviceIds: z.array(z.string().uuid()).max(200).default([]),
});

const createSchema = baseSchema.extend({ password: passwordSchema, isActive: z.boolean().default(true) });
const updateSchema = baseSchema.extend({
  // optional: lets an admin set a new password for the doctor
  password: z.union([z.literal(''), passwordSchema]).optional().transform((v) => v || undefined),
});

const listQuery = z.object({
  page: paginationQuery.page,
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  sortBy: z.enum(['name', 'createdAt']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().trim().max(100).optional(),
  serviceId: z.string().uuid().optional(),
  isActive: queryBool,
});

/**
 * Resolves ":id" (a UUID, or "me" for the signed-in doctor) and makes sure
 * the caller is an admin or that very doctor.
 */
const ownOrAdmin = (req, _res, next) => {
  const raw = req.params.id;
  const id = raw === 'me' ? req.user.employeeId : raw;
  if (!id || !z.string().uuid().safeParse(id).success) throw notFound('Doctor');
  if (!isAdmin(req.user) && req.user.employeeId !== id) throw forbidden();
  req.employeeId = id;
  next();
};
const staffSelf = [authenticate, requireRole(ROLES.ADMIN, ROLES.EMPLOYEE), ownOrAdmin];

// Public list for the booking portal; admins get the full records.
router.get('/', optionalAuth, validate({ query: listQuery }), async (req, res) => {
  const { rows, meta } = await svc.listEmployees(req.valid.query, { admin: isAdmin(req.user) });
  ok(res, rows, meta);
});

router.post('/', ...adminOnly, validate({ body: createSchema }), async (req, res) => {
  created(res, await svc.createEmployee(req.valid.body));
});

router.get('/:id', optionalAuth, async (req, res) => {
  const id = req.params.id === 'me' ? req.user?.employeeId : req.params.id;
  if (!id || !z.string().uuid().safeParse(id).success) throw notFound('Doctor');
  const full = isAdmin(req.user) || req.user?.employeeId === id;
  ok(res, await svc.getEmployee(id, { full }));
});

router.put('/:id', ...adminOnly, validate({ params: idParams, body: updateSchema }), async (req, res) => {
  ok(res, await svc.updateEmployee(req.valid.params.id, req.valid.body));
});

router.patch(
  '/:id/status',
  ...adminOnly,
  validate({ params: idParams, body: z.object({ isActive: z.boolean() }) }),
  async (req, res) => {
    ok(res, await svc.setEmployeeActive(req.valid.params.id, req.valid.body.isActive));
  },
);

/* ------------------------------- schedule ------------------------------- */

const time = z.string().regex(HHMM, 'Use HH:mm');
const date = z.string().refine(isValidDate, 'Enter a valid date');

const scheduleSchema = z.object({
  workingHours: z
    .array(
      z
        .object({ dayOfWeek: z.number().int().min(0).max(6), isWorking: z.boolean(), startTime: time, endTime: time })
        .refine((d) => d.startTime < d.endTime, 'End time must be after start time'),
    )
    .length(7, 'Provide all seven days')
    .refine((days) => new Set(days.map((d) => d.dayOfWeek)).size === 7, 'Each weekday must appear exactly once'),
  breaks: z
    .array(
      z
        .object({
          dayOfWeek: z.number().int().min(0).max(6),
          startTime: time,
          endTime: time,
          label: z.string().trim().min(1).max(60).default('Lunch break'),
        })
        .refine((b) => b.startTime < b.endTime, 'Break end must be after break start'),
    )
    .max(30)
    .default([]),
});

router.get('/:id/schedule', ...staffSelf, async (req, res) => {
  ok(res, await svc.getSchedule(req.employeeId));
});

router.put('/:id/schedule', ...staffSelf, validate({ body: scheduleSchema }), async (req, res) => {
  ok(res, await svc.replaceSchedule(req.employeeId, req.valid.body));
});

router.post(
  '/:id/holidays',
  ...staffSelf,
  validate({
    body: z
      .object({ startDate: date, endDate: date, reason: optionalText(200) })
      .refine((h) => h.startDate <= h.endDate, { message: 'End date must not be before start date', path: ['endDate'] }),
  }),
  async (req, res) => {
    created(res, await svc.addHoliday(req.employeeId, req.valid.body));
  },
);

router.delete('/:id/holidays/:holidayId', ...staffSelf, async (req, res) => {
  const holidayId = z.string().uuid().parse(req.params.holidayId);
  await svc.removeHoliday(req.employeeId, holidayId);
  ok(res, { deleted: true });
});

router.post(
  '/:id/special-days',
  ...staffSelf,
  validate({
    body: z
      .object({ date, startTime: time, endTime: time, note: optionalText(200) })
      .refine((d) => d.startTime < d.endTime, { message: 'End time must be after start time', path: ['endTime'] }),
  }),
  async (req, res) => {
    created(res, await svc.addSpecialDay(req.employeeId, req.valid.body));
  },
);

router.delete('/:id/special-days/:specialDayId', ...staffSelf, async (req, res) => {
  const specialDayId = z.string().uuid().parse(req.params.specialDayId);
  await svc.removeSpecialDay(req.employeeId, specialDayId);
  ok(res, { deleted: true });
});

export default router;
