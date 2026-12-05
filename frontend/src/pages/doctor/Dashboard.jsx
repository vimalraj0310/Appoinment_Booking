import { useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarDays, CheckCircle2, Hourglass, UserX, Users } from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDate, fmtDateLong, fmtNumber, fmtTimeRange } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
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
import AppointmentDetailModal from '../../components/appointments/AppointmentDetailModal.jsx';

function ScheduleList({ rows, onOpen, showDate, emptyTitle, emptyDescription }) {
  if (!rows.length) return <EmptyState compact icon={CalendarDays} title={emptyTitle} description={emptyDescription} />;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((a) => (
        <li key={a.id}>
          <button type="button" onClick={() => onOpen(a.id)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50">
            <span className="min-w-0">
              <span className="block text-sm font-semibold tabular-nums text-slate-900">
                {showDate && <span className="font-medium text-slate-500">{fmtDate(a.startTime)} · </span>}
                {fmtTimeRange(a.startTime, a.endTime)}
              </span>
              <span className="block truncate text-sm text-slate-700">{a.patient}</span>
              <span className="block truncate text-xs text-slate-500">{a.service}</span>
            </span>
            <StatusBadge status={a.status} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function DoctorDashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useFetch(() => api.get('/dashboard/employee'), []);
  const [openId, setOpenId] = useState(null);

  const header = (
    <PageHeader
      title={`Welcome, Dr. ${user.lastName}`}
      description={fmtDateLong(new Date())}
      actions={
        <>
          <Button to="/doctor/availability" variant="secondary" icon={CalendarClock}>
            Availability
          </Button>
          <Button to="/doctor/calendar" icon={CalendarDays}>
            Calendar
          </Button>
        </>
      }
    />
  );

  if (loading) {
    return (
      <>
        {header}
        <PageLoader label="Loading your schedule…" />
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
  return (
    <>
      {header}

      {error && (
        <Alert tone="error" className="mb-4">
          Could not refresh: {error}{' '}
          <button type="button" onClick={reload} className="font-medium underline">
            Try again
          </button>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <StatCard label="Today" value={fmtNumber(t.today)} icon={CalendarDays} tone="brand" to="/doctor/calendar" />
        <StatCard label="Upcoming" value={fmtNumber(t.upcoming)} icon={CalendarCheck} tone="blue" to="/doctor/appointments" />
        <StatCard label="Awaiting confirmation" value={fmtNumber(t.pending)} icon={Hourglass} tone="amber" to="/doctor/appointments" />
        <StatCard label="Completed this month" value={fmtNumber(t.completedThisMonth)} icon={CheckCircle2} tone="green" />
        <StatCard label="No-shows this month" value={fmtNumber(t.noShowThisMonth)} icon={UserX} tone="violet" />
        <StatCard label="Patients" value={fmtNumber(t.patients)} icon={Users} tone="slate" to="/doctor/patients" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card padded={false}>
          <CardHeader title="Today's schedule" description={`${t.today} appointment${t.today === 1 ? '' : 's'} today`} className="border-b border-slate-100 px-5 py-4" />
          <ScheduleList rows={data.todaySchedule} onOpen={setOpenId} emptyTitle="No appointments today" emptyDescription="Enjoy the quiet day." />
        </Card>
        <Card padded={false}>
          <CardHeader
            title="Coming up"
            description="Your next appointments after today"
            className="border-b border-slate-100 px-5 py-4"
            action={
              <Button to="/doctor/appointments" variant="ghost" size="sm">
                View all
              </Button>
            }
          />
          <ScheduleList rows={data.upcomingSchedule} onOpen={setOpenId} showDate emptyTitle="Nothing coming up" emptyDescription="New bookings will appear here." />
        </Card>
      </div>

      <AppointmentDetailModal appointmentId={openId} onClose={() => setOpenId(null)} onChanged={reload} />
    </>
  );
}
