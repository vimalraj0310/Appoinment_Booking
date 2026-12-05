import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { created, ok, paginationQuery, queryBool } from '../../lib/http.js';
import { isValidDate } from '../../lib/time.js';
import { emailSchema, nameSchema, passwordSchema, phoneSchema } from '../auth/auth.routes.js';
import * as svc from './customers.service.js';

const router = Router();

const staff = [authenticate, requireRole(ROLES.ADMIN, ROLES.EMPLOYEE)];
const adminOnly = [authenticate, requireRole(ROLES.ADMIN)];

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const customerSchema = z.object({
  firstName: nameSchema('First name'),
  lastName: nameSchema('Last name'),
  email: emailSchema,
  phone: phoneSchema,
  dateOfBirth: z
    .union([z.literal(''), z.string().refine(isValidDate, 'Enter a valid date')])
    .nullish()
    .transform((v) => v || null)
    .refine((v) => !v || new Date(v) <= new Date(), 'Date of birth cannot be in the future'),
  gender: z.enum(['Male', 'Female', 'Other']).nullish(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).nullish(),
  address: optionalText(500),
  notes: optionalText(2000),
});

const listQuery = z.object({
  ...paginationQuery,
  sortBy: z.enum(['name', 'createdAt']).default('name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().trim().max(100).optional(),
  isActive: queryBool,
  hasBookings: queryBool,
});

router.get('/', ...staff, validate({ query: listQuery }), async (req, res) => {
  const { rows, meta } = await svc.listCustomers(req.valid.query, req.user);
  ok(res, rows, meta);
});

// Optional temporary password, so a clinic-registered patient can sign in
// even when the server cannot send a password-reset e-mail.
const createSchema = customerSchema.extend({
  password: z.union([z.literal(''), passwordSchema]).nullish().transform((v) => v || null),
});

router.post('/', ...adminOnly, validate({ body: createSchema }), async (req, res) => {
  created(res, await svc.createCustomer(req.valid.body));
});

router.get('/:id', ...staff, validate({ params: idParams }), async (req, res) => {
  ok(res, await svc.getCustomer(req.valid.params.id, req.user));
});

router.put('/:id', ...adminOnly, validate({ params: idParams, body: customerSchema }), async (req, res) => {
  ok(res, await svc.updateCustomer(req.valid.params.id, req.valid.body));
});

router.patch(
  '/:id/status',
  ...adminOnly,
  validate({ params: idParams, body: z.object({ isActive: z.boolean() }) }),
  async (req, res) => {
    ok(res, await svc.setCustomerActive(req.valid.params.id, req.valid.body.isActive));
  },
);

export default router;
