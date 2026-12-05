import { useState } from 'react';
import { BellOff, BellRing, CheckCheck } from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDateTime, NOTIFICATION_STATUS, NOTIFICATION_TYPE } from '../../lib/format.js';
import { useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, DeliveryBadge, EmptyState, ErrorState, PageHeader, PageLoader, Pagination, SearchInput, Select, Tabs, cx } from '../../components/ui/index.jsx';

const typeOptions = Object.entries(NOTIFICATION_TYPE).map(([value, label]) => ({ value, label }));
const statusOptions = Object.entries(NOTIFICATION_STATUS).map(([value, s]) => ({ value, label: s.label }));

/**
 * In-app notifications of the signed-in user. Administrators also get the
 * delivery log of every notification of the clinic, including whether an
 * e-mail was really sent, skipped (no provider) or failed.
 */
export default function Notifications() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [scope, setScope] = useState('mine');
  const { filters, setFilter, setMany } = useListParams({ type: '', status: '', unread: '' });
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [busy, setBusy] = useState(null);

  const all = scope === 'all';
  const params = { ...filters, scope, search: all ? q : '', status: all ? filters.status : '' };
  const { data, meta, loading, error, reload } = useFetch(() => api.get('/notifications', params), [JSON.stringify(params)]);

  const markRead = async (n) => {
    if (n.readAt || all) return;
    try {
      await api.patch(`/notifications/${n.id}/read`);
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  const markAll = async () => {
    setBusy('read');
    try {
      const { data: r } = await api.post('/notifications/read-all');
      toast.success(r.updated ? `${r.updated} notification${r.updated === 1 ? '' : 's'} marked as read.` : 'Everything is already read.');
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const runReminders = async () => {
    setBusy('reminders');
    try {
      const { data: r } = await api.post('/notifications/reminders/run');
      if (r.due === 0) toast.info(`No reminders are due (appointments in the next ${r.windowHours} hours have all been reminded).`);
      else if (!r.emailConfigured) toast.info(`${r.due} reminder${r.due === 1 ? '' : 's'} recorded, but no e-mail was sent: e-mail is not configured.`);
      else toast.success(`${r.sent} reminder e-mail${r.sent === 1 ? '' : 's'} sent${r.failed ? `, ${r.failed} failed` : ''}.`);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description={all ? 'Every notification created by the system and what happened to its e-mail.' : 'Updates about your appointments.'}
        actions={
          <>
            {isAdmin && <Button variant="secondary" icon={BellRing} onClick={runReminders} loading={busy === 'reminders'}>Run reminders now</Button>}
            {!all && <Button variant="secondary" icon={CheckCheck} onClick={markAll} loading={busy === 'read'} disabled={!meta?.unread}>Mark all as read</Button>}
          </>
        }
      />

      {meta && !meta.emailConfigured && (
        <Alert tone="warning" className="mb-4" title="E-mail delivery is not configured">
          Notifications are saved here, but no e-mails are being sent.
          {isAdmin ? ' Set the SMTP_* environment variables on the server to enable e-mail.' : ' Please check this page for updates.'}
        </Alert>
      )}

      {isAdmin && (
        <Tabs
          className="mb-4"
          value={scope}
          onChange={(v) => {
            setScope(v);
            setMany({ status: '', unread: '' });
          }}
          tabs={[
            { value: 'mine', label: 'My notifications', count: meta?.unread || undefined },
            { value: 'all', label: 'Delivery log' },
          ]}
        />
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {all && <SearchInput value={search} onChange={setSearch} placeholder="Search subject or recipient…" className="sm:w-72" label="Search notifications" />}
        <Select aria-label="Type" value={filters.type} onChange={(e) => setFilter('type', e.target.value)} placeholder="All types" options={typeOptions} wrapperClassName="sm:w-52" />
        {all ? (
          <Select aria-label="Delivery" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} placeholder="Any delivery status" options={statusOptions} wrapperClassName="sm:w-52" />
        ) : (
          <Select aria-label="Read state" value={filters.unread} onChange={(e) => setFilter('unread', e.target.value)} placeholder="Read and unread" options={[{ value: 'true', label: 'Unread only' }]} wrapperClassName="sm:w-52" />
        )}
      </div>

      <Card padded={false}>
        {loading ? (
          <PageLoader label="Loading notifications…" />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : data.length === 0 ? (
          <EmptyState icon={BellOff} title="No notifications" description={filters.type || filters.status || filters.unread || q ? 'Nothing matches these filters.' : 'You are all caught up.'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.map((n) => {
              const unread = !all && !n.readAt;
              return (
                <li key={n.id}>
                  <div
                    role={unread ? 'button' : undefined}
                    tabIndex={unread ? 0 : undefined}
                    onClick={() => markRead(n)}
                    onKeyDown={(e) => e.key === 'Enter' && markRead(n)}
                    className={cx('flex gap-3 px-5 py-4', unread && 'cursor-pointer bg-brand-50/40 hover:bg-brand-50')}
                    title={unread ? 'Mark as read' : undefined}
                  >
                    <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', unread ? 'bg-brand-600' : 'bg-transparent')} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className={cx('text-sm text-slate-900', unread ? 'font-semibold' : 'font-medium')}>{n.subject}</p>
                        {unread && <span className="sr-only">(unread)</span>}
                        <DeliveryBadge status={n.status} />
                      </div>
                      <p className="mt-1 whitespace-pre-line text-sm text-slate-600">{n.body}</p>
                      <p className="mt-1.5 text-xs text-slate-500">
                        {NOTIFICATION_TYPE[n.type]} · {fmtDateTime(n.createdAt)}
                        {n.appointmentReference ? ` · ${n.appointmentReference}` : ''}
                        {all ? ` · to ${n.recipient}` : ''}
                      </p>
                      {n.error && (all || n.status === 'FAILED') && <p className="mt-1 text-xs text-amber-800">{n.error}</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {meta && data?.length > 0 && <Pagination meta={meta} onPageChange={(page) => setFilter('page', page)} />}
      </Card>
    </>
  );
}
