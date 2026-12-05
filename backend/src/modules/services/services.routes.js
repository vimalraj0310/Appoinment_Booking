import { Router } from 'express';
import { z } from 'zod';
import { authenticate, optionalAuth, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { created, ok, paginationQuery, queryBool, sortQuery } from '../../lib/http.js';
import * as svc from './services.service.js';

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const adminOnly = [authenticate, requireRole(ROLES.ADMIN)];
const isStaff = (req) => req.user?.role === ROLES.ADMIN || req.user?.role === ROLES.EMPLOYEE;

/* ------------------------- departments (categories) ------------------------- */

export const categoriesRouter = Router();

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(80),
  description: optionalText(500),
  isActive: z.boolean().default(true),
});

categoriesRouter.get('/', optionalAuth, validate({ query: z.object({ includeInactive: queryBool }) }), async (req, res) => {
  ok(res, await svc.listCategories({ includeInactive: isStaff(req) && req.valid.query.includeInactive }));
});

categoriesRouter.post('/', ...adminOnly, validate({ body: categorySchema }), async (req, res) => {
  created(res, await svc.createCategory(req.valid.body));
});

categoriesRouter.put('/:id', ...adminOnly, validate({ params: idParams, body: categorySchema }), async (req, res) => {
  ok(res, await svc.updateCategory(req.valid.params.id, req.valid.body));
});

categoriesRouter.delete('/:id', ...adminOnly, validate({ params: idParams }), async (req, res) => {
  await svc.deleteCategory(req.valid.params.id);
  ok(res, { deleted: true });
});

/* --------------------------------- services --------------------------------- */

export const servicesRouter = Router();

const serviceSchema = z.object({
  name: z.string().trim().min(2, 'Name is required').max(120),
  description: optionalText(2000),
  categoryId: z.string().uuid().nullish().transform((v) => v || null),
  durationMinutes: z
    .number({ error: 'Duration is required' })
    .int('Duration must be a whole number of minutes')
    .min(5, 'Duration must be at least 5 minutes')
    .max(480, 'Duration must be at most 8 hours'),
  bufferMinutes: z.number().int().min(0, 'Buffer cannot be negative').max(120).default(0),
  price: z
    .number({ error: 'Price is required' })
    .min(0, 'Price cannot be negative')
    .max(10_000_000)
    .refine((v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most 2 decimal places'),
  imageId: z.string().uuid().nullish().transform((v) => v || null),
  isActive: z.boolean().default(true),
  employeeIds: z.array(z.string().uuid()).max(200).default([]),
});

const listQuery = z.object({
  ...paginationQuery,
  ...sortQuery(['name', 'price', 'durationMinutes', 'createdAt'], 'name'),
  sortOrder: z.enum(['asc', 'desc']).default('asc'),
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  includeInactive: queryBool,
  isActive: queryBool,
});

servicesRouter.get('/', optionalAuth, validate({ query: listQuery }), async (req, res) => {
  const { rows, meta } = await svc.listServices(req.valid.query, { staff: isStaff(req) });
  ok(res, rows, meta);
});

servicesRouter.get('/:id', optionalAuth, validate({ params: idParams }), async (req, res) => {
  ok(res, await svc.getService(req.valid.params.id, { staff: isStaff(req) }));
});

servicesRouter.post('/', ...adminOnly, validate({ body: serviceSchema }), async (req, res) => {
  created(res, await svc.createService(req.valid.body));
});

servicesRouter.put('/:id', ...adminOnly, validate({ params: idParams, body: serviceSchema }), async (req, res) => {
  ok(res, await svc.updateService(req.valid.params.id, req.valid.body));
});

servicesRouter.patch(
  '/:id/status',
  ...adminOnly,
  validate({ params: idParams, body: z.object({ isActive: z.boolean() }) }),
  async (req, res) => {
    ok(res, await svc.setServiceActive(req.valid.params.id, req.valid.body.isActive));
  },
);

servicesRouter.delete('/:id', ...adminOnly, validate({ params: idParams }), async (req, res) => {
  await svc.deleteService(req.valid.params.id);
  ok(res, { deleted: true });
});
