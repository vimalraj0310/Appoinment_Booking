import { useEffect, useState } from 'react';
import { Banknote, CreditCard, Undo2 } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { fmtDateTime, fmtMoney, PAYMENT_METHOD } from '../../lib/format.js';
import { useAction, useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, ConfirmDialog, DataTable, Input, Modal, PageHeader, PaymentBadge, SearchInput, Select, Textarea } from '../../components/ui/index.jsx';

const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Unpaid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'FAILED', label: 'Failed' },
];
const METHOD_OPTIONS = [
  { value: 'CASH', label: PAYMENT_METHOD.CASH },
  { value: 'ONLINE', label: PAYMENT_METHOD.ONLINE },
];
const REFUND_OPTIONS = [
  { value: 'REQUESTED', label: 'Refund due' },
  { value: 'PROCESSED', label: 'Refund processed' },
  { value: 'FAILED', label: 'Refund failed' },
  { value: 'NONE', label: 'No refund' },
];

const canRefund = (p) => p.status === 'PAID' && p.refundStatus !== 'PROCESSED' && p.amount > 0;

function RefundModal({ payment, onClose, onDone }) {
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const open = Boolean(payment);

  useEffect(() => {
    if (!payment) return;
    setAmount(String(payment.amount));
    setNote('');
    setErrors({});
    setFormError(null);
  }, [payment]);

  const submit = (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!amount || Number.isNaN(value) || value <= 0) return setErrors({ amount: 'Enter an amount greater than zero' });
    if (value > payment.amount) return setErrors({ amount: `The refund cannot exceed ${fmtMoney(payment.amount, payment.currency)}` });
    setErrors({});
    setFormError(null);
    return run(async () => {
      try {
        await api.post(`/payments/${payment.id}/refund`, { amount: value, note });
        toast.success(value === payment.amount ? 'Payment refunded in full.' : `Partial refund of ${fmtMoney(value, payment.currency)} recorded.`);
        onDone();
        onClose();
      } catch (err) {
        const fe = fieldErrors(err);
        setErrors(fe);
        // e.g. the payment provider rejected the refund
        if (!Object.keys(fe).length) setFormError(errorMessage(err));
        onDone(); // a failed provider refund changes the refund status
      }
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      title="Refund payment"
      description={payment ? `${payment.appointment.reference} · ${payment.appointment.patientName}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="danger" type="submit" form="refund-form" loading={busy}>Refund</Button>
        </>
      }
    >
      {payment && (
        <form id="refund-form" onSubmit={submit} className="space-y-4" noValidate>
          {formError && <Alert title="The refund was not processed">{formError}</Alert>}
          <Alert tone="info">
            {payment.method === 'ONLINE'
              ? 'This was paid online. The refund is sent to Razorpay first and is recorded only if Razorpay accepts it.'
              : 'This was paid at the clinic. Recording the refund here does not move any money — hand the amount back to the patient.'}
          </Alert>
          <Input
            label={`Refund amount (${payment.currency})`}
            required
            type="number"
            min="0.01"
            max={payment.amount}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            error={errors.amount}
            hint={`Paid: ${fmtMoney(payment.amount, payment.currency)}. Lower the amount for a partial refund.`}
          />
          <Textarea label="Note" value={note} onChange={(e) => setNote(e.target.value)} error={errors.note} maxLength={300} placeholder="Optional" rows={2} />
        </form>
      )}
    </Modal>
  );
}

/** Payment transaction history with cash recording and refunds. */
export default function Payments() {
  const toast = useToast();
  const { filters, setFilter, toggleSort } = useListParams({ sortBy: 'createdAt', sortOrder: 'desc', status: '', method: '', refundStatus: '', from: '', to: '' });
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const params = { ...filters, search: debounced };
  const { data, meta, loading, refreshing, error, reload } = useFetch(() => api.get('/payments', params), [JSON.stringify(params)]);
  const config = useFetch(() => api.get('/payments/config'), []);

  const [marking, setMarking] = useState(null);
  const [refunding, setRefunding] = useState(null);

  useEffect(() => {
    setFilter('page', 1);
  }, [debounced, setFilter]);

  const markPaid = async (note) => {
    try {
      await api.post(`/payments/${marking.id}/mark-paid`, { note });
      toast.success(`Cash payment recorded for ${marking.appointment.reference}.`);
      reload();
    } catch (err) {
      toast.error(err);
      reload();
      throw err;
    }
  };

  const columns = [
    { key: 'createdAt', header: 'Created', sortable: true, className: 'whitespace-nowrap', render: (p) => fmtDateTime(p.createdAt) },
    {
      key: 'appointment',
      header: 'Appointment',
      render: (p) => (
        <div className="min-w-0">
          <p className="font-medium text-slate-900">{p.appointment.reference}</p>
          <p className="text-xs text-slate-500">{p.appointment.patientName} · {p.appointment.serviceName}</p>
        </div>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (p) => (
        <div>
          <p>{PAYMENT_METHOD[p.method] ?? p.method}</p>
          {p.providerPaymentId && <p className="font-mono text-[11px] text-slate-400">{p.providerPaymentId}</p>}
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', sortable: true, align: 'right', render: (p) => fmtMoney(p.amount, p.currency) },
    { key: 'status', header: 'Status', render: (p) => <PaymentBadge status={p.status} /> },
    {
      key: 'refund',
      header: 'Refund',
      render: (p) =>
        p.refundStatus === 'NONE' ? (
          <span className="text-slate-400">—</span>
        ) : (
          <div>
            <PaymentBadge status="PAID" refundStatus={p.refundStatus} />
            {p.refundStatus === 'PROCESSED' && (
              <p className="mt-0.5 whitespace-nowrap text-xs text-slate-500">
                {fmtMoney(p.refundAmount, p.currency)} on {fmtDateTime(p.refundedAt)}
              </p>
            )}
          </div>
        ),
    },
    { key: 'paidAt', header: 'Paid on', sortable: true, className: 'whitespace-nowrap', render: (p) => (p.paidAt ? fmtDateTime(p.paidAt) : '—') },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (p) => (
        <div className="flex justify-end gap-2">
          {p.status === 'PENDING' && (
            <Button size="sm" variant="secondary" icon={Banknote} onClick={() => setMarking(p)}>Mark paid (cash)</Button>
          )}
          {canRefund(p) && (
            <Button size="sm" variant="danger-outline" icon={Undo2} onClick={() => setRefunding(p)}>Refund</Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Payments" description="Every payment transaction, with cash recording and refunds. Card details are never stored here." />

      {config.data && !config.data.onlinePayments && (
        <Alert tone="info" className="mb-4" title="Online payments are not configured">
          Razorpay keys are not set on the server, so patients can only choose "Pay at clinic". Record those payments here with "Mark paid (cash)".
        </Alert>
      )}
      {config.data?.onlinePayments && config.data.testMode && (
        <Alert tone="warning" className="mb-4" title="Razorpay test mode">
          Online payments use Razorpay test keys. No real money is collected.
        </Alert>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Reference, patient or payment id…" className="w-full sm:w-64" />
        <Select aria-label="Payment status" wrapperClassName="w-full sm:w-36" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} placeholder="Any status" options={STATUS_OPTIONS} />
        <Select aria-label="Payment method" wrapperClassName="w-full sm:w-36" value={filters.method} onChange={(e) => setFilter('method', e.target.value)} placeholder="Any method" options={METHOD_OPTIONS} />
        <Select aria-label="Refund status" wrapperClassName="w-full sm:w-40" value={filters.refundStatus} onChange={(e) => setFilter('refundStatus', e.target.value)} placeholder="Any refund state" options={REFUND_OPTIONS} />
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Input aria-label="Created from" type="date" wrapperClassName="flex-1 sm:w-40" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
          <span className="text-sm text-slate-400">to</span>
          <Input aria-label="Created to" type="date" wrapperClassName="flex-1 sm:w-40" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={data}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRetry={reload}
        sortBy={filters.sortBy}
        sortOrder={filters.sortOrder}
        onSort={toggleSort}
        meta={meta}
        onPageChange={(p) => setFilter('page', p)}
        emptyIcon={CreditCard}
        emptyTitle="No payments found"
        emptyDescription="A payment record is created for every booking. Try changing the filters."
      />

      <ConfirmDialog
        open={Boolean(marking)}
        onClose={() => setMarking(null)}
        onConfirm={markPaid}
        tone="primary"
        title="Record cash payment"
        confirmLabel="Mark as paid"
        reasonLabel="Note (optional)"
        message={
          marking && (
            <>
              Confirm that <strong>{fmtMoney(marking.amount, marking.currency)}</strong> was received at the clinic from <strong>{marking.appointment.patientName}</strong> for{' '}
              {marking.appointment.reference}.
            </>
          )
        }
      />
      <RefundModal payment={refunding} onClose={() => setRefunding(null)} onDone={reload} />
    </>
  );
}
