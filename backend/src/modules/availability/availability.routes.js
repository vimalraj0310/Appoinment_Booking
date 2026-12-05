import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth, isAdmin } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../lib/http.js';
import { isValidDate } from '../../lib/time.js';
import { prisma } from '../../lib/prisma.js';
import { getDayAvailability, getRangeAvailability } from './availability.service.js';

const router = Router();
const date = z.string().refine(isValidDate, 'Use the format YYYY-MM-DD');

const base = {
  serviceId: z.string().uuid('serviceId is required'),
  employeeId: z.string().uuid().optional(),
  excludeAppointmentId: z.string().uuid().optional(),
};

/**
 * `excludeAppointmentId` (used when rescheduling) is honoured only for the
 * owner of that appointment or for staff, so it cannot be used to probe
 * other people's bookings.
 */
async function allowedExclusion(req, id) {
  if (!id || !req.user) return undefined;
  if (isAdmin(req.user)) return id;
  const appt = await prisma.appointment.findFirst({
    where: {
      id,
      deletedAt: null,
      OR: [
        ...(req.user.customerId ? [{ customerId: req.user.customerId }] : []),
        ...(req.user.employeeId ? [{ employeeId: req.user.employeeId }] : []),
      ],
    },
    select: { id: true },
  });
  return appt?.id;
}

// GET /api/availability?serviceId=&date=&employeeId=
router.get('/', optionalAuth, validate({ query: z.object({ ...base, date }) }), async (req, res) => {
  const q = req.valid.query;
  ok(
    res,
    await getDayAvailability({
      ...q,
      excludeAppointmentId: await allowedExclusion(req, q.excludeAppointmentId),
      staff: isAdmin(req.user),
    }),
  );
});

// GET /api/availability/days?serviceId=&from=&to=&employeeId=
router.get('/days', optionalAuth, validate({ query: z.object({ ...base, from: date, to: date }) }), async (req, res) => {
  const q = req.valid.query;
  ok(
    res,
    await getRangeAvailability({
      ...q,
      excludeAppointmentId: await allowedExclusion(req, q.excludeAppointmentId),
      staff: isAdmin(req.user),
    }),
  );
});

export default router;
