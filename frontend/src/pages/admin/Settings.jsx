import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Save, XCircle } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { WEEKDAYS } from '../../lib/format.js';
import { useAction, useFetch } from '../../lib/hooks.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, CardHeader, ErrorState, ImageUpload, Input, PageHeader, PageLoader, Select, Textarea, Toggle } from '../../components/ui/index.jsx';

const TIME_INPUT =
  'h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30';

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60].map((m) => ({ value: String(m), label: `${m} minutes` }));
const CURRENCIES = [
  { value: 'INR', label: 'INR — Indian rupee' },
  { value: 'USD', label: 'USD — US dollar' },
  { value: 'EUR', label: 'EUR — Euro' },
  { value: 'GBP', label: 'GBP — British pound' },
  { value: 'AED', label: 'AED — UAE dirham' },
  { value: 'SGD', label: 'SGD — Singapore dollar' },
  { value: 'AUD', label: 'AUD — Australian dollar' },
];
const FALLBACK_ZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];

const timeZones = () => {
  try {
    const zones = Intl.supportedValuesOf('timeZone');
    if (zones.length) return zones;
  } catch {
    // older browsers: fall back to a short list
  }
  return FALLBACK_ZONES;
};

const NUMBER_FIELDS = ['minAdvanceBookingMinutes', 'maxAdvanceBookingDays', 'cancellationWindowHours', 'reminderHoursBefore'];

const toForm = (s) => ({
  businessName: s.businessName ?? '',
  logoId: s.logoId ?? null,
  logoUrl: s.logoUrl ?? null,
  address: s.address ?? '',
  phone: s.phone ?? '',
  email: s.email ?? '',
  timezone: s.timezone,
  currency: s.currency,
  workingHours: s.workingHours.map((d) => ({ ...d })),
  cancellationPolicy: s.cancellationPolicy ?? '',
  cancellationWindowHours: String(s.cancellationWindowHours),
  minAdvanceBookingMinutes: String(s.minAdvanceBookingMinutes),
  maxAdvanceBookingDays: String(s.maxAdvanceBookingDays),
  slotIntervalMinutes: String(s.slotIntervalMinutes),
  autoConfirmBookings: s.autoConfirmBookings,
  reminderHoursBefore: String(s.reminderHoursBefore),
});

function IntegrationRow({ name, configured, onText, offText, env }) {
  const Icon = configured ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${configured ? 'text-emerald-600' : 'text-slate-400'}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">
          {name} <span className={`ml-1 text-xs font-normal ${configured ? 'text-emerald-700' : 'text-slate-500'}`}>{configured ? 'Configured' : 'Not configured'}</span>
        </p>
        <p className="text-sm text-slate-600">{configured ? onText : offText}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Server environment variables: <code className="font-mono">{env}</code>
        </p>
      </div>
    </li>
  );
}

/** Clinic-wide settings: profile, opening hours, booking rules and regional options. */
export default function Settings() {
  const toast = useToast();
  const { apply } = useSettings();
  const { data, loading, error, reload } = useFetch(() => api.get('/settings'), []);
  const [form, setForm] = useState(null);
  const [integrations, setIntegrations] = useState(null);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const zones = useMemo(timeZones, []);

  useEffect(() => {
    if (!data) return;
    setForm(toForm(data));
    setIntegrations(data.integrations ?? null);
  }, [data]);

  if (loading && !form) return <PageLoader label="Loading settings…" />;
  if (error && !form) {
    return (
      <>
        <PageHeader title="Settings" />
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      </>
    );
  }
  if (!form) return null;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setDay = (dayOfWeek, patch) => setForm((f) => ({ ...f, workingHours: f.workingHours.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, ...patch } : d)) }));

  const validate = () => {
    const found = {};
    if (!form.businessName.trim()) found.businessName = 'Enter the clinic name';
    for (const key of NUMBER_FIELDS) {
      const n = Number(form[key]);
      if (form[key] === '' || !Number.isInteger(n) || n < 0) found[key] = 'Enter a whole number, 0 or more';
    }
    if (!found.maxAdvanceBookingDays && Number(form.maxAdvanceBookingDays) < 1) found.maxAdvanceBookingDays = 'Must be at least 1 day';
    for (const d of form.workingHours) {
      if (d.isOpen && (!d.open || !d.close || d.close <= d.open)) {
        found.workingHours = `${WEEKDAYS[d.dayOfWeek]}: the closing time must be after the opening time.`;
        break;
      }
    }
    return found;
  };

  const submit = (e) => {
    e.preventDefault();
    setFormError(null);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) {
      setFormError('Please correct the highlighted fields.');
      return;
    }
    const { logoUrl, ...rest } = form;
    const body = {
      ...rest,
      logoId: form.logoId || null,
      // closed days keep valid placeholder hours
      workingHours: form.workingHours.map((d) => {
        const valid = d.open && d.close && d.close > d.open;
        return { dayOfWeek: d.dayOfWeek, isOpen: d.isOpen, open: valid ? d.open : '09:00', close: valid ? d.close : '17:00' };
      }),
      cancellationWindowHours: Number(form.cancellationWindowHours),
      minAdvanceBookingMinutes: Number(form.minAdvanceBookingMinutes),
      maxAdvanceBookingDays: Number(form.maxAdvanceBookingDays),
      slotIntervalMinutes: Number(form.slotIntervalMinutes),
      reminderHoursBefore: Number(form.reminderHoursBefore),
    };
    run(async () => {
      try {
        const { data: saved } = await api.put('/settings', body);
        // the PUT response has no `integrations`; keep the ones we loaded
        const merged = { ...saved, integrations: saved.integrations ?? integrations };
        apply(merged);
        setForm(toForm(merged));
        toast.success('Settings saved.');
      } catch (err) {
        const fe = fieldErrors(err);
        setErrors(fe);
        setFormError(Object.keys(fe).length ? 'Please correct the highlighted fields.' : errorMessage(err));
      }
    });
  };

  // server-side errors for nested fields arrive as e.g. "workingHours.2.close"
  const hoursError = errors.workingHours ?? Object.entries(errors).find(([k]) => k.startsWith('workingHours'))?.[1];

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader
        title="Settings"
        description="Clinic profile, opening hours and the rules that apply to every booking."
        actions={<Button type="submit" icon={Save} loading={busy}>Save settings</Button>}
      />
      {formError && <Alert className="mb-5">{formError}</Alert>}

      <div className="space-y-5">
        <Card>
          <CardHeader title="Business profile" description="Shown to patients on the website and in e-mails." />
          <div className="mt-4 space-y-4">
            <ImageUpload label="Logo" value={form.logoId} url={form.logoUrl} onChange={(id, url) => setForm((f) => ({ ...f, logoId: id, logoUrl: url }))} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Clinic name" required value={form.businessName} onChange={set('businessName')} error={errors.businessName} maxLength={120} wrapperClassName="sm:col-span-2" />
              <Input label="Phone" type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} />
              <Input label="E-mail" type="email" value={form.email} onChange={set('email')} error={errors.email} />
            </div>
            <Textarea label="Address" rows={2} value={form.address} onChange={set('address')} error={errors.address} maxLength={500} />
          </div>
        </Card>

        <Card>
          <CardHeader title="Opening hours" description="Appointments can only be booked inside these hours, unless a doctor has a special working day." />
          {hoursError && <Alert className="mt-4">{hoursError}</Alert>}
          <div className="mt-4 divide-y divide-slate-100">
            {DAY_ORDER.map((dow) => {
              const day = form.workingHours.find((d) => d.dayOfWeek === dow);
              if (!day) return null;
              return (
                <div key={dow} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex w-full items-center justify-between gap-3 sm:w-44">
                    <span className="text-sm font-medium text-slate-900">{WEEKDAYS[dow]}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">{day.isOpen ? 'Open' : 'Closed'}</span>
                      <Toggle aria-label={`Open on ${WEEKDAYS[dow]}`} checked={day.isOpen} onChange={(v) => setDay(dow, { isOpen: v })} />
                    </span>
                  </div>
                  {day.isOpen ? (
                    <div className="flex items-center gap-2">
                      <input type="time" aria-label={`${WEEKDAYS[dow]} opens`} className={TIME_INPUT} value={day.open} onChange={(e) => setDay(dow, { open: e.target.value })} />
                      <span className="text-sm text-slate-400">to</span>
                      <input type="time" aria-label={`${WEEKDAYS[dow]} closes`} className={TIME_INPUT} value={day.close} onChange={(e) => setDay(dow, { close: e.target.value })} />
                    </div>
                  ) : (
                    <span className="text-sm text-slate-400">Closed all day</span>
                  )}
                </div>
              );
            })}
          </div>
        </Card>

        <Card>
          <CardHeader title="Booking rules" />
          <div className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Input label="Minimum notice (minutes)" required type="number" min="0" step="1" value={form.minAdvanceBookingMinutes} onChange={set('minAdvanceBookingMinutes')} error={errors.minAdvanceBookingMinutes} hint="How soon before the start a slot can still be booked." />
              <Input label="Book ahead up to (days)" required type="number" min="1" step="1" value={form.maxAdvanceBookingDays} onChange={set('maxAdvanceBookingDays')} error={errors.maxAdvanceBookingDays} />
              <Select label="Time slot interval" required value={form.slotIntervalMinutes} onChange={set('slotIntervalMinutes')} error={errors.slotIntervalMinutes} options={SLOT_INTERVALS} />
              <Input label="Free cancellation until (hours before)" required type="number" min="0" step="1" value={form.cancellationWindowHours} onChange={set('cancellationWindowHours')} error={errors.cancellationWindowHours} hint="Patients cannot cancel or reschedule later than this." />
              <Input label="Send reminder (hours before)" required type="number" min="0" step="1" value={form.reminderHoursBefore} onChange={set('reminderHoursBefore')} error={errors.reminderHoursBefore} />
            </div>
            <Toggle
              label="Confirm bookings automatically"
              description="When off, new bookings stay pending until a staff member confirms them."
              checked={form.autoConfirmBookings}
              onChange={(v) => setForm((f) => ({ ...f, autoConfirmBookings: v }))}
            />
            <Textarea label="Cancellation policy" rows={4} value={form.cancellationPolicy} onChange={set('cancellationPolicy')} error={errors.cancellationPolicy} maxLength={2000} hint="Shown to patients while booking." />
          </div>
        </Card>

        <Card>
          <CardHeader title="Regional" description="All appointment times are shown in the clinic's time zone." />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Select
              label="Time zone"
              required
              value={form.timezone}
              onChange={set('timezone')}
              error={errors.timezone}
              options={(zones.includes(form.timezone) ? zones : [form.timezone, ...zones]).map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))}
              hint="Changing this shifts how existing working hours map to real time."
            />
            <Select
              label="Currency"
              required
              value={form.currency}
              onChange={set('currency')}
              error={errors.currency}
              options={CURRENCIES.some((c) => c.value === form.currency) ? CURRENCIES : [{ value: form.currency, label: form.currency }, ...CURRENCIES]}
            />
          </div>
        </Card>

        <Card>
          <CardHeader title="Integrations" description="Read-only. These are switched on with environment variables on the server, never from this page." />
          {integrations ? (
            <ul className="mt-4 divide-y divide-slate-100">
              <IntegrationRow
                name="E-mail (SMTP)"
                configured={Boolean(integrations.email)}
                onText="Booking confirmations, reminders and password-reset e-mails are sent."
                offText="No e-mails are sent. Notifications are recorded as “not sent” and shown in the app only."
                env="SMTP_*"
              />
              <IntegrationRow
                name="Online payments (Razorpay)"
                configured={Boolean(integrations.onlinePayments)}
                onText="Patients can pay online while booking."
                offText="Patients can only choose “Pay at clinic”."
                env="RAZORPAY_*"
              />
            </ul>
          ) : (
            <p className="mt-4 text-sm text-slate-500">Integration status is unavailable.</p>
          )}
        </Card>
      </div>

      <div className="mt-5 flex justify-end">
        <Button type="submit" icon={Save} loading={busy}>Save settings</Button>
      </div>
    </form>
  );
}
