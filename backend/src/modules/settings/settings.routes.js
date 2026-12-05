import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok } from '../../lib/http.js';
import { badRequest } from '../../lib/errors.js';
import { HHMM, isValidTimeZone } from '../../lib/time.js';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { getSettings, serializeSettings, updateSettings } from './settings.service.js';

const router = Router();

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const updateSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(120),
  logoId: z.string().uuid().nullish(),
  address: optionalText(500),
  phone: optionalText(30),
  email: z
    .union([z.literal(''), z.string().trim().email('Enter a valid e-mail address')])
    .nullish()
    .transform((v) => v || null),
  timezone: z.string().refine(isValidTimeZone, 'Unknown time zone'),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a 3-letter currency code')
    .transform((v) => v.toUpperCase()),
  workingHours: z
    .array(
      z
        .object({
          dayOfWeek: z.number().int().min(0).max(6),
          isOpen: z.boolean(),
          open: z.string().regex(HHMM),
          close: z.string().regex(HHMM),
        })
        .refine((d) => !d.isOpen || d.open < d.close, 'Closing time must be after opening time'),
    )
    .length(7, 'Provide all seven days')
    .refine((days) => new Set(days.map((d) => d.dayOfWeek)).size === 7, 'Each weekday must appear exactly once'),
  cancellationPolicy: optionalText(2000),
  cancellationWindowHours: z.number().int().min(0).max(720),
  minAdvanceBookingMinutes: z.number().int().min(0).max(10080),
  maxAdvanceBookingDays: z.number().int().min(1).max(365),
  slotIntervalMinutes: z.number().int().refine((v) => [5, 10, 15, 20, 30, 60].includes(v), 'Unsupported slot interval'),
  autoConfirmBookings: z.boolean(),
  reminderHoursBefore: z.number().int().min(1).max(168),
});

// Public: the booking portal needs the clinic name, hours, policy, currency.
router.get('/', async (_req, res) => {
  const settings = await getSettings();
  ok(res, {
    ...serializeSettings(settings),
    integrations: {
      email: env.emailConfigured,
      onlinePayments: env.razorpayConfigured,
    },
  });
});

router.put('/', authenticate, requireRole(ROLES.ADMIN), validate({ body: updateSchema }), async (req, res) => {
  const data = req.valid.body;
  if (data.logoId) {
    const logo = await prisma.mediaFile.findUnique({ where: { id: data.logoId }, select: { id: true } });
    if (!logo) throw badRequest('Uploaded logo was not found. Please upload it again.');
  }
  const settings = await updateSettings({ ...data, logoId: data.logoId ?? null });
  ok(res, serializeSettings(settings));
});

export default router;
