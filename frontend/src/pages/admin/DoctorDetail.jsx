import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, CalendarClock, Mail, Pencil, Phone, Power, UserCircle } from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDate, fmtDateTime } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { ActiveBadge, Avatar, Badge, Button, Card, Detail, ErrorState, PageLoader, Tabs } from '../../components/ui/index.jsx';
import ScheduleEditor from '../../components/schedule/ScheduleEditor.jsx';
import AppointmentsList from '../../components/appointments/AppointmentsList.jsx';
import { DoctorModal, DoctorStatusDialog } from './Doctors.jsx';

export default function DoctorDetail() {
  const { id } = useParams();
  const { data: doctor, loading, error, reload } = useFetch(() => api.get(`/employees/${id}`), [id]);
  const services = useFetch(() => api.get('/services', { includeInactive: 'true', pageSize: 100 }), []);
  const [tab, setTab] = useState('profile');
  const [editing, setEditing] = useState(null);
  const [statusFor, setStatusFor] = useState(null);

  const back = (
    <Link to="/admin/doctors" className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All doctors
    </Link>
  );

  if (loading) return <PageLoader label="Loading doctor…" />;
  if (error || !doctor) {
    return (
      <>
        {back}
        <Card>
          <ErrorState message={error ?? 'Doctor not found.'} onRetry={reload} />
        </Card>
      </>
    );
  }

  return (
    <>
      {back}
      <Card className="mb-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={doctor.name} src={doctor.avatarUrl} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{doctor.name}</h1>
              <ActiveBadge active={doctor.isActive} />
            </div>
            <p className="mt-0.5 text-sm text-slate-600">{[doctor.title, doctor.qualification].filter(Boolean).join(' · ') || 'No title set'}</p>
            <div className="mt-2 flex flex-col gap-1 text-sm text-slate-600 sm:flex-row sm:gap-5">
              <a href={`mailto:${doctor.email}`} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{doctor.email}</span>
              </a>
              {doctor.phone && (
                <a href={`tel:${doctor.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-slate-900">
                  <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {doctor.phone}
                </a>
              )}
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <Button variant="secondary" icon={Pencil} onClick={() => setEditing(doctor)}>Edit</Button>
            <Button variant={doctor.isActive ? 'danger-outline' : 'secondary'} icon={Power} onClick={() => setStatusFor(doctor)}>
              {doctor.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </div>
        </div>
      </Card>

      <Tabs
        className="mb-5"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'profile', label: 'Profile', icon: UserCircle },
          { value: 'schedule', label: 'Schedule', icon: CalendarClock },
          { value: 'appointments', label: 'Appointments', icon: CalendarCheck },
        ]}
      />

      {tab === 'profile' && (
        <Card>
          <dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <Detail label="Title">{doctor.title}</Detail>
            <Detail label="Qualification">{doctor.qualification}</Detail>
            <Detail label="Phone">{doctor.phone}</Detail>
            <Detail label="E-mail">{doctor.email}</Detail>
            <Detail label="Added on">{fmtDate(doctor.createdAt)}</Detail>
            <Detail label="Last sign-in">{doctor.lastLoginAt ? fmtDateTime(doctor.lastLoginAt) : 'Never'}</Detail>
            <Detail label="About" className="sm:col-span-2 lg:col-span-3">
              {doctor.bio ? <span className="whitespace-pre-line">{doctor.bio}</span> : null}
            </Detail>
            <Detail label="Services offered" className="sm:col-span-2 lg:col-span-3">
              {doctor.services.length ? (
                <span className="flex flex-wrap gap-1.5">
                  {doctor.services.map((s) => (
                    <Badge key={s.id} className="bg-brand-50 text-brand-800 ring-brand-600/20">{s.name}</Badge>
                  ))}
                </span>
              ) : (
                <span className="text-amber-700">No services assigned — this doctor cannot be booked yet.</span>
              )}
            </Detail>
          </dl>
        </Card>
      )}

      {tab === 'schedule' && <ScheduleEditor employeeId={id} />}

      {tab === 'appointments' && <AppointmentsList fixed={{ employeeId: id }} hideColumns={['doctor']} />}

      <DoctorModal doctor={editing} services={services.data ?? []} onClose={() => setEditing(null)} onSaved={reload} />
      <DoctorStatusDialog doctor={statusFor} onClose={() => setStatusFor(null)} onChanged={reload} />
    </>
  );
}
