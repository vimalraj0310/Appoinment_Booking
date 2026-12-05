import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { created, ok, paginationQuery } from '../../lib/http.js';
import { badRequest } from '../../lib/errors.js';
import { HHMM, addDays, isValidDate } from '../../lib/time.js';
import { emailSchema, phoneSchema } from '../auth/auth.routes.js';
import * as svc from './appointments.service.js';

const router = Router();
router.use(authenticate);

const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];
const date = z.string().refine(isValidDate, 'Use the format YYYY-MM-DD');
const time = z.string().regex(HHMM, 'Use the format HH:mm');

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// "PENDING,CONFIRMED" -> ['PENDING', 'CONFIRMED']
const statusList = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
  .pipe(z.array(z.enum(STATUSES)).optional());

const listQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['startTime', 'createdAt', 'status', 'price']).default('startTime'),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  status: statusList,
  scope: z.enum(['upcoming', 'past']).optional(),
  employeeId: z.string().uuid().optional(),
  serviceId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  from: date.optional(),
  to: date.optional(),
  search: z.string().trim().max(100).optional(),
});

const createSchema = z.object({
  serviceId: z.string().uuid('Select a service'),
  // null / omitted = "any available doctor"
  employeeId: z.string().uuid().nullish(),
  date,
  time,
  contactName: z.string().trim().min(2, 'Patient name is required').max(120),
  contactPhone: phoneSchema,
  contactEmail: emailSchema,
  customerNotes: optionalText(1000),
  paymentMethod: z.enum(['CASH', 'ONLINE']).default('CASH'),
  customerId: z.string().uuid().optional(), // admin booking on behalf of a patient
});

const updateSchema = z
  .object({
    date: date.optional(),
    time: time.optional(),
    employeeId: z.string().uuid().optional(),
    internalNotes: optionalText(2000).optional(),
    customerNotes: optionalText(1000).optional(),
  })
  .refine((v) => Boolean(v.date) === Boolean(v.time), {
    message: 'Provide both date and time to reschedule',
    path: ['time'],
  });

router.get('/', validate({ query: listQuery }), async (req, res) => {
  const { rows, meta } = await svc.listAppointments(req.user, req.valid.query);
  ok(res, rows, meta);
});

router.get(
  '/calendar',
  validate({ query: z.object({ from: date, to: date, employeeId: z.string().uuid().optional(), serviceId: z.string().uuid().optional(), status: statusList }) }),
  async (req, res) => {
    const q = req.valid.query;
    if (q.to < q.from) throw badRequest('"to" must not be before "from".');
    if (addDays(q.from, 62) < q.to) throw badRequest('Date range is too large (maximum 62 days).');
    ok(res, await svc.calendarEvents(req.user, q));
  },
);

router.post('/', requireRole(ROLES.ADMIN, ROLES.CUSTOMER), validate({ body: createSchema }), async (req, res) => {
  created(res, await svc.createAppointment(req.user, req.valid.body));
});

router.get('/:id', validate({ params: idParams }), async (req, res) => {
  ok(res, await svc.getAppointment(req.user, req.valid.params.id));
});

// Reschedule (date + time [+ employeeId]) and/or edit notes.
router.put('/:id', validate({ params: idParams, body: updateSchema }), async (req, res) => {
  const { id } = req.valid.params;
  const { date: d, time: t, employeeId, internalNotes, customerNotes } = req.valid.body;
  let result;
  if (internalNotes !== undefined || customerNotes !== undefined) {
    result = await svc.updateNotes(req.user, id, { internalNotes, customerNotes });
  }
  if (d && t) result = await svc.rescheduleAppointment(req.user, id, { date: d, time: t, employeeId });
  ok(res, result ?? (await svc.getAppointment(req.user, id)));
});

router.patch(
  '/:id/status',
  validate({
    params: idParams,
    body: z.object({ status: z.enum(STATUSES), note: optionalText(500) }),
  }),
  async (req, res) => {
    ok(res, await svc.changeStatus(req.user, req.valid.params.id, req.valid.body));
  },
);

router.delete('/:id', requireRole(ROLES.ADMIN), validate({ params: idParams }), async (req, res) => {
  await svc.deleteAppointment(req.user, req.valid.params.id);
  ok(res, { deleted: true });
});

export default router;
