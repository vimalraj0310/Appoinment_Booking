// Unit tests for the pure availability engine (no database).
import { describe, expect, it } from 'vitest';
import { computeSlots, resolveWorkingWindow } from '../src/modules/availability/engine.js';
import { fromMinutes } from '../src/lib/time.js';

const m = (hhmm) => {
  const [h, min] = hhmm.split(':').map(Number);
  return h * 60 + min;
};
const times = (slots) => slots.map(fromMinutes);
const open = { isOpen: true, open: '09:00', close: '18:00' };
const weekly = { isWorking: true, startTime: '09:00', endTime: '17:00' };

describe('resolveWorkingWindow', () => {
  it('uses the weekly schedule on a normal day', () => {
    expect(resolveWorkingWindow({ date: '2030-01-07', weekly, businessDay: open })).toEqual({ start: m('09:00'), end: m('17:00') });
  });

  it('is limited to the clinic opening hours', () => {
    const w = resolveWorkingWindow({
      date: '2030-01-07',
      weekly: { isWorking: true, startTime: '07:00', endTime: '21:00' },
      businessDay: { isOpen: true, open: '10:00', close: '16:00' },
    });
    expect(w).toEqual({ start: m('10:00'), end: m('16:00') });
  });

  it('returns null on a day off, when the clinic is closed, or without a schedule', () => {
    expect(resolveWorkingWindow({ date: '2030-01-07', weekly: { ...weekly, isWorking: false }, businessDay: open })).toBeNull();
    expect(resolveWorkingWindow({ date: '2030-01-07', weekly, businessDay: { ...open, isOpen: false } })).toBeNull();
    expect(resolveWorkingWindow({ date: '2030-01-07', weekly: undefined, businessDay: open })).toBeNull();
  });

  it('returns null during a holiday (inclusive range)', () => {
    const holidays = [{ startDate: '2030-01-07', endDate: '2030-01-09' }];
    for (const date of ['2030-01-07', '2030-01-08', '2030-01-09']) {
      expect(resolveWorkingWindow({ date, weekly, holidays, businessDay: open })).toBeNull();
    }
    expect(resolveWorkingWindow({ date: '2030-01-10', weekly, holidays, businessDay: open })).not.toBeNull();
  });

  it('a special working day overrides a day off and the clinic hours', () => {
    const w = resolveWorkingWindow({
      date: '2030-01-06',
      weekly: { ...weekly, isWorking: false },
      specialDay: { startTime: '10:00', endTime: '14:00' },
      businessDay: { ...open, isOpen: false },
    });
    expect(w).toEqual({ start: m('10:00'), end: m('14:00') });
  });

  it('a holiday wins over a special working day', () => {
    const w = resolveWorkingWindow({
      date: '2030-01-06',
      weekly,
      specialDay: { startTime: '10:00', endTime: '14:00' },
      holidays: [{ startDate: '2030-01-06', endDate: '2030-01-06' }],
      businessDay: open,
    });
    expect(w).toBeNull();
  });
});

describe('computeSlots', () => {
  const window = { start: m('09:00'), end: m('11:00') };

  it('creates slots on the interval grid that fit inside the window', () => {
    expect(times(computeSlots({ window, duration: 30, interval: 30 }))).toEqual(['09:00', '09:30', '10:00', '10:30']);
    // 45 minutes: the 10:30 start would end at 11:15, after closing
    expect(times(computeSlots({ window, duration: 45, interval: 15 }))).toEqual(['09:00', '09:15', '09:30', '09:45', '10:00', '10:15']);
  });

  it('returns nothing without a window or when the service is longer than the window', () => {
    expect(computeSlots({ window: null, duration: 30 })).toEqual([]);
    expect(computeSlots({ window, duration: 180 })).toEqual([]);
  });

  it('never overlaps a break', () => {
    const slots = times(
      computeSlots({
        window: { start: m('12:00'), end: m('15:00') },
        breaks: [{ start: m('13:00'), end: m('14:00') }],
        duration: 30,
        interval: 30,
      }),
    );
    expect(slots).toEqual(['12:00', '12:30', '14:00', '14:30']);
  });

  it('never overlaps an existing appointment', () => {
    const slots = times(computeSlots({ window, busy: [{ start: m('09:30'), end: m('10:00') }], duration: 30, interval: 15 }));
    expect(slots).toEqual(['09:00', '10:00', '10:15', '10:30']);
  });

  it('keeps the buffer free after an existing appointment', () => {
    // existing 09:30–10:00 with a 15 minute buffer blocks until 10:15
    const slots = times(computeSlots({ window, busy: [{ start: m('09:30'), end: m('10:15') }], duration: 30, interval: 15 }));
    expect(slots).toEqual(['09:00', '10:15', '10:30']);
  });

  it('keeps the buffer free before an existing appointment', () => {
    // new 30 min + 15 min buffer must end before the 10:00 appointment
    const slots = times(
      computeSlots({ window, busy: [{ start: m('10:00'), end: m('10:30') }], duration: 30, buffer: 15, interval: 15 }),
    );
    expect(slots).toEqual(['09:00', '09:15', '10:30']);
  });

  it('the buffer may run past closing time but the treatment may not', () => {
    const slots = times(computeSlots({ window, duration: 30, buffer: 30, interval: 30 }));
    expect(slots.at(-1)).toBe('10:30');
  });

  it('respects the earliest allowed start', () => {
    expect(times(computeSlots({ window, duration: 30, interval: 30, earliest: m('10:00') }))).toEqual(['10:00', '10:30']);
  });

  it('a fully booked day has no slots', () => {
    expect(computeSlots({ window, busy: [{ start: m('09:00'), end: m('11:00') }], duration: 30 })).toEqual([]);
  });
});
