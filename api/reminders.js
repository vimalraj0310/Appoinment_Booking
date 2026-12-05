// Private scheduled function (see "schedules" in vercel.json). It has no
// public URL: only Vercel's scheduler can invoke it, so no secret is needed.
// Reminders are idempotent – an appointment is reminded at most once.
import { handleSchedule } from '@vercel/schedules';
import { sendDueReminders } from '../backend/src/modules/notifications/notifications.service.js';

export const POST = handleSchedule(async (metadata) => {
  const result = await sendDueReminders();
  console.log(`[reminders] run ${metadata.executionId}`, JSON.stringify(result));
});
