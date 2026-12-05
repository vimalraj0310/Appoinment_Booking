import { DateTime } from 'luxon';

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const YMD = /^\d{4}-\d{2}-\d{2}$/;

export const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const fromMinutes = (mins) =>
  `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

/** Wall-clock date + minutes-from-midnight in `tz` -> UTC JS Date. */
export const zonedToUtc = (dateStr, minutes, tz) =>
  DateTime.fromISO(dateStr, { zone: tz })
    .startOf('day')
    .set({ hour: Math.floor(minutes / 60), minute: minutes % 60 })
    .toJSDate();

/** UTC bounds [start, end) of a calendar day in `tz`. */
export const dayBounds = (dateStr, tz) => {
  const start = DateTime.fromISO(dateStr, { zone: tz }).startOf('day');
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
};

/** "YYYY-MM-DD" of an instant as seen in `tz`. */
export const localDate = (date, tz) => DateTime.fromJSDate(date, { zone: tz }).toISODate();

/** Minutes from local midnight of an instant as seen in `tz`. */
export const localMinutes = (date, tz) => {
  const dt = DateTime.fromJSDate(date, { zone: tz });
  return dt.hour * 60 + dt.minute;
};

/** 0 = Sunday … 6 = Saturday for a "YYYY-MM-DD" date. */
export const dayOfWeek = (dateStr) => DateTime.fromISO(dateStr, { zone: 'utc' }).weekday % 7;

export const addDays = (dateStr, days) => DateTime.fromISO(dateStr, { zone: 'utc' }).plus({ days }).toISODate();

export const isValidDate = (dateStr) => YMD.test(dateStr) && DateTime.fromISO(dateStr, { zone: 'utc' }).isValid;

/** DATE columns are read/written by Prisma as UTC-midnight JS Dates. */
export const dateOnlyToDb = (dateStr) => new Date(`${dateStr}T00:00:00.000Z`);
export const dateOnlyFromDb = (date) => (date ? date.toISOString().slice(0, 10) : null);

/** Human readable date/time in the business time zone, for e-mails. */
export const formatDateTime = (date, tz) =>
  DateTime.fromJSDate(date, { zone: tz }).toFormat("cccc, d LLLL yyyy 'at' h:mm a");

/** Wall-clock ISO string without offset ("2026-12-05T10:30:00") in `tz`. */
export const toWallClock = (date, tz) =>
  DateTime.fromJSDate(date, { zone: tz }).toFormat("yyyy-LL-dd'T'HH:mm:ss");

export const isValidTimeZone = (tz) => DateTime.local().setZone(tz).isValid;
