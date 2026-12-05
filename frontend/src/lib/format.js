// Formatting helpers. All dates are shown in the clinic's time zone (from
// business settings), not the browser's, so staff and patients always see
// the same clock time.

let timezone = 'Asia/Kolkata';
let currency = 'INR';

export const setLocale = (settings) => {
  if (settings?.timezone) timezone = settings.timezone;
  if (settings?.currency) currency = settings.currency;
};
export const getTimezone = () => timezone;

const fmt = (options) => new Intl.DateTimeFormat('en-IN', { timeZone: timezone, ...options });
const toDate = (value) => (value instanceof Date ? value : new Date(value));
const safe = (value, fn) => {
  if (!value) return '—';
  const d = toDate(value);
  return Number.isNaN(d.getTime()) ? '—' : fn(d);
};

export const fmtDate = (v) => safe(v, (d) => fmt({ day: '2-digit', month: 'short', year: 'numeric' }).format(d));
export const fmtDateLong = (v) =>
  safe(v, (d) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d));
export const fmtTime = (v) =>
  safe(v, (d) => fmt({ hour: 'numeric', minute: '2-digit', hour12: true }).format(d).toUpperCase());
export const fmtDateTime = (v) => safe(v, (d) => `${fmtDate(d)}, ${fmtTime(d)}`);
export const fmtTimeRange = (start, end) => `${fmtTime(start)} – ${fmtTime(end)}`;

/** "YYYY-MM-DD" of an instant in the clinic time zone. */
export const dateKey = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(toDate(value));
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
export const todayKey = () => dateKey(new Date());

/** Calendar arithmetic on "YYYY-MM-DD" strings (no time zone involved). */
export const addDaysKey = (key, days) => {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Formats a plain "YYYY-MM-DD" (date of birth, holiday, …). */
export const fmtDateKey = (key, options = { day: '2-digit', month: 'short', year: 'numeric' }) => {
  if (!key) return '—';
  const d = new Date(`${key}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? '—' : new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(d);
};

/** "14:30" -> "2:30 PM" */
export const fmtClock = (hhmm) => {
  if (!hhmm) return '—';
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

export const fmtMoney = (amount, code = currency) => {
  const n = Number(amount ?? 0);
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${code} ${n.toFixed(2)}`;
  }
};

export const fmtNumber = (n) => new Intl.NumberFormat('en-IN').format(Number(n ?? 0));

/** Compact axis labels: 12,500 -> "12.5K" */
export const fmtCompact = (n) =>
  new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n ?? 0));

export const fmtDuration = (minutes) => {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
};

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const initials = (name = '') =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

/* ----------------------------- status vocabulary ----------------------------- */
// `color` is the validated chart colour for that status (also used on the
// calendar); `badge` are the Tailwind classes of the pill. A status is never
// shown by colour alone – the label is always printed.

export const APPOINTMENT_STATUS = {
  PENDING: { label: 'Pending', color: '#f2a600', badge: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  CONFIRMED: { label: 'Confirmed', color: '#257de0', badge: 'bg-blue-50 text-blue-700 ring-blue-600/20' },
  COMPLETED: { label: 'Completed', color: '#008a17', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  CANCELLED: { label: 'Cancelled', color: '#ec4647', badge: 'bg-red-50 text-red-700 ring-red-600/20' },
  NO_SHOW: { label: 'No-show', color: '#6a4ce2', badge: 'bg-violet-50 text-violet-700 ring-violet-600/20' },
};
export const APPOINTMENT_STATUS_ORDER = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];

export const PAYMENT_STATUS = {
  PENDING: { label: 'Unpaid', badge: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  PAID: { label: 'Paid', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  FAILED: { label: 'Failed', badge: 'bg-red-50 text-red-700 ring-red-600/20' },
  CANCELLED: { label: 'Cancelled', badge: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
  REFUNDED: { label: 'Refunded', badge: 'bg-violet-50 text-violet-700 ring-violet-600/20' },
  NONE: { label: '—', badge: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
};

export const REFUND_STATUS = {
  NONE: { label: 'No refund', badge: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
  REQUESTED: { label: 'Refund due', badge: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
  PROCESSED: { label: 'Refunded', badge: 'bg-violet-50 text-violet-700 ring-violet-600/20' },
  FAILED: { label: 'Refund failed', badge: 'bg-red-50 text-red-700 ring-red-600/20' },
};

export const NOTIFICATION_STATUS = {
  PENDING: { label: 'Queued', badge: 'bg-slate-100 text-slate-600 ring-slate-500/20' },
  SENT: { label: 'E-mail sent', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
  FAILED: { label: 'E-mail failed', badge: 'bg-red-50 text-red-700 ring-red-600/20' },
  SKIPPED: { label: 'Not e-mailed', badge: 'bg-amber-50 text-amber-800 ring-amber-600/20' },
};

export const NOTIFICATION_TYPE = {
  BOOKING_CONFIRMATION: 'Booking received',
  APPOINTMENT_CONFIRMED: 'Appointment confirmed',
  CANCELLATION: 'Cancellation',
  RESCHEDULE: 'Rescheduled',
  REMINDER: 'Reminder',
  PASSWORD_RESET: 'Password reset',
};

export const PAYMENT_METHOD = { CASH: 'Pay at clinic', ONLINE: 'Online' };
