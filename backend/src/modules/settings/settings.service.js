import { prisma } from '../../lib/prisma.js';

export const SETTINGS_ID = '00000000-0000-0000-0000-000000000001';

// Monday–Saturday 09:00–18:00, closed on Sunday.
export const DEFAULT_WORKING_HOURS = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  isOpen: dayOfWeek !== 0,
  open: '09:00',
  close: '18:00',
}));

export const DEFAULT_CANCELLATION_POLICY =
  'Appointments can be cancelled or rescheduled free of charge up to 24 hours before the scheduled time. ' +
  'Later cancellations must be made by contacting the clinic directly.';

/** Returns the single settings row, creating it with defaults on first use. */
export async function getSettings(db = prisma) {
  const existing = await db.businessSettings.findUnique({ where: { id: SETTINGS_ID } });
  if (existing) return existing;
  return db.businessSettings.upsert({
    where: { id: SETTINGS_ID },
    update: {},
    create: {
      id: SETTINGS_ID,
      workingHours: DEFAULT_WORKING_HOURS,
      cancellationPolicy: DEFAULT_CANCELLATION_POLICY,
    },
  });
}

export const mediaUrl = (id) => (id ? `/api/media/${id}` : null);

export const serializeSettings = (s) => ({
  businessName: s.businessName,
  logoId: s.logoId,
  logoUrl: mediaUrl(s.logoId),
  address: s.address,
  phone: s.phone,
  email: s.email,
  timezone: s.timezone,
  currency: s.currency,
  workingHours: s.workingHours,
  cancellationPolicy: s.cancellationPolicy,
  cancellationWindowHours: s.cancellationWindowHours,
  minAdvanceBookingMinutes: s.minAdvanceBookingMinutes,
  maxAdvanceBookingDays: s.maxAdvanceBookingDays,
  slotIntervalMinutes: s.slotIntervalMinutes,
  autoConfirmBookings: s.autoConfirmBookings,
  reminderHoursBefore: s.reminderHoursBefore,
  updatedAt: s.updatedAt,
});

export async function updateSettings(data) {
  await getSettings();
  return prisma.businessSettings.update({ where: { id: SETTINGS_ID }, data });
}
