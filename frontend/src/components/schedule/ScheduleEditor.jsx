import { useEffect, useRef, useState } from 'react';
import { CalendarOff, CalendarPlus, Coffee, Plus, Save, Trash2 } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { fmtClock, fmtDateKey, todayKey, WEEKDAYS } from '../../lib/format.js';
import { useAction, useFetch } from '../../lib/hooks.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, CardHeader, ConfirmDialog, EmptyState, ErrorState, IconButton, Input, PageLoader, Toggle } from '../ui/index.jsx';

const TIME_INPUT =
  'h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30 disabled:bg-slate-50 disabled:text-slate-400';

// Monday first reads more naturally for a working week.
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/* ------------------------------ weekly hours ------------------------------ */

function WeeklyHours({ employeeId, schedule, onSaved }) {
  const toast = useToast();
  const [week, setWeek] = useState(schedule.workingHours);
  const [breaks, setBreaks] = useState([]);
  const [problem, setProblem] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, run] = useAction();
  const nextKey = useRef(1);

  // Reset only when the saved weekly data changes, so adding a holiday
  // below does not discard unsaved edits here.
  useEffect(() => {
    setWeek(schedule.workingHours);
    setBreaks(schedule.breaks.map((b) => ({ ...b, key: `s${b.id}` })));
    setDirty(false);
    setProblem(null);
  }, [schedule.workingHours, schedule.breaks]);

  const touch = () => {
    setDirty(true);
    setProblem(null);
  };
  const setDay = (dayOfWeek, patch) => {
    setWeek((w) => w.map((d) => (d.dayOfWeek === dayOfWeek ? { ...d, ...patch } : d)));
    touch();
  };
  const addBreak = (dayOfWeek) => {
    nextKey.current += 1;
    setBreaks((list) => [...list, { key: `n${nextKey.current}`, dayOfWeek, startTime: '13:00', endTime: '14:00', label: 'Lunch break' }]);
    touch();
  };
  const setBreak = (key, patch) => {
    setBreaks((list) => list.map((b) => (b.key === key ? { ...b, ...patch } : b)));
    touch();
  };
  const removeBreak = (key) => {
    setBreaks((list) => list.filter((b) => b.key !== key));
    touch();
  };

  const validate = () => {
    for (const d of week) {
      const name = WEEKDAYS[d.dayOfWeek];
      if (!d.isWorking) continue;
      if (!d.startTime || !d.endTime) return `${name}: enter both a start and an end time.`;
      if (d.endTime <= d.startTime) return `${name}: the end time must be after the start time.`;
      for (const b of breaks.filter((x) => x.dayOfWeek === d.dayOfWeek)) {
        if (!b.startTime || !b.endTime) return `${name}: enter both times for every break.`;
        if (b.endTime <= b.startTime) return `${name}: a break must end after it starts.`;
        if (b.startTime < d.startTime || b.endTime > d.endTime) return `${name}: the break ${fmtClock(b.startTime)}–${fmtClock(b.endTime)} is outside the working hours.`;
      }
    }
    return null;
  };

  const save = () => {
    const invalid = validate();
    if (invalid) return setProblem(invalid);
    const working = new Set(week.filter((d) => d.isWorking).map((d) => d.dayOfWeek));
    const body = {
      // days off keep valid placeholder hours so they are ready when switched on again
      workingHours: week.map((d) => {
        const valid = d.startTime && d.endTime && d.endTime > d.startTime;
        return { dayOfWeek: d.dayOfWeek, isWorking: d.isWorking, startTime: valid ? d.startTime : '09:00', endTime: valid ? d.endTime : '17:00' };
      }),
      breaks: breaks
        .filter((b) => working.has(b.dayOfWeek))
        .map((b) => ({ dayOfWeek: b.dayOfWeek, startTime: b.startTime, endTime: b.endTime, label: b.label.trim() || 'Break' })),
    };
    return run(async () => {
      try {
        const { data } = await api.put(`/employees/${employeeId}/schedule`, body);
        toast.success('Schedule saved.');
        onSaved(data);
      } catch (err) {
        setProblem(errorMessage(err));
      }
    });
  };

  return (
    <Card>
      <CardHeader
        title="Weekly working hours"
        description="Set the working days, the hours for each day and recurring breaks such as lunch. Times are in the clinic's time zone."
        action={<Button icon={Save} onClick={save} loading={busy} disabled={!dirty}>Save schedule</Button>}
      />
      {problem && <Alert className="mt-4">{problem}</Alert>}
      <div className="mt-4 divide-y divide-slate-100">
        {DAY_ORDER.map((dow) => {
          const day = week.find((d) => d.dayOfWeek === dow);
          const dayBreaks = breaks.filter((b) => b.dayOfWeek === dow);
          return (
            <div key={dow} className="py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="flex w-full items-center justify-between gap-3 sm:w-44">
                  <span className="text-sm font-medium text-slate-900">{WEEKDAYS[dow]}</span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">{day.isWorking ? 'Working' : 'Day off'}</span>
                    <Toggle aria-label={`Working on ${WEEKDAYS[dow]}`} checked={day.isWorking} onChange={(v) => setDay(dow, { isWorking: v })} />
                  </span>
                </div>
                {day.isWorking ? (
                  <>
                    <div className="flex items-center gap-2">
                      <input type="time" aria-label={`${WEEKDAYS[dow]} start`} className={TIME_INPUT} value={day.startTime} onChange={(e) => setDay(dow, { startTime: e.target.value })} />
                      <span className="text-sm text-slate-400">to</span>
                      <input type="time" aria-label={`${WEEKDAYS[dow]} end`} className={TIME_INPUT} value={day.endTime} onChange={(e) => setDay(dow, { endTime: e.target.value })} />
                    </div>
                    <Button variant="ghost" size="sm" icon={Plus} onClick={() => addBreak(dow)} className="sm:ml-auto">Add break</Button>
                  </>
                ) : (
                  <span className="text-sm text-slate-400">Not available for booking</span>
                )}
              </div>
              {day.isWorking && dayBreaks.length > 0 && (
                <div className="mt-3 space-y-2 sm:pl-48">
                  {dayBreaks.map((b) => (
                    <div key={b.key} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2">
                      <Coffee className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <input type="time" aria-label="Break start" className={TIME_INPUT} value={b.startTime} onChange={(e) => setBreak(b.key, { startTime: e.target.value })} />
                      <span className="text-sm text-slate-400">to</span>
                      <input type="time" aria-label="Break end" className={TIME_INPUT} value={b.endTime} onChange={(e) => setBreak(b.key, { endTime: e.target.value })} />
                      <input type="text" aria-label="Break name" maxLength={60} className={`${TIME_INPUT} min-w-0 flex-1`} value={b.label} onChange={(e) => setBreak(b.key, { label: e.target.value })} placeholder="Lunch break" />
                      <IconButton icon={Trash2} variant="danger" label="Remove break" onClick={() => removeBreak(b.key)} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {dirty && <p className="mt-4 text-xs text-amber-700">You have unsaved changes.</p>}
    </Card>
  );
}

/* --------------------------------- holidays --------------------------------- */

function Holidays({ employeeId, holidays, onChanged }) {
  const toast = useToast();
  const [form, setForm] = useState({ startDate: '', endDate: '', reason: '' });
  const [errors, setErrors] = useState({});
  const [removing, setRemoving] = useState(null);
  const [busy, run] = useAction();

  const submit = (e) => {
    e.preventDefault();
    const endDate = form.endDate || form.startDate;
    if (!form.startDate) return setErrors({ startDate: 'Choose a date' });
    if (endDate < form.startDate) return setErrors({ endDate: 'The last day must not be before the first day' });
    setErrors({});
    return run(async () => {
      try {
        const { data } = await api.post(`/employees/${employeeId}/holidays`, { startDate: form.startDate, endDate, reason: form.reason });
        toast.success('Time off added.');
        if (data.possiblyAffectedAppointments > 0) {
          toast.info(`There may be ${data.possiblyAffectedAppointments} existing booking(s) around this period. They are NOT cancelled automatically — please reschedule or cancel them.`);
        }
        setForm({ startDate: '', endDate: '', reason: '' });
        onChanged();
      } catch (err) {
        const fe = fieldErrors(err);
        setErrors(fe);
        if (!Object.keys(fe).length) toast.error(err);
      }
    });
  };

  const remove = async () => {
    try {
      await api.delete(`/employees/${employeeId}/holidays/${removing.id}`);
      toast.success('Time off removed.');
      onChanged();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };

  return (
    <Card>
      <CardHeader title="Holidays and unavailable dates" description="No appointments can be booked on these dates. Holidays win over special working days." />
      <form onSubmit={submit} className="mt-4 grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto]" noValidate>
        <Input label="First day" type="date" required min={todayKey()} value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} error={errors.startDate} />
        <Input label="Last day" type="date" min={form.startDate || todayKey()} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} error={errors.endDate} hint="Leave empty for a single day." />
        <Input label="Reason" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} error={errors.reason} maxLength={200} placeholder="Annual leave, conference…" />
        <Button type="submit" icon={Plus} loading={busy} className="lg:mt-[26px]">Add</Button>
      </form>

      {holidays.length === 0 ? (
        <EmptyState compact icon={CalendarOff} title="No time off planned" description="Add holidays or other dates when the doctor is not available." />
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {holidays.map((h) => (
            <li key={h.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {h.startDate === h.endDate ? fmtDateKey(h.startDate) : `${fmtDateKey(h.startDate)} – ${fmtDateKey(h.endDate)}`}
                  {h.endDate < todayKey() && <span className="ml-2 text-xs font-normal text-slate-400">past</span>}
                </p>
                {h.reason && <p className="truncate text-xs text-slate-500">{h.reason}</p>}
              </div>
              <IconButton icon={Trash2} variant="danger" label="Remove time off" onClick={() => setRemoving(h)} />
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title="Remove time off"
        confirmLabel="Remove"
        message="These dates will become bookable again according to the weekly schedule."
      />
    </Card>
  );
}

/* ------------------------------- special days ------------------------------- */

function SpecialDays({ employeeId, specialDays, onChanged }) {
  const toast = useToast();
  const [form, setForm] = useState({ date: '', startTime: '10:00', endTime: '14:00', note: '' });
  const [errors, setErrors] = useState({});
  const [removing, setRemoving] = useState(null);
  const [busy, run] = useAction();

  const submit = (e) => {
    e.preventDefault();
    if (!form.date) return setErrors({ date: 'Choose a date' });
    if (!form.startTime || !form.endTime || form.endTime <= form.startTime) return setErrors({ endTime: 'The end time must be after the start time' });
    setErrors({});
    return run(async () => {
      try {
        await api.post(`/employees/${employeeId}/special-days`, form);
        toast.success('Special working day added.');
        setForm((f) => ({ ...f, date: '', note: '' }));
        onChanged();
      } catch (err) {
        const fe = fieldErrors(err);
        setErrors(fe);
        if (!Object.keys(fe).length) toast.error(err);
      }
    });
  };

  const remove = async () => {
    try {
      await api.delete(`/employees/${employeeId}/special-days/${removing.id}`);
      toast.success('Special working day removed.');
      onChanged();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };

  return (
    <Card>
      <CardHeader
        title="Special working days"
        description="Working hours for one specific date, for example a Sunday clinic or a shorter day. They replace the weekly schedule and the clinic's opening hours for that date."
      />
      <form onSubmit={submit} className="mt-4 grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_1.5fr_auto]" noValidate>
        <Input label="Date" type="date" required min={todayKey()} value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} error={errors.date} />
        <Input label="From" type="time" required value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} error={errors.startTime} />
        <Input label="To" type="time" required value={form.endTime} onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))} error={errors.endTime} />
        <Input label="Note" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} error={errors.note} maxLength={200} placeholder="Sunday health camp…" />
        <Button type="submit" icon={Plus} loading={busy} className="lg:mt-[26px]">Add</Button>
      </form>

      {specialDays.length === 0 ? (
        <EmptyState compact icon={CalendarPlus} title="No special working days" description="Add one when the doctor works outside the usual weekly schedule." />
      ) : (
        <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {specialDays.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {fmtDateKey(s.date, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}
                  <span className="ml-2 font-normal text-slate-600">{fmtClock(s.startTime)} – {fmtClock(s.endTime)}</span>
                  {s.date < todayKey() && <span className="ml-2 text-xs font-normal text-slate-400">past</span>}
                </p>
                {s.note && <p className="truncate text-xs text-slate-500">{s.note}</p>}
              </div>
              <IconButton icon={Trash2} variant="danger" label="Remove special working day" onClick={() => setRemoving(s)} />
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title="Remove special working day"
        confirmLabel="Remove"
        message="This date will follow the normal weekly schedule again. Existing bookings on it are not cancelled automatically."
      />
    </Card>
  );
}

/* ---------------------------------- editor ---------------------------------- */

/**
 * Availability editor for one doctor: weekly hours and breaks, holidays and
 * special working days. `employeeId` is a doctor id, or "me" for the
 * signed-in doctor.
 */
export default function ScheduleEditor({ employeeId }) {
  const { data, loading, error, reload } = useFetch(() => api.get(`/employees/${employeeId}/schedule`), [employeeId]);
  const [schedule, setSchedule] = useState(null);

  useEffect(() => {
    setSchedule(null);
  }, [employeeId]);

  // A reload (after adding / removing a holiday or special day) refreshes
  // only those lists and keeps the weekly hours object untouched.
  useEffect(() => {
    if (data) setSchedule((prev) => (prev ? { ...prev, holidays: data.holidays, specialDays: data.specialDays } : data));
  }, [data]);

  if (loading && !schedule) return <PageLoader label="Loading schedule…" />;
  if (error && !schedule) {
    return (
      <Card>
        <ErrorState message={error} onRetry={reload} />
      </Card>
    );
  }
  if (!schedule) return null;

  return (
    <div className="space-y-5">
      <WeeklyHours employeeId={employeeId} schedule={schedule} onSaved={setSchedule} />
      <Holidays employeeId={employeeId} holidays={schedule.holidays} onChanged={reload} />
      <SpecialDays employeeId={employeeId} specialDays={schedule.specialDays} onChanged={reload} />
    </div>
  );
}
