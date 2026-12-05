import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, CalendarPlus, CalendarX, CheckCircle2, Mail, Pencil, Phone, Power, UserX, Wallet } from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDate, fmtDateKey, fmtDateTime, fmtMoney } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { ActiveBadge, Avatar, Button, Card, CardHeader, Detail, ErrorState, PageLoader, StatCard } from '../../components/ui/index.jsx';
import AppointmentsList from '../../components/appointments/AppointmentsList.jsx';
import { PatientModal, PatientStatusDialog } from './Patients.jsx';

const ageFrom = (dob) => {
  if (!dob) return null;
  const [y, m, d] = dob.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age >= 0 ? age : null;
};

/** Patient profile with statistics and appointment history (admin and doctors). */
export default function PatientDetail() {
  const { id } = useParams();
  const { isAdmin } = useAuth();
  const base = isAdmin ? '/admin' : '/doctor';
  const { data: patient, loading, error, reload } = useFetch(() => api.get(`/customers/${id}`), [id]);
  const [editing, setEditing] = useState(null);
  const [statusFor, setStatusFor] = useState(null);

  const back = (
    <Link to={`${base}/patients`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All patients
    </Link>
  );

  if (loading) return <PageLoader label="Loading patient…" />;
  if (error || !patient) {
    return (
      <>
        {back}
        <Card>
          <ErrorState message={error ?? 'Patient not found.'} onRetry={reload} />
        </Card>
      </>
    );
  }

  const { stats } = patient;
  const age = ageFrom(patient.dateOfBirth);

  return (
    <>
      {back}
      <Card className="mb-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={patient.name} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{patient.name}</h1>
              <ActiveBadge active={patient.isActive} />
            </div>
            <div className="mt-2 flex flex-col gap-1 text-sm text-slate-600 sm:flex-row sm:gap-5">
              <a href={`mailto:${patient.email}`} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{patient.email}</span>
              </a>
              {patient.phone && (
                <a href={`tel:${patient.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {patient.phone}
                </a>
              )}
            </div>
          </div>
          {isAdmin && (
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button icon={CalendarPlus} to={`/admin/appointments/new?customerId=${patient.id}`}>Book appointment</Button>
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(patient)}>Edit</Button>
              <Button variant={patient.isActive ? 'danger-outline' : 'secondary'} icon={Power} onClick={() => setStatusFor(patient)}>
                {patient.isActive ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <div className={`mb-5 grid gap-4 sm:grid-cols-2 ${isAdmin ? 'lg:grid-cols-3 xl:grid-cols-5' : 'lg:grid-cols-4'}`}>
        <StatCard label={isAdmin ? 'Total bookings' : 'Bookings with you'} value={stats.totalBookings} icon={CalendarCheck} hint={`${stats.pending + stats.confirmed} upcoming or open`} />
        <StatCard label="Completed" value={stats.completed} icon={CheckCircle2} tone="green" hint={stats.lastVisitAt ? `Last visit ${fmtDate(stats.lastVisitAt)}` : 'No completed visit yet'} />
        <StatCard label="Cancelled" value={stats.cancelled} icon={CalendarX} tone="red" />
        <StatCard label="No-shows" value={stats.noShow} icon={UserX} tone="violet" />
        {isAdmin && <StatCard label="Total paid" value={fmtMoney(stats.totalSpent)} icon={Wallet} tone="blue" hint="All payments received from this patient" />}
      </div>

      <Card className="mb-5">
        <CardHeader title="Profile" />
        <dl className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <Detail label="Date of birth">{patient.dateOfBirth ? `${fmtDateKey(patient.dateOfBirth)}${age !== null ? ` (${age} years)` : ''}` : null}</Detail>
          <Detail label="Gender">{patient.gender}</Detail>
          <Detail label="Blood group">{patient.bloodGroup}</Detail>
          <Detail label="Registered">{fmtDate(patient.createdAt)}</Detail>
          <Detail label="Address" className="sm:col-span-2">{patient.address}</Detail>
          {isAdmin && <Detail label="Last sign-in" className="sm:col-span-2">{patient.lastLoginAt ? fmtDateTime(patient.lastLoginAt) : 'Never'}</Detail>}
          {isAdmin && (
            <Detail label="Staff notes (administrators only)" className="sm:col-span-2 lg:col-span-4">
              {patient.notes ? <span className="whitespace-pre-line">{patient.notes}</span> : null}
            </Detail>
          )}
        </dl>
      </Card>

      <h2 className="mb-3 text-base font-semibold text-slate-900">Appointment history</h2>
      <AppointmentsList fixed={{ customerId: id }} hideColumns={['patient']} />

      {isAdmin && (
        <>
          <PatientModal patient={editing} onClose={() => setEditing(null)} onSaved={reload} />
          <PatientStatusDialog patient={statusFor} onClose={() => setStatusFor(null)} onChanged={reload} />
        </>
      )}
    </>
  );
}
