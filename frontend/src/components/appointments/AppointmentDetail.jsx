import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CalendarClock, Check, CheckCheck, CreditCard, Save, Trash2, UserX, XCircle } from 'lucide-react';
import api from '../../lib/api.js';
import { APPOINTMENT_STATUS, fmtDateLong, fmtDateTime, fmtDuration, fmtMoney, fmtTimeRange, PAYMENT_METHOD } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { payOnline } from '../../lib/razorpay.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, ConfirmDialog, Detail, ErrorState, PageLoader, PaymentBadge, StatusBadge, Textarea } from '../ui/index.jsx';
import RescheduleModal from './RescheduleModal.jsx';

const ROLE_LABEL = { ADMIN: 'clinic', EMPLOYEE: 'doctor', CUSTOMER: 'patient' };

/**
 * Everything about one appointment plus the actions the signed-in user is
 * allowed to take (the API returns the `permissions` for the current user).
 *
 *   <AppointmentDetail appointmentId onChanged={() => reloadList()} onDeleted={() => close()} />
 */
export default function AppointmentDetail({ appointmentId, onChanged, onDeleted }) {
  const { user, isAdmin, isPatient } = useAuth();
  const { settings } = useSettings();
  const toast = useToast();
  const { data: a, loading, error, reload } = useFetch(() => api.get(`/appointments/${appointmentId}`), [appointmentId]);

  const [dialog, setDialog] = useState(null); // 'cancel' | 'noshow' | 'complete' | 'delete' | 'cash' | 'reschedule'
  const [busy, setBusy] = useState(null);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    setNotes(a?.internalNotes ?? '');
  }, [a?.internalNotes]);

  if (loading) return <PageLoader label="Loading appointment…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!a) return null;

  const p = a.permissions;
  const staff = user.role !== 'CUSTOMER';
  const payment = a.payment;
  const active = ['PENDING', 'CONFIRMED'].includes(a.status);
  const canPayOnline = Boolean(settings?.integrations?.onlinePayments) && active && payment?.status === 'PENDING' && (isPatient || isAdmin);

  const refresh = () => {
    reload();
    onChanged?.();
  };

  const setStatus = async (status, note, successMessage) => {
    try {
      await api.patch(`/appointments/${a.id}/status`, { status, note: note ?? null });
      toast.success(successMessage);
      refresh();
    } catch (e) {
      toast.error(e);
      throw e;
    }
  };

  const confirm = async () => {
    setBusy('confirm');
    try {
      await setStatus('CONFIRMED', null, 'Appointment confirmed.');
    } catch {
      // toast already shown
    } finally {
      setBusy(null);
    }
  };

  const saveNotes = async () => {
    setBusy('notes');
    try {
      await api.put(`/appointments/${a.id}`, { internalNotes: notes });
      toast.success('Internal notes saved.');
      refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const markCashPaid = async (note) => {
    try {
      await api.post(`/payments/${payment.id}/mark-paid`, { note: note ?? null });
      toast.success('Payment recorded.');
      refresh();
    } catch (e) {
      toast.error(e);
      throw e;
    }
  };

  const pay = async () => {
    setBusy('pay');
    try {
      const result = await payOnline(a.id);
      if (result.paid) {
        toast.success('Payment received. Thank you!');
        refresh();
      } else {
        toast.info('Payment was not completed.');
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/appointments/${a.id}`);
      toast.success('Appointment record deleted.');
      onChanged?.();
      onDeleted?.();
    } catch (e) {
      toast.error(e);
      throw e;
    }
  };

  const hasActions = p.canConfirm || p.canComplete || p.canMarkNoShow || p.canReschedule || p.canCancel || p.canDelete;
  const windowHours = settings?.cancellationWindowHours;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-sm font-semibold text-slate-900">{a.reference}</p>
          <p className="mt-0.5 text-lg font-semibold text-slate-900">{a.service.name}</p>
          <p className="text-sm text-slate-600">{fmtDateLong(a.startTime)} · {fmtTimeRange(a.startTime, a.endTime)}</p>
        </div>
        <StatusBadge status={a.status} />
      </div>

      {a.status === 'CANCELLED' && (
        <Alert tone="error" title={`Cancelled on ${fmtDateTime(a.cancelledAt)}`}>
          {a.cancelReason ? `Reason: ${a.cancelReason}` : 'No reason was given.'}
        </Alert>
      )}
      {isPatient && a.status === 'PENDING' && <Alert tone="info">Waiting for the clinic to confirm this appointment.</Alert>}
      {isPatient && active && !p.canCancel && (
        <Alert tone="warning">
          This appointment starts in less than {windowHours} hours, so it can no longer be changed online. Please call the clinic
          {settings?.phone ? ` on ${settings.phone}` : ''}.
        </Alert>
      )}

      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <Detail label="Doctor">Dr. {a.employee.name}{a.employee.title ? <span className="block text-xs text-slate-500">{a.employee.title}</span> : null}</Detail>
        <Detail label="Duration">{fmtDuration(a.durationMinutes)}</Detail>
        <Detail label="Patient">
          {a.contactName}
          {staff && a.customer.name !== a.contactName && <span className="block text-xs text-slate-500">Account: {a.customer.name}</span>}
        </Detail>
        <Detail label="Contact">
          <a className="text-brand-700 hover:underline" href={`tel:${a.contactPhone.replace(/\s/g, '')}`}>{a.contactPhone}</a>
          <span className="block break-all text-slate-600">{a.contactEmail}</span>
        </Detail>
        <Detail label="Reason for visit" className="sm:col-span-2">
          {a.customerNotes ? <span className="whitespace-pre-line">{a.customerNotes}</span> : <span className="text-slate-400">Not provided</span>}
        </Detail>
        {staff && (
          <Detail label="Patient record" className="sm:col-span-2">
            <Link className="text-brand-700 hover:underline" to={`${isAdmin ? '/admin' : '/doctor'}/patients/${a.customer.id}`}>
              Open {a.customer.name}’s profile and history
            </Link>
          </Detail>
        )}
      </dl>

      {/* ------------------------------- payment ------------------------------- */}
      <section className="rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Consultation fee</p>
            <p className="mt-0.5 text-xl font-semibold text-slate-900">{a.price === 0 ? 'Free' : fmtMoney(a.price, a.currency)}</p>
            {payment && a.price > 0 && (
              <p className="mt-0.5 text-xs text-slate-500">
                {PAYMENT_METHOD[payment.method]}
                {payment.paidAt ? ` · paid ${fmtDateTime(payment.paidAt)}` : ''}
                {payment.refundAmount ? ` · refunded ${fmtMoney(payment.refundAmount, payment.currency)}` : ''}
              </p>
            )}
          </div>
          {payment && <PaymentBadge status={payment.status} refundStatus={payment.refundStatus} />}
        </div>
        {payment?.refundStatus === 'REQUESTED' && (
          <p className="mt-3 text-xs text-amber-800">
            {staff ? 'This appointment was cancelled after payment. ' : 'A refund is due for this cancelled appointment. '}
            {isAdmin ? <Link className="font-medium underline" to="/admin/payments">Process the refund under Payments.</Link> : staff ? 'An administrator needs to process the refund.' : 'The clinic will process it.'}
          </p>
        )}
        {(canPayOnline || (p.canRecordPayment && payment?.status === 'PENDING' && a.status !== 'CANCELLED')) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {canPayOnline && <Button size="sm" icon={CreditCard} onClick={pay} loading={busy === 'pay'}>Pay online</Button>}
            {p.canRecordPayment && payment?.status === 'PENDING' && a.status !== 'CANCELLED' && (
              <Button size="sm" variant="secondary" icon={Banknote} onClick={() => setDialog('cash')}>Record cash payment</Button>
            )}
          </div>
        )}
        {staff && a.payments?.length > 1 && (
          <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
            {a.payments.map((t) => (
              <li key={t.id} className="flex justify-between gap-3">
                <span>{fmtDateTime(t.createdAt)} · {PAYMENT_METHOD[t.method]} · {t.status}</span>
                <span className="tabular-nums">{fmtMoney(t.amount, t.currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------------------------- internal notes ---------------------------- */}
      {p.canEditInternalNotes && (
        <section>
          <Textarea label="Internal notes" hint="Visible to clinic staff only – never shown to the patient." value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} rows={3} />
          <div className="mt-2 flex justify-end">
            <Button size="sm" variant="secondary" icon={Save} onClick={saveNotes} loading={busy === 'notes'} disabled={notes === (a.internalNotes ?? '')}>
              Save notes
            </Button>
          </div>
        </section>
      )}

      {/* -------------------------------- actions -------------------------------- */}
      {hasActions && (
        <section className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          {p.canConfirm && <Button icon={Check} onClick={confirm} loading={busy === 'confirm'}>Confirm</Button>}
          {p.canComplete && <Button icon={CheckCheck} onClick={() => setDialog('complete')}>Mark completed</Button>}
          {p.canMarkNoShow && <Button variant="secondary" icon={UserX} onClick={() => setDialog('noshow')}>No-show</Button>}
          {p.canReschedule && <Button variant="secondary" icon={CalendarClock} onClick={() => setDialog('reschedule')}>Reschedule</Button>}
          {p.canCancel && <Button variant="danger-outline" icon={XCircle} onClick={() => setDialog('cancel')}>Cancel appointment</Button>}
          {p.canDelete && <Button variant="ghost" icon={Trash2} onClick={() => setDialog('delete')}>Delete record</Button>}
        </section>
      )}
      {staff && a.status === 'CONFIRMED' && !p.canComplete && (
        <p className="text-xs text-slate-500">“Mark completed” and “No-show” become available once the appointment has started.</p>
      )}

      {/* -------------------------------- history -------------------------------- */}
      <section>
        <h3 className="text-sm font-semibold text-slate-900">Status history</h3>
        <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4">
          {a.statusHistory.map((h) => (
            <li key={h.id} className="relative">
              <span className="absolute -left-[23px] top-1 h-3 w-3 rounded-full border-2 border-white" style={{ backgroundColor: APPOINTMENT_STATUS[h.toStatus].color }} aria-hidden="true" />
              <p className="text-sm font-medium text-slate-900">
                {h.fromStatus === h.toStatus ? 'Rescheduled' : h.fromStatus ? `${APPOINTMENT_STATUS[h.fromStatus].label} → ${APPOINTMENT_STATUS[h.toStatus].label}` : `Booked (${APPOINTMENT_STATUS[h.toStatus].label})`}
              </p>
              {h.note && <p className="text-sm text-slate-600">{h.note}</p>}
              <p className="text-xs text-slate-500">
                {fmtDateTime(h.createdAt)}
                {h.changedBy ? ` · ${h.changedBy.name} (${ROLE_LABEL[h.changedBy.role]})` : ''}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {/* -------------------------------- dialogs -------------------------------- */}
      <ConfirmDialog
        open={dialog === 'cancel'}
        onClose={() => setDialog(null)}
        title="Cancel this appointment?"
        message={
          <>
            <p>{a.service.name} on {fmtDateTime(a.startTime)} with Dr. {a.employee.name} will be cancelled and the time slot released. This cannot be undone.</p>
            {payment?.status === 'PAID' && a.price > 0 && <p className="mt-2 font-medium text-slate-800">The fee has been paid, so a refund will be requested.</p>}
          </>
        }
        confirmLabel="Cancel appointment"
        cancelLabel="Keep appointment"
        reasonLabel="Reason"
        reasonRequired={staff}
        onConfirm={(reason) => setStatus('CANCELLED', reason, 'Appointment cancelled.')}
      />
      <ConfirmDialog
        open={dialog === 'complete'}
        onClose={() => setDialog(null)}
        tone="primary"
        title="Mark as completed?"
        message="Confirm that the patient was seen. A completed appointment cannot be changed afterwards."
        confirmLabel="Mark completed"
        onConfirm={() => setStatus('COMPLETED', null, 'Appointment marked as completed.')}
      />
      <ConfirmDialog
        open={dialog === 'noshow'}
        onClose={() => setDialog(null)}
        title="Mark as no-show?"
        message="Use this when the patient did not attend. This cannot be changed afterwards."
        confirmLabel="Mark no-show"
        reasonLabel="Note (optional)"
        onConfirm={(note) => setStatus('NO_SHOW', note, 'Appointment marked as no-show.')}
      />
      <ConfirmDialog
        open={dialog === 'cash'}
        onClose={() => setDialog(null)}
        tone="primary"
        title="Record cash payment?"
        message={`Confirm that ${fmtMoney(a.price, a.currency)} was received from the patient at the clinic.`}
        confirmLabel="Record payment"
        reasonLabel="Note (optional)"
        onConfirm={markCashPaid}
      />
      <ConfirmDialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title="Delete this record?"
        message="The appointment will be removed from all lists and reports. Use this only for records created by mistake."
        confirmLabel="Delete record"
        onConfirm={remove}
      />
      {p.canReschedule && <RescheduleModal appointment={a} open={dialog === 'reschedule'} onClose={() => setDialog(null)} onDone={refresh} />}
    </div>
  );
}
