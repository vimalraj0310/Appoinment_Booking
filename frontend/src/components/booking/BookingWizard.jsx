// Multi-step appointment booking.
//   1 Service  2 Doctor  3 Date  4 Time  5 Details  6 Review  7 Confirmation
//
// mode="patient": public page; steps 1–4 work without an account, step 5
//                 asks the visitor to sign in (the draft survives the detour).
// mode="admin":   the clinic books on behalf of a patient.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  LogIn,
  Search,
  Stethoscope,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import api, { errorCode, errorMessage, fieldErrors } from '../../lib/api.js';
import { fmtClock, fmtDateKey, fmtDuration, fmtMoney, PAYMENT_METHOD } from '../../lib/format.js';
import { useDebounced, useFetch } from '../../lib/hooks.js';
import { payOnline } from '../../lib/razorpay.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Avatar, Button, Card, EmptyState, ErrorState, Input, PageLoader, SearchInput, Select, Spinner, StatusBadge, Textarea, cx } from '../ui/index.jsx';
import { MonthPicker, SlotGrid } from './Pickers.jsx';

const STEPS = ['Service', 'Doctor', 'Date', 'Time', 'Details', 'Review'];
const DRAFT_KEY = 'booking-draft-v1';
const EMPTY = {
  step: 1,
  service: null,
  employee: null, // null = any available doctor
  employeeChosen: false,
  date: null,
  time: null,
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  customerNotes: '',
  paymentMethod: 'CASH',
  customer: null, // admin mode: the selected patient
};

const loadDraft = (mode) => {
  if (mode !== 'patient') return EMPTY;
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    return saved ? { ...EMPTY, ...saved } : EMPTY;
  } catch {
    return EMPTY;
  }
};

function Stepper({ step }) {
  return (
    <>
      <p className="text-sm font-medium text-slate-600 sm:hidden">
        Step {step} of {STEPS.length}: <span className="text-slate-900">{STEPS[step - 1]}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 sm:hidden" aria-hidden="true">
        <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${(step / STEPS.length) * 100}%` }} />
      </div>
      <ol className="hidden items-center sm:flex" aria-label="Booking progress">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < step;
          const current = n === step;
          return (
            <li key={label} className={cx('flex items-center', n < STEPS.length && 'flex-1')} aria-current={current ? 'step' : undefined}>
              <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold', done ? 'bg-brand-600 text-white' : current ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-slate-200 text-slate-500')}>
                {done ? <Check className="h-4 w-4" aria-hidden="true" /> : n}
              </span>
              <span className={cx('ml-2 text-sm font-medium', current ? 'text-slate-900' : done ? 'text-slate-700' : 'text-slate-400')}>{label}</span>
              {n < STEPS.length && <span className={cx('mx-3 h-px flex-1', done ? 'bg-brand-600' : 'bg-slate-200')} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </>
  );
}

function OptionCard({ selected, onClick, children, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cx(
        'w-full rounded-xl border bg-white p-4 text-left transition-all',
        selected ? 'border-brand-600 ring-2 ring-brand-600/20' : 'border-slate-200 hover:border-brand-400 hover:shadow-sm',
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------ step 1: service ------------------------------ */

function ServiceStep({ value, onSelect }) {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const q = useDebounced(search);
  const services = useFetch(() => api.get('/services', { pageSize: 100, search: q, categoryId }), [q, categoryId]);
  const categories = useFetch(() => api.get('/categories'), []);

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <SearchInput value={search} onChange={setSearch} placeholder="Search services…" className="flex-1" label="Search services" />
        <Select
          aria-label="Department"
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          placeholder="All departments"
          options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          wrapperClassName="sm:w-56"
        />
      </div>
      {services.loading ? (
        <PageLoader label="Loading services…" />
      ) : services.error ? (
        <ErrorState message={services.error} onRetry={services.reload} />
      ) : services.data.length === 0 ? (
        <EmptyState icon={Search} title="No services found" description={search || categoryId ? 'Try a different search or department.' : 'The clinic has not published any services yet.'} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {services.data.map((s) => (
            <OptionCard key={s.id} selected={value?.id === s.id} onClick={() => onSelect(s)}>
              <div className="flex gap-3">
                {s.imageUrl ? (
                  <img src={s.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                    <Stethoscope className="h-7 w-7" aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  {s.category && <p className="text-xs font-medium text-brand-700">{s.category.name}</p>}
                  <p className="font-semibold text-slate-900">{s.name}</p>
                  {s.description && <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{s.description}</p>}
                  <div className="mt-2 flex items-center gap-3 text-sm">
                    <span className="inline-flex items-center gap-1 text-slate-600"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{fmtDuration(s.durationMinutes)}</span>
                    <span className="font-semibold text-slate-900">{s.price === 0 ? 'Free' : fmtMoney(s.price)}</span>
                  </div>
                </div>
              </div>
            </OptionCard>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ step 2: doctor ------------------------------ */

function DoctorStep({ service, value, chosen, onSelect }) {
  const doctors = useFetch(() => api.get('/employees', { serviceId: service.id, pageSize: 100 }), [service.id]);
  if (doctors.loading) return <PageLoader label="Loading doctors…" />;
  if (doctors.error) return <ErrorState message={doctors.error} onRetry={doctors.reload} />;
  if (doctors.data.length === 0) {
    return <EmptyState icon={Users} title="No doctor available" description="No doctor currently offers this service. Please choose another service or contact the clinic." />;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <OptionCard selected={chosen && !value} onClick={() => onSelect(null)} className="sm:col-span-2">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Users className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className="font-semibold text-slate-900">Any available doctor</p>
            <p className="text-sm text-slate-500">Shows the most time slots. We assign a doctor who is free at the time you choose.</p>
          </div>
        </div>
      </OptionCard>
      {doctors.data.map((d) => (
        <OptionCard key={d.id} selected={value?.id === d.id} onClick={() => onSelect(d)}>
          <div className="flex items-start gap-3">
            <Avatar name={d.name} src={d.avatarUrl} size="lg" />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900">Dr. {d.name}</p>
              {d.title && <p className="text-sm text-slate-600">{d.title}</p>}
              {d.qualification && <p className="text-xs text-slate-500">{d.qualification}</p>}
              {d.bio && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{d.bio}</p>}
            </div>
          </div>
        </OptionCard>
      ))}
    </div>
  );
}

/* ------------------------------ step 5: details ------------------------------ */

function PatientPicker({ value, onSelect }) {
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const patients = useFetch(() => api.get('/customers', { search: q, pageSize: 8, isActive: 'true' }), [q]);
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">Patient <span className="text-red-500">*</span></p>
      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-300 bg-brand-50/60 p-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={value.name} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-slate-900">{value.name}</p>
              <p className="truncate text-xs text-slate-500">{value.email} · {value.phone}</p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onSelect(null)}>Change</Button>
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200">
          <div className="border-b border-slate-200 p-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by name, e-mail or phone…" label="Search patients" />
          </div>
          <div className="max-h-56 overflow-y-auto">
            {patients.loading ? (
              <div className="flex justify-center py-6"><Spinner /></div>
            ) : patients.error ? (
              <p className="p-4 text-sm text-red-600">{patients.error}</p>
            ) : patients.data.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">
                No patient found. <Link to="/admin/patients" className="font-medium text-brand-700 underline">Register a new patient</Link> first.
              </p>
            ) : (
              patients.data.map((p) => (
                <button key={p.id} type="button" onClick={() => onSelect(p)} className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-slate-50">
                  <Avatar name={p.name} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
                    <span className="block truncate text-xs text-slate-500">{p.email} · {p.phone}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DetailsStep({ mode, draft, update, errors }) {
  const { settings } = useSettings();
  const online = Boolean(settings?.integrations?.onlinePayments);
  const free = draft.service.price === 0;

  return (
    <div className="space-y-5">
      {mode === 'admin' && (
        <PatientPicker
          value={draft.customer}
          onSelect={(p) =>
            update({ customer: p, contactName: p?.name ?? '', contactPhone: p?.phone ?? '', contactEmail: p?.email ?? '' })
          }
        />
      )}
      {(mode === 'patient' || draft.customer) && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Patient name" required value={draft.contactName} onChange={(e) => update({ contactName: e.target.value })} error={errors.contactName} autoComplete="name" wrapperClassName="sm:col-span-2" hint={mode === 'patient' ? 'Booking for a family member? Enter their name here.' : undefined} />
            <Input label="Phone" type="tel" required value={draft.contactPhone} onChange={(e) => update({ contactPhone: e.target.value })} error={errors.contactPhone} autoComplete="tel" placeholder="+91 98765 43210" />
            <Input label="E-mail" type="email" required value={draft.contactEmail} onChange={(e) => update({ contactEmail: e.target.value })} error={errors.contactEmail} autoComplete="email" />
          </div>
          <Textarea label="Reason for visit" value={draft.customerNotes} onChange={(e) => update({ customerNotes: e.target.value })} error={errors.customerNotes} maxLength={1000} placeholder="Briefly describe your symptoms or what you need (optional)" />

          {!free && (
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-slate-700">Payment</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <OptionCard selected={draft.paymentMethod === 'CASH'} onClick={() => update({ paymentMethod: 'CASH' })}>
                  <div className="flex items-center gap-3">
                    <Wallet className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Pay at the clinic</p>
                      <p className="text-xs text-slate-500">Cash at reception on the day of the visit.</p>
                    </div>
                  </div>
                </OptionCard>
                <OptionCard
                  selected={draft.paymentMethod === 'ONLINE'}
                  onClick={() => online && update({ paymentMethod: 'ONLINE' })}
                  className={!online ? 'cursor-not-allowed opacity-60 hover:border-slate-200 hover:shadow-none' : ''}
                >
                  <div className="flex items-center gap-3">
                    <CreditCard className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Pay online</p>
                      <p className="text-xs text-slate-500">
                        {online ? 'Card, UPI or net banking through Razorpay, right after booking.' : 'Not available: online payments are not set up for this clinic.'}
                      </p>
                    </div>
                  </div>
                </OptionCard>
              </div>
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}

function SignInPrompt() {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700">
        <LogIn className="h-6 w-6" aria-hidden="true" />
      </span>
      <h3 className="mt-3 text-base font-semibold text-slate-900">Sign in to continue</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-slate-600">
        Your selection is saved. Sign in or create a free account so you can manage, reschedule or cancel this appointment later.
      </p>
      <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
        <Button to="/login" state={{ from: '/book' }} icon={LogIn}>Sign in</Button>
        <Button to="/register" state={{ from: '/book' }} variant="secondary" icon={UserPlus}>Create account</Button>
      </div>
    </div>
  );
}

/* ------------------------------ summary sidebar ------------------------------ */

function Summary({ draft }) {
  const rows = [
    ['Service', draft.service?.name],
    ['Doctor', draft.service && draft.employeeChosen ? (draft.employee ? `Dr. ${draft.employee.name}` : 'Any available doctor') : null],
    ['Date', draft.date ? fmtDateKey(draft.date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : null],
    ['Time', draft.time ? fmtClock(draft.time) : null],
    ['Duration', draft.service ? fmtDuration(draft.service.durationMinutes) : null],
  ];
  return (
    <Card className="lg:sticky lg:top-24">
      <h2 className="text-sm font-semibold text-slate-900">Your appointment</h2>
      <dl className="mt-3 space-y-2.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-slate-500">{label}</dt>
            <dd className={cx('text-right', value ? 'font-medium text-slate-900' : 'text-slate-300')}>{value ?? '—'}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t border-slate-200 pt-2.5">
          <dt className="font-medium text-slate-700">Consultation fee</dt>
          <dd className="font-semibold text-slate-900">{draft.service ? (draft.service.price === 0 ? 'Free' : fmtMoney(draft.service.price)) : '—'}</dd>
        </div>
      </dl>
    </Card>
  );
}

/* ------------------------------- confirmation ------------------------------- */

function Confirmation({ appointment, mode, onRestart }) {
  const toast = useToast();
  const { settings } = useSettings();
  const [payment, setPayment] = useState(appointment.payment);
  const [paying, setPaying] = useState(false);
  const wantsOnline = payment?.method === 'ONLINE' && payment?.status === 'PENDING';

  const pay = async () => {
    setPaying(true);
    try {
      const result = await payOnline(appointment.id);
      if (result.paid) {
        setPayment(result.payment);
        toast.success('Payment received. Thank you!');
      } else {
        toast.info('Payment was not completed. You can pay later from your appointment page or at the clinic.');
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setPaying(false);
    }
  };

  const detailPath = mode === 'admin' ? '/admin/appointments' : `/my/appointments/${appointment.id}`;
  return (
    <Card className="mx-auto max-w-2xl text-center">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-slate-900">
        {appointment.status === 'CONFIRMED' ? 'Appointment confirmed' : 'Appointment request received'}
      </h2>
      <p className="mt-1 text-sm text-slate-600">
        {appointment.status === 'CONFIRMED'
          ? 'The appointment is booked.'
          : 'The clinic will review and confirm it shortly. You can follow the status under “My appointments”.'}
      </p>

      <div className="mt-5 rounded-xl bg-slate-50 p-4">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Booking reference</p>
        <p className="mt-1 select-all font-mono text-2xl font-semibold tracking-wide text-slate-900" data-testid="booking-reference">{appointment.reference}</p>
        <div className="mt-2 flex justify-center"><StatusBadge status={appointment.status} /></div>
      </div>

      <dl className="mt-5 grid gap-3 text-left text-sm sm:grid-cols-2">
        {[
          ['Service', appointment.service.name],
          ['Doctor', `Dr. ${appointment.employee.name}`],
          ['Date', fmtDateKey(appointment.dateKey, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })],
          ['Time', fmtClock(appointment.timeKey)],
          ['Patient', appointment.contactName],
          ['Fee', appointment.price === 0 ? 'Free' : `${fmtMoney(appointment.price, appointment.currency)} · ${payment?.status === 'PAID' ? 'Paid' : PAYMENT_METHOD[payment?.method] ?? ''}`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 px-3 py-2">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="font-medium text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>

      {wantsOnline && (
        <Alert tone="warning" className="mt-5 text-left" title="Payment pending">
          Complete the online payment now, or pay at the clinic on the day of your visit.
          <div className="mt-3">
            <Button icon={CreditCard} onClick={pay} loading={paying}>Pay {fmtMoney(appointment.price, appointment.currency)} now</Button>
          </div>
        </Alert>
      )}

      {!settings?.integrations?.email && (
        <p className="mt-4 text-xs text-slate-500">
          Please note the reference number: confirmation e-mails are not enabled for this clinic, so no e-mail was sent.
        </p>
      )}

      <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
        <Button to={detailPath} icon={CalendarCheck}>{mode === 'admin' ? 'Go to appointments' : 'View appointment'}</Button>
        <Button variant="secondary" onClick={onRestart}>Book another</Button>
      </div>
    </Card>
  );
}

/* ---------------------------------- wizard ---------------------------------- */

export default function BookingWizard({ mode = 'patient' }) {
  const { user, initialising } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [draft, setDraft] = useState(() => loadDraft(mode));
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [slotRefresh, setSlotRefresh] = useState(0);
  const [booked, setBooked] = useState(null);

  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const goTo = (step) => {
    update({ step });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // keep the draft across the sign-in detour (patient mode only)
  useEffect(() => {
    if (mode === 'patient' && !booked) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft, mode, booked]);

  // /book?service=<id> (from the home page) preselects a service
  const preselect = params.get('service');
  useEffect(() => {
    if (!preselect) return;
    api
      .get(`/services/${preselect}`)
      .then(({ data }) => setDraft({ ...EMPTY, service: data, step: 2 }))
      .catch(() => toast.error('That service is no longer available.'))
      .finally(() => setParams({}, { replace: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect]);

  // /admin/appointments/new?customerId=<id> (from a patient's page) preselects the patient
  const presetCustomer = mode === 'admin' ? params.get('customerId') : null;
  useEffect(() => {
    if (!presetCustomer) return;
    api
      .get(`/customers/${presetCustomer}`)
      .then(({ data: p }) => {
        const name = p.name ?? `${p.firstName} ${p.lastName}`;
        setDraft((d) => ({ ...d, customer: { ...p, name }, contactName: name, contactPhone: p.phone ?? '', contactEmail: p.email ?? '' }));
      })
      .catch((e) => toast.error(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetCustomer]);

  // prefill the contact details of the signed-in patient
  useEffect(() => {
    if (mode === 'patient' && user?.role === 'CUSTOMER') {
      setDraft((d) => ({
        ...d,
        contactName: d.contactName || user.fullName,
        contactPhone: d.contactPhone || user.phone || '',
        contactEmail: d.contactEmail || user.email,
      }));
    }
  }, [mode, user]);

  const canBook = mode === 'admin' ? user?.role === 'ADMIN' : user?.role === 'CUSTOMER';
  const step = draft.step;

  const validateDetails = () => {
    const e = {};
    if (mode === 'admin' && !draft.customer) return toast.error('Select a patient first.'), false;
    if (draft.contactName.trim().length < 2) e.contactName = 'Enter the patient’s name';
    if (!/^\+?[0-9][0-9\s-]{6,17}$/.test(draft.contactPhone.trim())) e.contactPhone = 'Enter a valid phone number';
    if (!/^\S+@\S+\.\S+$/.test(draft.contactEmail.trim())) e.contactEmail = 'Enter a valid e-mail address';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const nextEnabled = useMemo(() => {
    if (step === 1) return Boolean(draft.service);
    if (step === 2) return draft.employeeChosen;
    if (step === 3) return Boolean(draft.date);
    if (step === 4) return Boolean(draft.time);
    if (step === 5) return canBook;
    return true;
  }, [step, draft, canBook]);

  const next = () => {
    if (step === 5 && !validateDetails()) return;
    goTo(step + 1);
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      const { data } = await api.post('/appointments', {
        serviceId: draft.service.id,
        employeeId: draft.employee?.id ?? null,
        date: draft.date,
        time: draft.time,
        contactName: draft.contactName.trim(),
        contactPhone: draft.contactPhone.trim(),
        contactEmail: draft.contactEmail.trim(),
        customerNotes: draft.customerNotes.trim() || null,
        paymentMethod: draft.service.price === 0 ? 'CASH' : draft.paymentMethod,
        ...(mode === 'admin' ? { customerId: draft.customer.id } : {}),
      });
      sessionStorage.removeItem(DRAFT_KEY);
      setBooked({ ...data, dateKey: draft.date, timeKey: draft.time });
      window.scrollTo({ top: 0 });
    } catch (e) {
      const code = errorCode(e);
      if (code === 'SLOT_UNAVAILABLE') {
        toast.error(errorMessage(e));
        update({ time: null, step: 4 });
        setSlotRefresh((n) => n + 1);
      } else if (code === 'VALIDATION_ERROR') {
        setErrors(fieldErrors(e));
        toast.error('Please check your details.');
        update({ step: 5 });
      } else {
        toast.error(e);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const restart = () => {
    setBooked(null);
    setErrors({});
    setDraft(EMPTY);
  };

  if (booked) return <Confirmation appointment={booked} mode={mode} onRestart={restart} />;

  const titles = {
    1: ['Choose a service', 'What would you like to book?'],
    2: ['Choose a doctor', `Doctors offering ${draft.service?.name ?? 'this service'}.`],
    3: ['Choose a date', 'Days with free appointments are highlighted.'],
    4: ['Choose a time', draft.date ? fmtDateKey(draft.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : ''],
    5: [mode === 'admin' ? 'Patient details' : 'Your details', 'Who is the appointment for?'],
    6: ['Review and confirm', 'Please check everything before you confirm.'],
  };

  return (
    <div>
      <Stepper step={step} />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <h2 className="text-lg font-semibold text-slate-900">{titles[step][0]}</h2>
          <p className="mb-5 mt-0.5 text-sm text-slate-500">{titles[step][1]}</p>

          {step === 1 && (
            <ServiceStep
              value={draft.service}
              onSelect={(service) => {
                // a different service invalidates everything chosen after it
                const changed = service.id !== draft.service?.id;
                update(changed ? { service, employee: null, employeeChosen: false, date: null, time: null, step: 2 } : { step: 2 });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {step === 2 && (
            <DoctorStep
              service={draft.service}
              value={draft.employee}
              chosen={draft.employeeChosen}
              onSelect={(employee) => {
                const changed = !draft.employeeChosen || (employee?.id ?? null) !== (draft.employee?.id ?? null);
                update(changed ? { employee, employeeChosen: true, date: null, time: null, step: 3 } : { step: 3 });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          )}

          {step === 3 && (
            <div className="mx-auto max-w-md">
              <MonthPicker
                serviceId={draft.service.id}
                employeeId={draft.employee?.id}
                value={draft.date}
                unlimited={mode === 'admin'}
                onChange={(date) => {
                  update({ date, time: date === draft.date ? draft.time : null, step: 4 });
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </div>
          )}

          {step === 4 && (
            <SlotGrid
              serviceId={draft.service.id}
              employeeId={draft.employee?.id}
              date={draft.date}
              value={draft.time}
              refreshKey={slotRefresh}
              onChange={(time) => update({ time })}
            />
          )}

          {step === 5 &&
            (initialising ? (
              <PageLoader label="Checking your session…" />
            ) : !user ? (
              <SignInPrompt />
            ) : !canBook ? (
              <Alert tone="warning" title="This account cannot book here">
                {user.role === 'ADMIN' ? (
                  <>Administrators book for patients from <Link className="font-medium underline" to="/admin/appointments/new">Appointments → New appointment</Link>.</>
                ) : (
                  'Doctor accounts cannot book appointments. Please sign in with a patient account.'
                )}
              </Alert>
            ) : (
              <DetailsStep mode={mode} draft={draft} update={update} errors={errors} />
            ))}

          {step === 6 && (
            <div className="space-y-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                {[
                  ['Service', draft.service.name],
                  ['Doctor', draft.employee ? `Dr. ${draft.employee.name}` : 'Any available doctor'],
                  ['Date', fmtDateKey(draft.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })],
                  ['Time', `${fmtClock(draft.time)} (${fmtDuration(draft.service.durationMinutes)})`],
                  ['Patient', draft.contactName],
                  ['Contact', `${draft.contactPhone} · ${draft.contactEmail}`],
                  ['Fee', draft.service.price === 0 ? 'Free' : fmtMoney(draft.service.price)],
                  ['Payment', draft.service.price === 0 ? 'No payment needed' : PAYMENT_METHOD[draft.paymentMethod]],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-slate-200 px-3 py-2.5">
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="break-words font-medium text-slate-900">{value}</dd>
                  </div>
                ))}
                {draft.customerNotes.trim() && (
                  <div className="rounded-lg border border-slate-200 px-3 py-2.5 sm:col-span-2">
                    <dt className="text-xs text-slate-500">Reason for visit</dt>
                    <dd className="whitespace-pre-line text-slate-900">{draft.customerNotes.trim()}</dd>
                  </div>
                )}
              </dl>
              {settings?.cancellationPolicy && (
                <Alert tone="info" title="Cancellation policy">{settings.cancellationPolicy}</Alert>
              )}
            </div>
          )}

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
            {step > 1 ? (
              <Button variant="secondary" icon={ArrowLeft} onClick={() => goTo(step - 1)} disabled={submitting}>Back</Button>
            ) : (
              <span />
            )}
            {step < 6 ? (
              <Button onClick={next} disabled={!nextEnabled}>
                Continue <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button onClick={submit} loading={submitting} icon={CalendarCheck}>Confirm appointment</Button>
            )}
          </div>
        </Card>

        <div className="order-first lg:order-none">
          <Summary draft={draft} />
        </div>
      </div>
    </div>
  );
}
