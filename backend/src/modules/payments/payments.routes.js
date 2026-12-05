import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { ok, paginationQuery } from '../../lib/http.js';
import { isValidDate } from '../../lib/time.js';
import * as svc from './payments.service.js';

const router = Router();
const date = z.string().refine(isValidDate, 'Use the format YYYY-MM-DD');
const note = z
  .string()
  .trim()
  .max(300)
  .nullish()
  .transform((v) => v || null);

// Public: tells the booking page whether online payment can be offered.
router.get('/config', (_req, res) => ok(res, svc.paymentConfig()));

router.use(authenticate);

router.get(
  '/',
  requireRole(ROLES.ADMIN),
  validate({
    query: z.object({
      ...paginationQuery,
      sortBy: z.enum(['createdAt', 'paidAt', 'amount']).default('createdAt'),
      sortOrder: z.enum(['asc', 'desc']).default('desc'),
      status: z.enum(['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED']).optional(),
      method: z.enum(['CASH', 'ONLINE']).optional(),
      refundStatus: z.enum(['NONE', 'REQUESTED', 'PROCESSED', 'FAILED']).optional(),
      from: date.optional(),
      to: date.optional(),
      search: z.string().trim().max(100).optional(),
    }),
  }),
  async (req, res) => {
    const { rows, meta } = await svc.listPayments(req.valid.query);
    ok(res, rows, meta);
  },
);

router.post(
  '/razorpay/order',
  requireRole(ROLES.ADMIN, ROLES.CUSTOMER),
  validate({ body: z.object({ appointmentId: z.string().uuid() }) }),
  async (req, res) => {
    ok(res, await svc.createOnlineOrder(req.user, req.valid.body.appointmentId));
  },
);

router.post(
  '/razorpay/verify',
  requireRole(ROLES.ADMIN, ROLES.CUSTOMER),
  validate({
    body: z.object({
      razorpay_order_id: z.string().min(1).max(100),
      razorpay_payment_id: z.string().min(1).max(100),
      razorpay_signature: z.string().min(1).max(200),
    }),
  }),
  async (req, res) => {
    const b = req.valid.body;
    ok(
      res,
      await svc.verifyOnlinePayment(req.user, {
        orderId: b.razorpay_order_id,
        paymentId: b.razorpay_payment_id,
        signature: b.razorpay_signature,
      }),
    );
  },
);

router.post(
  '/:id/mark-paid',
  requireRole(ROLES.ADMIN, ROLES.EMPLOYEE),
  validate({ params: idParams, body: z.object({ note }) }),
  async (req, res) => {
    ok(res, await svc.markPaidInCash(req.user, req.valid.params.id, req.valid.body));
  },
);

router.post(
  '/:id/refund',
  requireRole(ROLES.ADMIN),
  validate({
    params: idParams,
    body: z.object({ amount: z.number().positive().max(10_000_000).optional(), note }),
  }),
  async (req, res) => {
    ok(res, await svc.refundPayment(req.valid.params.id, req.valid.body));
  },
);

export default router;
