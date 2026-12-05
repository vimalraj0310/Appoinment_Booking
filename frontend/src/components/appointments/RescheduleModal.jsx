import { useEffect, useState } from 'react';
import api, { errorCode, errorMessage } from '../../lib/api.js';
import { dateKey, fmtClock, fmtDateKey, fmtDateTime } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Modal, Select } from '../ui/index.jsx';
import { MonthPicker, SlotGrid } from '../booking/Pickers.jsx';

/**
 * Moves an appointment to another date / time (admins may also change the
 * doctor). The server re-checks availability and the cancellation window.
 */
export default function RescheduleModal({ appointment, open, onClose, onDone }) {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [employeeId, setEmployeeId] = useState(appointment.employee.id);
  const [date, setDate] = useState(() => dateKey(appointment.startTime));
  const [time, setTime] = useState(null);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setEmployeeId(appointment.employee.id);
      setDate(dateKey(appointment.startTime));
      setTime(null);
      setError(null);
    }
  }, [open, appointment]);

  const doctors = useFetch(() => api.get('/employees', { serviceId: appointment.service.id, pageSize: 100 }), [appointment.service.id], {
    enabled: open && isAdmin,
  });

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.put(`/appointments/${appointment.id}`, {
        date,
        time,
        ...(isAdmin && employeeId !== appointment.employee.id ? { employeeId } : {}),
      });
      toast.success(`Appointment moved to ${fmtDateKey(date)} at ${fmtClock(time)}.`);
      onDone(data);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (errorCode(e) === 'SLOT_UNAVAILABLE') {
        setTime(null);
        setRefresh((n) => n + 1);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title="Reschedule appointment"
      description={`${appointment.reference} · currently ${fmtDateTime(appointment.startTime)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Keep current time</Button>
          <Button onClick={save} loading={saving} disabled={!date || !time}>
            {date && time ? `Move to ${fmtDateKey(date, { day: 'numeric', month: 'short' })}, ${fmtClock(time)}` : 'Choose a new time'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {error && <Alert tone="error">{error}</Alert>}
        {isAdmin && (
          <Select
            label="Doctor"
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value);
              setTime(null);
            }}
            options={[
              // keep the current doctor selectable even if no longer listed
              ...(doctors.data?.some((d) => d.id === appointment.employee.id) ? [] : [{ value: appointment.employee.id, label: `Dr. ${appointment.employee.name}` }]),
              ...(doctors.data ?? []).map((d) => ({ value: d.id, label: `Dr. ${d.name}` })),
            ]}
          />
        )}
        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-medium text-slate-700">New date</h3>
            <MonthPicker
              serviceId={appointment.service.id}
              employeeId={employeeId}
              excludeAppointmentId={appointment.id}
              value={date}
              unlimited={isAdmin}
              onChange={(d) => {
                setDate(d);
                setTime(null);
              }}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium text-slate-700">New time{date ? ` – ${fmtDateKey(date, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}</h3>
            <SlotGrid
              serviceId={appointment.service.id}
              employeeId={employeeId}
              excludeAppointmentId={appointment.id}
              date={date}
              value={time}
              onChange={setTime}
              refreshKey={refresh}
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
