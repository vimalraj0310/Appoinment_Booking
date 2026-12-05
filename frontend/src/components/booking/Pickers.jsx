// Date and time pickers driven by the availability API. Used by the booking
// wizard and by the reschedule dialog.
import { useEffect, useMemo, useState } from 'react';
import { CalendarX, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import api from '../../lib/api.js';
import { addDaysKey, fmtClock, fmtDateKey, todayKey } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { EmptyState, ErrorState, Spinner, cx } from '../ui/index.jsx';

const monthStart = (key) => `${key.slice(0, 7)}-01`;
const shiftMonth = (key, by) => {
  const d = new Date(`${monthStart(key)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
};
const daysInMonth = (key) => {
  const d = new Date(`${monthStart(key)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.getUTCDate();
};
const weekdayOf = (key) => new Date(`${key}T00:00:00Z`).getUTCDay();

/**
 * Month calendar. Days without free slots are disabled.
 *   <MonthPicker serviceId employeeId excludeAppointmentId value="YYYY-MM-DD" onChange unlimited />
 * `unlimited` (staff) does not stop at the "maximum advance booking" horizon.
 */
export function MonthPicker({ serviceId, employeeId, excludeAppointmentId, value, onChange, unlimited = false }) {
  const { settings } = useSettings();
  const today = todayKey();
  const [month, setMonth] = useState(monthStart(value || today));

  const horizon = addDaysKey(today, unlimited ? 365 : settings?.maxAdvanceBookingDays ?? 60);
  const first = month < today ? today : month;
  const last = `${month.slice(0, 7)}-${String(daysInMonth(month)).padStart(2, '0')}`;
  const inRange = first <= last;

  const { data, loading, error, reload } = useFetch(
    () => api.get('/availability/days', { serviceId, employeeId, excludeAppointmentId, from: first, to: last }),
    [serviceId, employeeId, excludeAppointmentId, first, last],
    { enabled: Boolean(serviceId) && inRange },
  );

  const available = useMemo(() => new Map((data?.days ?? []).map((d) => [d.date, d])), [data]);
  const cells = useMemo(() => {
    const blanks = Array.from({ length: weekdayOf(month) }, () => null);
    const days = Array.from({ length: daysInMonth(month) }, (_, i) => `${month.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`);
    return [...blanks, ...days];
  }, [month]);

  const canPrev = month > monthStart(today);
  const canNext = shiftMonth(month, 1) <= horizon;
  const anyAvailable = (data?.days ?? []).some((d) => d.available);

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={!canPrev} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30" aria-label="Previous month">
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900" aria-live="polite">
          {fmtDateKey(month, { month: 'long', year: 'numeric' })}
          {loading && <Spinner className="h-4 w-4" />}
        </div>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={!canNext} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-30" aria-label="Next month">
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={reload} compact />
      ) : (
        <>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-slate-500">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d} className="py-1.5">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((key, i) => {
              if (!key) return <div key={`blank-${i}`} />;
              const info = available.get(key);
              const enabled = Boolean(info?.available);
              const selected = value === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!enabled}
                  onClick={() => onChange(key)}
                  aria-pressed={selected}
                  aria-label={`${fmtDateKey(key, { weekday: 'long', day: 'numeric', month: 'long' })}${enabled ? `, ${info.slots} time slots available` : ', not available'}`}
                  className={cx(
                    'flex aspect-square max-h-14 flex-col items-center justify-center rounded-lg text-sm transition-colors',
                    selected
                      ? 'bg-brand-600 font-semibold text-white'
                      : enabled
                        ? 'bg-brand-50 font-medium text-brand-900 hover:bg-brand-100'
                        : 'text-slate-300',
                    key === today && !selected && 'ring-1 ring-inset ring-slate-300',
                  )}
                >
                  {Number(key.slice(8))}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-brand-50 ring-1 ring-inset ring-brand-200" />Available</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-brand-600" />Selected</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-white ring-1 ring-inset ring-slate-200" />Not available</span>
          </div>
          {!loading && data && !anyAvailable && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              No free appointments in this month. {canNext ? 'Try the next month.' : 'Bookings are not open further ahead yet.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}

const PERIODS = [
  { label: 'Morning', test: (h) => h < 12 },
  { label: 'Afternoon', test: (h) => h >= 12 && h < 17 },
  { label: 'Evening', test: (h) => h >= 17 },
];

/**
 * Free time slots of one date.
 *   <SlotGrid serviceId employeeId date value="HH:mm" onChange refreshKey />
 */
export function SlotGrid({ serviceId, employeeId, excludeAppointmentId, date, value, onChange, refreshKey = 0 }) {
  const { settings } = useSettings();
  const { data, loading, error, reload } = useFetch(
    () => api.get('/availability', { serviceId, employeeId, excludeAppointmentId, date }),
    [serviceId, employeeId, excludeAppointmentId, date, refreshKey],
    { enabled: Boolean(serviceId && date) },
  );
  const slots = data?.slots ?? [];

  // the chosen time may have been taken in the meantime
  useEffect(() => {
    if (data && value && !slots.some((s) => s.time === value)) onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!date) return <EmptyState icon={Clock} title="Choose a date first" compact />;
  if (loading) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }
  if (error) return <ErrorState message={error} onRetry={reload} compact />;
  if (slots.length === 0) {
    return <EmptyState icon={CalendarX} title="No free time slots" description="Everything is booked or the doctor is not available on this day. Please choose another date." compact />;
  }

  return (
    <div className="space-y-4">
      {PERIODS.map((period) => {
        const list = slots.filter((s) => period.test(Number(s.time.slice(0, 2))));
        if (!list.length) return null;
        return (
          <div key={period.label}>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{period.label}</h4>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
              {list.map((s) => (
                <button
                  key={s.time}
                  type="button"
                  onClick={() => onChange(s.time)}
                  aria-pressed={value === s.time}
                  className={cx(
                    'h-10 rounded-lg border text-sm font-medium tabular-nums transition-colors',
                    value === s.time ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand-500 hover:text-brand-700',
                  )}
                >
                  {fmtClock(s.time)}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <p className="text-xs text-slate-500">Times are shown in clinic time ({settings?.timezone ?? data?.timezone}).</p>
    </div>
  );
}
