import { useCallback, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { CalendarPlus, CalendarX2, RefreshCw } from 'lucide-react';
import api from '../../lib/api.js';
import { APPOINTMENT_STATUS, APPOINTMENT_STATUS_ORDER, fmtClock, getTimezone, todayKey } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { Alert, Button, Card, PageHeader, PageLoader, Select, Spinner } from '../../components/ui/index.jsx';
import AppointmentDetailModal from '../../components/appointments/AppointmentDetailModal.jsx';

// The API sends clinic wall-clock times without an offset. FullCalendar runs
// with timeZone="UTC" and receives those strings unchanged, so the grid shows
// clinic time no matter where the browser is. "Now" and "today" therefore
// also have to be expressed as clinic wall-clock values.
function clinicNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: getTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}`;
}

/** Visible hours: the clinic's opening hours padded by one hour. */
function visibleHours(workingHours) {
  const open = (workingHours ?? []).filter((d) => d.isOpen);
  if (!open.length) return { min: '07:00:00', max: '21:00:00' };
  const toMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const first = Math.max(0, Math.floor(Math.min(...open.map((d) => toMin(d.open))) / 60) - 1);
  const last = Math.min(24, Math.ceil(Math.max(...open.map((d) => toMin(d.close))) / 60) + 1);
  const pad = (h) => `${String(h).padStart(2, '0')}:00:00`;
  return { min: pad(first), max: pad(last) };
}

function EventContent({ event, view }) {
  const { patientName, serviceName, employeeName, status, showDoctor } = event.extendedProps;
  const time = fmtClock(event.startStr.slice(11, 16));
  const label = APPOINTMENT_STATUS[status]?.label ?? status;
  if (view.type === 'dayGridMonth') {
    return (
      <div className="truncate" title={`${time} · ${patientName} · ${serviceName} · ${label}`}>
        <span className="font-semibold">{time}</span> {patientName}
      </div>
    );
  }
  return (
    <div className="h-full overflow-hidden leading-tight" title={`${time} · ${patientName} · ${serviceName} · ${label}`}>
      <div className="truncate font-semibold">
        {time} · {patientName}
      </div>
      <div className="truncate">{serviceName}</div>
      {showDoctor && <div className="truncate opacity-80">Dr. {employeeName}</div>}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export default function CalendarPage() {
  const { isAdmin } = useAuth();
  const { settings } = useSettings();
  const calendar = useRef(null);

  const [range, setRange] = useState(null);
  const [employeeId, setEmployeeId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [status, setStatus] = useState('');
  const [openId, setOpenId] = useState(null);

  const doctors = useFetch(() => api.get('/employees', { pageSize: 100 }), [], { enabled: isAdmin });
  const services = useFetch(() => api.get('/services', { includeInactive: true, pageSize: 100 }), []);

  const { data, loading, refreshing, error, reload } = useFetch(
    () => api.get('/appointments/calendar', { from: range.from, to: range.to, employeeId: isAdmin ? employeeId : '', serviceId, status }),
    [range?.from, range?.to, employeeId, serviceId, status],
    { enabled: Boolean(range) },
  );

  const onDatesSet = useCallback((arg) => {
    // arg.end is exclusive; the API's `to` is inclusive
    const from = arg.start.toISOString().slice(0, 10);
    const to = new Date(arg.end.getTime() - 86_400_000).toISOString().slice(0, 10);
    setRange((r) => (r && r.from === from && r.to === to ? r : { from, to }));
  }, []);

  const events = useMemo(
    () =>
      (data?.events ?? []).map((e) => {
        const color = APPOINTMENT_STATUS[e.status]?.color ?? '#64748b';
        return {
          id: e.id,
          title: `${e.patientName} · ${e.serviceName}`,
          start: e.start,
          end: e.end,
          backgroundColor: `${color}26`, // light tint of the status colour
          borderColor: color,
          textColor: '#0f172a',
          extendedProps: { ...e, showDoctor: isAdmin && !employeeId },
        };
      }),
    [data, isAdmin, employeeId],
  );

  const hours = useMemo(() => visibleHours(settings?.workingHours), [settings]);
  const initialView = useMemo(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'timeGridDay' : 'timeGridWeek'), []);

  if (!settings) return <PageLoader label="Loading calendar…" />;

  const busy = loading || refreshing;
  const count = data?.events.length ?? 0;

  return (
    <>
      <PageHeader
        title="Calendar"
        description={isAdmin ? 'All appointments across the clinic.' : 'Your assigned appointments.'}
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} onClick={reload} disabled={busy || !range}>
              Refresh
            </Button>
            {isAdmin && (
              <Button to="/admin/appointments/new" icon={CalendarPlus}>
                New appointment
              </Button>
            )}
          </>
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          {isAdmin && (
            <Select
              label="Doctor"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              placeholder="All doctors"
              options={(doctors.data ?? []).map((d) => ({ value: d.id, label: d.isActive === false ? `${d.name} (inactive)` : d.name }))}
              wrapperClassName="w-full sm:w-56"
            />
          )}
          <Select
            label="Service"
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            placeholder="All services"
            options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
            wrapperClassName="w-full sm:w-56"
          />
          <Select
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            placeholder="All statuses"
            options={APPOINTMENT_STATUS_ORDER.map((s) => ({ value: s, label: APPOINTMENT_STATUS[s].label }))}
            wrapperClassName="w-full sm:w-44"
          />
          {(employeeId || serviceId || status) && (
            <Button
              variant="ghost"
              onClick={() => {
                setEmployeeId('');
                setServiceId('');
                setStatus('');
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {/* status legend: dot + label, colour is never the only cue */}
        <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600" aria-label="Status legend">
          {APPOINTMENT_STATUS_ORDER.map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: APPOINTMENT_STATUS[s].color }} aria-hidden="true" />
              {APPOINTMENT_STATUS[s].label}
            </li>
          ))}
          <li className="ml-auto flex items-center gap-2 text-slate-500" role="status">
            {busy ? (
              <>
                <Spinner className="h-3.5 w-3.5" /> Loading appointments…
              </>
            ) : (
              data && `${count} appointment${count === 1 ? '' : 's'} in view · times in ${data.timezone}`
            )}
          </li>
        </ul>
      </Card>

      {(doctors.error || services.error) && (
        <Alert tone="warning" className="mb-4">
          Some filters could not be loaded.{' '}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              if (isAdmin) doctors.reload();
              services.reload();
            }}
          >
            Try again
          </button>
        </Alert>
      )}

      {error && (
        <Alert tone="error" className="mb-4" title="Could not load appointments">
          {error}{' '}
          <button type="button" className="font-medium underline" onClick={reload}>
            Try again
          </button>
        </Alert>
      )}

      {!busy && !error && data && count === 0 && (
        <Alert tone="info" className="mb-4">
          <span className="inline-flex items-center gap-2">
            <CalendarX2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            No appointments in this period{employeeId || serviceId || status ? ' for the selected filters' : ''}.
          </span>
        </Alert>
      )}

      <Card className={`overflow-hidden ${refreshing ? 'opacity-80' : ''}`}>
        <FullCalendar
          ref={calendar}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          timeZone="UTC"
          initialView={initialView}
          initialDate={todayKey()}
          now={clinicNow}
          nowIndicator
          firstDay={1}
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth' }}
          buttonText={{ today: 'Today', day: 'Day', week: 'Week', month: 'Month' }}
          views={{
            dayGridMonth: { dayMaxEvents: 3 },
            timeGridWeek: { dayHeaderFormat: { weekday: 'short', day: 'numeric' } },
          }}
          allDaySlot={false}
          slotMinTime={hours.min}
          slotMaxTime={hours.max}
          slotDuration="00:30:00"
          slotLabelFormat={{ hour: 'numeric', minute: '2-digit', hour12: true }}
          eventTimeFormat={{ hour: 'numeric', minute: '2-digit', hour12: true }}
          expandRows
          height="auto"
          navLinks
          eventMinHeight={22}
          slotEventOverlap={false}
          events={events}
          eventContent={(arg) => <EventContent event={arg.event} view={arg.view} />}
          eventClick={(arg) => {
            arg.jsEvent.preventDefault();
            setOpenId(arg.event.id);
          }}
          datesSet={onDatesSet}
        />
      </Card>

      <AppointmentDetailModal appointmentId={openId} onClose={() => setOpenId(null)} onChanged={reload} />
    </>
  );
}
