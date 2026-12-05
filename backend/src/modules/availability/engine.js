// Pure availability calculations. No database access here, so every rule is
// unit-testable. All times are minutes from local midnight in the business
// time zone; ranges are half-open [start, end).

import { toMinutes } from '../../lib/time.js';

/**
 * Decides when a doctor works on one calendar date.
 *
 * Precedence (highest first):
 *   1. Holiday / unavailable date  -> not working
 *   2. Special working day         -> its hours replace the weekly schedule
 *                                     and the clinic's opening hours
 *   3. Weekly schedule             -> limited to the clinic's opening hours
 *
 * @returns {{ start: number, end: number } | null}
 */
export function resolveWorkingWindow({ date, weekly, specialDay, holidays = [], businessDay }) {
  if (holidays.some((h) => h.startDate <= date && date <= h.endDate)) return null;

  if (specialDay) {
    const start = toMinutes(specialDay.startTime);
    const end = toMinutes(specialDay.endTime);
    return start < end ? { start, end } : null;
  }

  if (!weekly || !weekly.isWorking) return null;
  if (!businessDay || !businessDay.isOpen) return null;

  const start = Math.max(toMinutes(weekly.startTime), toMinutes(businessDay.open));
  const end = Math.min(toMinutes(weekly.endTime), toMinutes(businessDay.close));
  return start < end ? { start, end } : null;
}

const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;

/**
 * Bookable start times inside a working window.
 *
 * A start time `t` is offered when
 *   - the treatment [t, t + duration) fits inside the working window,
 *   - it does not touch a break,
 *   - the blocked range [t, t + duration + buffer) does not overlap the
 *     blocked range of an existing appointment (which already includes that
 *     appointment's own buffer),
 *   - t is not earlier than `earliest`.
 *
 * @param {object} p
 * @param {{start:number,end:number}|null} p.window
 * @param {{start:number,end:number}[]} [p.breaks]
 * @param {{start:number,end:number}[]} [p.busy]   existing appointments incl. buffer
 * @param {number} p.duration  minutes
 * @param {number} [p.buffer]  minutes kept free after the appointment
 * @param {number} [p.interval] slot grid in minutes
 * @param {number} [p.earliest] earliest allowed start
 * @returns {number[]} start times in minutes from midnight
 */
export function computeSlots({ window, breaks = [], busy = [], duration, buffer = 0, interval = 15, earliest = 0 }) {
  if (!window || duration <= 0 || interval <= 0) return [];
  const slots = [];
  for (let t = window.start; t + duration <= window.end; t += interval) {
    if (t < earliest) continue;
    const end = t + duration;
    if (breaks.some((b) => overlaps(t, end, b.start, b.end))) continue;
    if (busy.some((x) => overlaps(t, end + buffer, x.start, x.end))) continue;
    slots.push(t);
  }
  return slots;
}
