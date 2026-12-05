import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Wallet,
  Stethoscope,
  Users,
  XCircle,
} from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDateLong, fmtDateTime, fmtMoney, fmtNumber } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  PageHeader,
  PageLoader,
  StatCard,
  StatusBadge,
} from '../../components/ui/index.jsx';
import { SingleSeriesBar, StatusBarChart } from '../../components/charts/Charts.jsx';
import AppointmentDetailModal from '../../components/appointments/AppointmentDetailModal.jsx';

function AppointmentList({ rows, onOpen, emptyTitle, emptyDescription }) {
  if (!rows.length) return <EmptyState compact icon={CalendarDays} title={emptyTitle} description={emptyDescription} />;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((a) => (
        <li key={a.id}>
          <button type="button" onClick={() => onOpen(a.id)} className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-slate-900">{a.patient}</span>
              <span className="block truncate text-xs text-slate-500">
                {a.service} · Dr. {a.doctor}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                {fmtDateTime(a.startTime)} · <span className="font-mono">{a.reference}</span>
              </span>
            </span>
            <StatusBadge status={a.status} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function AdminDashboard() {
  const { data, loading, error, reload } = useFetch(() => api.get('/dashboard/admin'), []);
  const [openId, setOpenId] = useState(null);

  const header = (
    <PageHeader
      title="Dashboard"
      description={fmtDateLong(new Date())}
      actions={
        <Button to="/admin/appointments/new" icon={CalendarPlus}>
          New appointment
        </Button>
      }
    />
  );

  if (loading) {
    return (
      <>
        {header}
        <PageLoader label="Loading dashboard…" />
      </>
    );
  }
  if (error && !data) {
    return (
      <>
        {header}
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      </>
    );
  }

  const t = data.totals;
  const money = (n) => fmtMoney(n, data.currency);

  return (
    <>
      {header}

      {error && (
        <Alert tone="error" className="mb-4">
          Could not refresh the dashboard: {error}{' '}
          <button type="button" onClick={reload} className="font-medium underline">
            Try again
          </button>
        </Alert>
      )}

      {t.refundRequests > 0 && (
        <Alert tone="warning" className="mb-4" title={`${t.refundRequests} refund${t.refundRequests === 1 ? '' : 's'} waiting`}>
          Paid appointments were cancelled and need a refund.{' '}
          <Link to="/admin/payments" className="font-medium underline">
            Review payments
          </Link>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Total appointments" value={fmtNumber(t.appointments)} icon={CalendarCheck} tone="brand" to="/admin/appointments" />
        <StatCard label="Today's appointments" value={fmtNumber(t.today)} icon={CalendarDays} tone="blue" to="/admin/calendar" />
        <StatCard label="Upcoming" value={fmtNumber(t.upcoming)} icon={CalendarClock} tone="amber" hint={`${fmtNumber(t.pending)} awaiting confirmation`} />
        <StatCard label="Completed" value={fmtNumber(t.completed)} icon={CheckCircle2} tone="green" />
        <StatCard label="Cancelled" value={fmtNumber(t.cancelled)} icon={XCircle} tone="red" hint={`${fmtNumber(t.noShow)} no-shows`} />
        <StatCard label="Total patients" value={fmtNumber(t.customers)} icon={Users} tone="violet" to="/admin/patients" />
        <StatCard label="Active doctors" value={fmtNumber(t.employees)} icon={Stethoscope} tone="slate" to="/admin/doctors" />
        <StatCard label="Total revenue" value={money(t.revenue)} icon={Wallet} tone="green" hint={`This month: ${money(t.revenueThisMonth)}`} to="/admin/reports" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Appointments by status" description="All appointments on record" className="mb-4" />
          <StatusBarChart data={data.statusBreakdown} />
        </Card>
        <Card>
          <CardHeader title="Bookings per month" description="Appointments by scheduled month, last 12 months" className="mb-4" />
          <SingleSeriesBar data={data.monthly} xKey="label" yKey="total" name="Bookings" height={240} />
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card padded={false}>
          <CardHeader
            title="Recent bookings"
            description="Latest appointments created"
            className="border-b border-slate-100 px-5 py-4"
            action={
              <Button to="/admin/appointments" variant="ghost" size="sm">
                View all
              </Button>
            }
          />
          <AppointmentList rows={data.recentAppointments} onOpen={setOpenId} emptyTitle="No bookings yet" emptyDescription="New appointments will appear here." />
        </Card>
        <Card padded={false}>
          <CardHeader
            title="Upcoming schedule"
            description="Next appointments across all doctors"
            className="border-b border-slate-100 px-5 py-4"
            action={
              <Button to="/admin/calendar" variant="ghost" size="sm">
                Calendar
              </Button>
            }
          />
          <AppointmentList rows={data.upcomingSchedule} onOpen={setOpenId} emptyTitle="Nothing scheduled" emptyDescription="There are no upcoming appointments." />
        </Card>
      </div>

      <AppointmentDetailModal appointmentId={openId} onClose={() => setOpenId(null)} onChanged={reload} />
    </>
  );
}
