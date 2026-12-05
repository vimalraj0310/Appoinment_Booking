import { useState } from 'react';
import { CalendarX, FilterX } from 'lucide-react';
import api from '../../lib/api.js';
import { APPOINTMENT_STATUS, APPOINTMENT_STATUS_ORDER, fmtDate, fmtMoney, fmtTimeRange } from '../../lib/format.js';
import { useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { Button, DataTable, Input, PaymentBadge, SearchInput, Select, StatusBadge } from '../ui/index.jsx';
import AppointmentDetailModal from './AppointmentDetailModal.jsx';

const DEFAULTS = { scope: '', status: '', employeeId: '', serviceId: '', from: '', to: '', sortBy: 'startTime', sortOrder: 'desc' };

/**
 * Filterable, sortable, paginated appointment table. The API limits the
 * rows to what the signed-in user may see (admin: all, doctor: own
 * patients, patient: own bookings).
 *
 *   <AppointmentsList />                                   full list with all filters
 *   <AppointmentsList fixed={{ customerId }} hideColumns={['patient']} />
 *   <AppointmentsList onRowClick={(a) => navigate(…)} />   instead of the details popup
 *
 * hideColumns: 'patient' | 'doctor' | 'service' | 'payment' | 'fee'
 */
export default function AppointmentsList({ fixed = {}, hideColumns = [], initial = {}, onRowClick, emptyAction }) {
  const { isAdmin, isPatient } = useAuth();
  const { filters, setFilter, setMany, toggleSort } = useListParams({ ...DEFAULTS, ...initial });
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const [openId, setOpenId] = useState(null);

  const params = { ...filters, search: q, ...fixed };
  const { data, meta, loading, refreshing, error, reload } = useFetch(() => api.get('/appointments', params), [JSON.stringify(params)]);

  const showDoctorFilter = isAdmin && !fixed.employeeId;
  const doctors = useFetch(() => api.get('/employees', { pageSize: 100 }), [], { enabled: showDoctorFilter });
  const services = useFetch(() => api.get('/services', { pageSize: 100, includeInactive: 'true' }), [], { enabled: !isPatient });

  const filtered = Boolean(q || filters.scope || filters.status || filters.employeeId || filters.serviceId || filters.from || filters.to);
  const clear = () => {
    setSearch('');
    setMany({ scope: '', status: '', employeeId: '', serviceId: '', from: '', to: '' });
  };

  const columns = [
    {
      key: 'startTime',
      header: 'Date & time',
      sortable: true,
      render: (a) => (
        <div className="whitespace-nowrap">
          <p className="font-medium text-slate-900">{fmtDate(a.startTime)}</p>
          <p className="text-xs text-slate-500">{fmtTimeRange(a.startTime, a.endTime)}</p>
        </div>
      ),
    },
    { key: 'reference', header: 'Reference', render: (a) => <span className="whitespace-nowrap font-mono text-xs text-slate-700">{a.reference}</span> },
    {
      key: 'patient',
      header: 'Patient',
      render: (a) => (
        <div className="min-w-32">
          <p className="font-medium text-slate-900">{a.contactName}</p>
          <p className="text-xs text-slate-500">{a.contactPhone}</p>
        </div>
      ),
    },
    { key: 'doctor', header: 'Doctor', render: (a) => <span className="whitespace-nowrap">Dr. {a.employee.name}</span> },
    { key: 'service', header: 'Service', render: (a) => <span className="block min-w-32">{a.service.name}</span> },
    { key: 'status', header: 'Status', sortable: true, render: (a) => <StatusBadge status={a.status} /> },
    { key: 'payment', header: 'Payment', render: (a) => (a.price === 0 ? <span className="text-xs text-slate-500">Free</span> : <PaymentBadge status={a.payment?.status} refundStatus={a.payment?.refundStatus} />) },
    { key: 'fee', header: 'Fee', sortable: true, sortKey: 'price', align: 'right', render: (a) => (a.price === 0 ? '—' : fmtMoney(a.price, a.currency)) },
  ].filter((c) => !hideColumns.includes(c.key));

  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <SearchInput value={search} onChange={setSearch} placeholder={isPatient ? 'Search reference or service…' : 'Search reference, patient, doctor…'} className="sm:col-span-2" label="Search appointments" />
        <Select aria-label="When" value={filters.scope} onChange={(e) => setFilter('scope', e.target.value)} placeholder="Any time" options={[{ value: 'upcoming', label: 'Upcoming' }, { value: 'past', label: 'Past' }]} />
        <Select aria-label="Status" value={filters.status} onChange={(e) => setFilter('status', e.target.value)} placeholder="All statuses" options={APPOINTMENT_STATUS_ORDER.map((s) => ({ value: s, label: APPOINTMENT_STATUS[s].label }))} />
        {showDoctorFilter && (
          <Select aria-label="Doctor" value={filters.employeeId} onChange={(e) => setFilter('employeeId', e.target.value)} placeholder="All doctors" options={(doctors.data ?? []).map((d) => ({ value: d.id, label: `Dr. ${d.name}` }))} />
        )}
        {!isPatient && (
          <Select aria-label="Service" value={filters.serviceId} onChange={(e) => setFilter('serviceId', e.target.value)} placeholder="All services" options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />
        )}
        <Input type="date" aria-label="From date" title="From date" value={filters.from} max={filters.to || undefined} onChange={(e) => setFilter('from', e.target.value)} />
        <Input type="date" aria-label="To date" title="To date" value={filters.to} min={filters.from || undefined} onChange={(e) => setFilter('to', e.target.value)} />
        {filtered && (
          <Button variant="ghost" icon={FilterX} onClick={clear} className="justify-self-start">Clear filters</Button>
        )}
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
        onPageChange={(page) => setFilter('page', page)}
        onRowClick={onRowClick ?? ((a) => setOpenId(a.id))}
        emptyIcon={CalendarX}
        emptyTitle={filtered ? 'No appointments match these filters' : 'No appointments yet'}
        emptyDescription={filtered ? 'Try changing or clearing the filters.' : isPatient ? 'When you book an appointment it will appear here.' : 'Bookings will appear here as soon as they are made.'}
        emptyAction={filtered ? <Button variant="secondary" size="sm" icon={FilterX} onClick={clear}>Clear filters</Button> : emptyAction}
      />

      {!onRowClick && <AppointmentDetailModal appointmentId={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </div>
  );
}
