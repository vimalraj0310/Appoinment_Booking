import { prisma } from '../../lib/prisma.js';
import { env } from '../../config/env.js';
import { formatDateTime } from '../../lib/time.js';
import { getSettings } from '../settings/settings.service.js';
import { sendMail } from './mailer.js';

/**
 * Stores a notification and tries to deliver it by e-mail.
 * The stored status always reflects what really happened:
 * SENT, FAILED (provider error) or SKIPPED (no provider configured).
 * Never throws: a delivery problem must not fail the business operation.
 */
export async function notify({ userId, appointmentId = null, type, recipient, subject, body, mailBody }) {
  try {
    const record = await prisma.notification.create({
      data: { userId, appointmentId, type, recipient, subject, body },
    });
    // `mailBody` lets a caller e-mail content (e.g. a secret link) that must not be stored.
    const result = await sendMail({ to: recipient, subject, text: mailBody ?? body });
    return await prisma.notification.update({
      where: { id: record.id },
      data: {
        status: result.status,
        error: result.error ?? null,
        sentAt: result.status === 'SENT' ? new Date() : null,
      },
    });
  } catch (e) {
    console.error('[notifications] could not record notification', e);
    return null;
  }
}

const appointmentInclude = {
  service: { select: { name: true } },
  employee: { select: { user: { select: { firstName: true, lastName: true } } } },
  customer: { select: { userId: true } },
};

const TEMPLATES = {
  BOOKING_CONFIRMATION: {
    subject: (a, s) => `Booking received – ${a.reference} | ${s.businessName}`,
    intro: (a) =>
      a.status === 'CONFIRMED'
        ? 'Your appointment is booked and confirmed.'
        : 'We have received your appointment request. You will be notified once the clinic confirms it.',
  },
  APPOINTMENT_CONFIRMED: {
    subject: (a, s) => `Appointment confirmed – ${a.reference} | ${s.businessName}`,
    intro: () => 'Your appointment has been confirmed.',
  },
  CANCELLATION: {
    subject: (a, s) => `Appointment cancelled – ${a.reference} | ${s.businessName}`,
    intro: (a) => `Your appointment has been cancelled.${a.cancelReason ? ` Reason: ${a.cancelReason}` : ''}`,
  },
  RESCHEDULE: {
    subject: (a, s) => `Appointment rescheduled – ${a.reference} | ${s.businessName}`,
    intro: () => 'Your appointment has been moved to a new time.',
  },
  REMINDER: {
    subject: (a, s) => `Reminder: upcoming appointment ${a.reference} | ${s.businessName}`,
    intro: () => 'This is a reminder of your upcoming appointment.',
  },
};

/** Sends one of the appointment notifications to the patient. */
export async function notifyAppointment(appointmentId, type) {
  try {
    const [a, settings] = await Promise.all([
      prisma.appointment.findUnique({ where: { id: appointmentId }, include: appointmentInclude }),
      getSettings(),
    ]);
    if (!a) return null;
    const tpl = TEMPLATES[type];
    const doctor = `${a.employee.user.firstName} ${a.employee.user.lastName}`;
    const body = [
      `Dear ${a.contactName},`,
      '',
      tpl.intro(a),
      '',
      `Reference : ${a.reference}`,
      `Service   : ${a.service.name}`,
      `Doctor    : ${doctor}`,
      `When      : ${formatDateTime(a.startTime, settings.timezone)} (${settings.timezone})`,
      `Duration  : ${a.durationMinutes} minutes`,
      `Fee       : ${a.currency} ${Number(a.price).toFixed(2)}`,
      '',
      `Manage your appointment: ${env.APP_URL}/my/appointments/${a.id}`,
      '',
      settings.businessName,
      [settings.address, settings.phone].filter(Boolean).join(' · '),
    ]
      .join('\n')
      .trim();

    return await notify({
      userId: a.customer.userId,
      appointmentId: a.id,
      type,
      recipient: a.contactEmail,
      subject: tpl.subject(a, settings),
      body,
    });
  } catch (e) {
    console.error('[notifications] notifyAppointment failed', e);
    return null;
  }
}

/**
 * Sends reminders for active appointments starting within the configured
 * reminder window. Each appointment is reminded once (reminderSentAt).
 */
export async function sendDueReminders(now = new Date()) {
  const settings = await getSettings();
  const until = new Date(now.getTime() + settings.reminderHoursBefore * 3600_000);
  const due = await prisma.appointment.findMany({
    where: {
      deletedAt: null,
      status: { in: ['PENDING', 'CONFIRMED'] },
      reminderSentAt: null,
      startTime: { gt: now, lte: until },
    },
    select: { id: true },
    orderBy: { startTime: 'asc' },
    take: 200,
  });

  const counts = { due: due.length, sent: 0, skipped: 0, failed: 0 };
  for (const { id } of due) {
    // Avoid piling up records on every run: one SKIPPED record while e-mail
    // is not configured, and at most three attempts when the provider fails.
    const previous = await prisma.notification.count({ where: { appointmentId: id, type: 'REMINDER' } });
    if (previous > 0 && (!env.emailConfigured || previous >= 3)) {
      if (env.emailConfigured) counts.failed += 1;
      else counts.skipped += 1;
      continue;
    }
    const n = await notifyAppointment(id, 'REMINDER');
    if (n?.status === 'SENT') counts.sent += 1;
    else if (n?.status === 'SKIPPED') counts.skipped += 1;
    else counts.failed += 1;
    // Mark as processed only when the reminder was really sent, so that
    // reminders go out later if e-mail gets configured or recovers.
    if (n?.status === 'SENT') {
      await prisma.appointment.update({ where: { id }, data: { reminderSentAt: new Date() } });
    }
  }
  return { ...counts, emailConfigured: env.emailConfigured, windowHours: settings.reminderHoursBefore };
}
