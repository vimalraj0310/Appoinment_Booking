import { CalendarCheck, Clock, MapPin, Phone, ShieldCheck, Stethoscope, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../lib/api.js';
import { fmtClock, fmtDuration, fmtMoney, WEEKDAYS } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { homePathFor, useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { Avatar, Button, Card, EmptyState, ErrorState, Spinner } from '../../components/ui/index.jsx';

const STEPS = [
  { icon: Stethoscope, title: 'Choose a service', text: 'Pick the consultation or procedure you need.' },
  { icon: UserRound, title: 'Pick a doctor and time', text: 'See real availability and choose what suits you.' },
  { icon: CalendarCheck, title: 'Confirm', text: 'Get a booking reference and manage it online.' },
];

function Section({ title, subtitle, children }) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h2 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h2>
      {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default function Home() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const services = useFetch(() => api.get('/services', { pageSize: 6, sortBy: 'name' }), []);
  const doctors = useFetch(() => api.get('/employees', { pageSize: 8 }), []);
  const staff = user && user.role !== 'CUSTOMER';

  return (
    <>
      <section className="border-b border-slate-200 bg-gradient-to-b from-brand-50 to-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
            Book your appointment at {settings?.businessName ?? 'our clinic'} online
          </h1>
          <p className="mt-4 max-w-xl text-base text-slate-600">
            See which doctors are free, choose a time and get an instant booking reference. Reschedule or cancel from your account whenever you need to.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            {staff ? (
              <Button to={homePathFor(user.role)} size="lg">Go to dashboard</Button>
            ) : (
              <>
                <Button to="/book" size="lg" icon={CalendarCheck}>Book an appointment</Button>
                {user ? <Button to="/my/appointments" size="lg" variant="secondary">My appointments</Button> : <Button to="/login" size="lg" variant="secondary">Sign in</Button>}
              </>
            )}
          </div>
          <ul className="mt-8 grid gap-4 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-brand-700 shadow-sm ring-1 ring-slate-200">
                  <s.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{i + 1}. {s.title}</p>
                  <p className="text-sm text-slate-600">{s.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section title="Services" subtitle="Consultations and procedures you can book online.">
        {services.loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : services.error ? (
          <ErrorState message={services.error} onRetry={services.reload} compact />
        ) : services.data.length === 0 ? (
          <EmptyState icon={Stethoscope} title="No services published yet" compact />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {services.data.map((s) => (
                <Card key={s.id} className="flex flex-col">
                  {s.imageUrl && <img src={s.imageUrl} alt="" className="-mx-5 -mt-5 mb-4 h-36 w-[calc(100%+2.5rem)] max-w-none rounded-t-xl object-cover" />}
                  {s.category && <p className="text-xs font-medium text-brand-700">{s.category.name}</p>}
                  <h3 className="font-semibold text-slate-900">{s.name}</h3>
                  {s.description && <p className="mt-1 line-clamp-3 text-sm text-slate-600">{s.description}</p>}
                  <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                    <span className="text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{fmtDuration(s.durationMinutes)}</span>
                      <span className="ml-3 font-semibold text-slate-900">{s.price === 0 ? 'Free' : fmtMoney(s.price)}</span>
                    </span>
                    {!staff && <Button to={`/book?service=${s.id}`} size="sm">Book</Button>}
                  </div>
                </Card>
              ))}
            </div>
            {services.meta?.total > services.data.length && (
              <p className="mt-5 text-sm">
                <Link to="/book" className="font-medium text-brand-700 hover:underline">See all {services.meta.total} services →</Link>
              </p>
            )}
          </>
        )}
      </Section>

      <div className="border-y border-slate-200 bg-white">
        <Section title="Our doctors" subtitle="Experienced specialists across our departments.">
          {doctors.loading ? (
            <div className="flex justify-center py-10"><Spinner /></div>
          ) : doctors.error ? (
            <ErrorState message={doctors.error} onRetry={doctors.reload} compact />
          ) : doctors.data.length === 0 ? (
            <EmptyState icon={UserRound} title="No doctors listed yet" compact />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {doctors.data.map((d) => (
                <div key={d.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={d.name} src={d.avatarUrl} size="lg" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">Dr. {d.name}</p>
                      {d.title && <p className="truncate text-sm text-slate-600">{d.title}</p>}
                    </div>
                  </div>
                  {d.qualification && <p className="mt-3 text-xs text-slate-500">{d.qualification}</p>}
                  {d.services?.length > 0 && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{d.services.map((s) => s.name).join(' · ')}</p>}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      {settings && (
        <Section title="Visit us">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h3 className="text-sm font-semibold text-slate-900">Opening hours</h3>
              <dl className="mt-3 space-y-1.5 text-sm">
                {(settings.workingHours ?? []).map((h) => (
                  <div key={h.dayOfWeek} className="flex justify-between gap-4">
                    <dt className="text-slate-600">{WEEKDAYS[h.dayOfWeek]}</dt>
                    <dd className={h.isOpen ? 'font-medium text-slate-900' : 'text-slate-400'}>{h.isOpen ? `${fmtClock(h.open)} – ${fmtClock(h.close)}` : 'Closed'}</dd>
                  </div>
                ))}
              </dl>
            </Card>
            <Card className="space-y-4 text-sm">
              <h3 className="text-sm font-semibold text-slate-900">Contact</h3>
              {settings.address && <p className="flex gap-2 text-slate-700"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /><span className="whitespace-pre-line">{settings.address}</span></p>}
              {settings.phone && <p className="flex gap-2 text-slate-700"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /><a href={`tel:${settings.phone.replace(/\s/g, '')}`} className="hover:underline">{settings.phone}</a></p>}
              {settings.cancellationPolicy && <p className="flex gap-2 text-slate-600"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" /><span>{settings.cancellationPolicy}</span></p>}
            </Card>
          </div>
        </Section>
      )}
    </>
  );
}
