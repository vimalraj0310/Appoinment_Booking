import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate, idParams } from '../../middleware/validate.js';
import { ok, pageArgs, pageMeta, paginationQuery, queryBool } from '../../lib/http.js';
import { notFound, unauthorized } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { sendDueReminders } from './notifications.service.js';

const serialize = (n) => ({
  id: n.id,
  type: n.type,
  subject: n.subject,
  body: n.body,
  recipient: n.recipient,
  status: n.status,
  error: n.error,
  sentAt: n.sentAt,
  readAt: n.readAt,
  createdAt: n.createdAt,
  appointmentId: n.appointmentId,
  appointmentReference: n.appointment?.reference ?? null,
});

/* ----------------------------- /api/notifications ----------------------------- */

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

const listQuery = z.object({
  ...paginationQuery,
  // admin only: "all" lists every notification of the system (delivery log)
  scope: z.enum(['mine', 'all']).default('mine'),
  type: z.enum(['BOOKING_CONFIRMATION', 'APPOINTMENT_CONFIRMED', 'CANCELLATION', 'RESCHEDULE', 'REMINDER', 'PASSWORD_RESET']).optional(),
  status: z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']).optional(),
  unread: queryBool,
  search: z.string().trim().max(100).optional(),
});

notificationsRouter.get('/', validate({ query: listQuery }), async (req, res) => {
  const q = req.valid.query;
  const all = q.scope === 'all' && req.user.role === ROLES.ADMIN;
  const where = {
    ...(all ? {} : { userId: req.user.id }),
    ...(q.type ? { type: q.type } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.unread ? { readAt: null } : {}),
    ...(q.search
      ? {
          OR: [
            { subject: { contains: q.search, mode: 'insensitive' } },
            { recipient: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({
      where,
      include: { appointment: { select: { reference: true } } },
      orderBy: { createdAt: 'desc' },
      ...pageArgs(q),
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
  ]);
  ok(res, rows.map(serialize), { ...pageMeta(q, total), unread, emailConfigured: env.emailConfigured });
});

notificationsRouter.post('/read-all', async (req, res) => {
  const { count } = await prisma.notification.updateMany({
    where: { userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  ok(res, { updated: count });
});

notificationsRouter.patch('/:id/read', validate({ params: idParams }), async (req, res) => {
  const { count } = await prisma.notification.updateMany({
    where: { id: req.valid.params.id, userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  if (!count) {
    const exists = await prisma.notification.count({ where: { id: req.valid.params.id, userId: req.user.id } });
    if (!exists) throw notFound('Notification');
  }
  ok(res, { read: true });
});

// Admin: run the reminder job right now.
notificationsRouter.post('/reminders/run', requireRole(ROLES.ADMIN), async (_req, res) => {
  ok(res, await sendDueReminders());
});

/* ---------------------------------- /api/cron ---------------------------------- */

export const cronRouter = Router();

// Called by the scheduler (Vercel Cron) with "Authorization: Bearer <CRON_SECRET>".
cronRouter.get('/reminders', async (req, res) => {
  const expected = env.CRON_SECRET ? `Bearer ${env.CRON_SECRET}` : null;
  const given = req.headers.authorization ?? '';
  const valid =
    expected !== null &&
    given.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!valid) throw unauthorized('Invalid cron secret');
  ok(res, await sendDueReminders());
});
