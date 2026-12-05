import { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarCheck,
  CalendarX,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Receipt,
  Stethoscope,
  Undo2,
  UserX,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import api from '../../lib/api.js';
import {
  addDaysKey,
  APPOINTMENT_STATUS,
  APPOINTMENT_STATUS_ORDER,
  fmtDateKey,
  fmtMoney,
  fmtNumber,
  PAYMENT_METHOD,
  PAYMENT_STATUS,
  todayKey,
} from '../../lib/format.js';
import { useDebounced, useFetch } from '../../lib/hooks.js';
import { exportTablePdf, pdfMoney } from '../../lib/pdf.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  DataTable,
  Input,
  PageHeader,
  PaymentBadge,
  SearchInput,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
} from '../../components/ui/index.jsx';
import { HorizontalBar, SingleSeriesBar, StackedStatusBar } from '../../components/charts/Charts.jsx';

/* --------------------------------- helpers --------------------------------- */

const periodLabel = (groupBy) => (period) => {
  if (!period) return '';
  if (groupBy === 'month') return fmtDateKey(`${period}-01`, { month: 'short', year: 'numeric' });
  const day = fmtDateKey(period, { day: '2-digit', month: 'short' });
  return groupBy === 'week' ? `Wk of ${day}` : day;
};

const percent = (n) => `${fmtNumber(n)}%`;
const num = { align: 'right' };

/* ------------------------------ column factories ------------------------------ */
// `render` draws the table cell; `pdf` gives the plain text for the PDF.

const appointmentColumns = (money, pdfM) => [
  { key: 'reference', header: 'Reference', render: (r) => <span className="font-mono text-xs">{r.reference}</span> },
  { key: 'date', header: 'Date', sortable: true, render: (r) => fmtDateKey(r.date), className: 'whitespace-nowrap' },
  { key: 'time', header: 'Time' },
  { key: 'patient', header: 'Patient' },
  { key: 'doctor', header: 'Doctor' },
  { key: 'service', header: 'Service' },
  { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} />, pdf: (r) => APPOINTMENT_STATUS[r.status]?.label ?? r.status },
  { key: 'price', header: 'Fee', ...num, render: (r) => money(r.price), pdf: (r) => pdfM(r.price) },
  { key: 'paymentStatus', header: 'Payment', render: (r) => <PaymentBadge status={r.paymentStatus} />, pdf: (r) => PAYMENT_STATUS[r.paymentStatus]?.label ?? r.paymentStatus },
];

const cancellationColumns = (money, pdfM) => [
  { key: 'reference', header: 'Reference', render: (r) => <span className="font-mono text-xs">{r.reference}</span> },
  { key: 'date', header: 'Date', sortable: true, render: (r) => fmtDateKey(r.date), className: 'whitespace-nowrap' },
  { key: 'time', header: 'Time' },
  { key: 'patient', header: 'Patient' },
  { key: 'doctor', header: 'Doctor' },
  { key: 'service', header: 'Service' },
  { key: 'price', header: 'Fee', ...num, render: (r) => money(r.price), pdf: (r) => pdfM(r.price) },
  { key: 'cancelledOn', header: 'Cancelled on', render: (r) => (r.cancelledOn ? fmtDateKey(r.cancelledOn) : '—'), className: 'whitespace-nowrap' },
  { key: 'cancelledBy', header: 'Cancelled by', render: (r) => r.cancelledBy || '—' },
  { key: 'cancelReason', header: 'Reason', render: (r) => r.cancelReason || '—', className: 'max-w-56' },
];

const groupColumns = (first, second, money, pdfM) => [
  {
    key: 'name',
    header: first,
    sortable: true,
    render: (r) => (
      <div>
        <p className="font-medium text-slate-900">{r.name}</p>
        {r.subtitle && <p className="text-xs text-slate-500">{r.subtitle}</p>}
      </div>
    ),
  },
  { key: 'subtitle', header: second, pdfOnly: true },
  { key: 'total', header: 'Bookings', sortable: true, ...num },
  { key: 'upcoming', header: 'Upcoming', ...num },
  { key: 'completed', header: 'Completed', sortable: true, ...num },
  { key: 'cancelled', header: 'Cancelled', sortable: true, ...num },
  { key: 'noShow', header: 'No-show', sortable: true, ...num },
  { key: 'completionRate', header: 'Completion', ...num, render: (r) => percent(r.completionRate), pdf: (r) => `${r.completionRate}%` },
  { key: 'revenue', header: 'Net revenue', sortable: true, ...num, render: (r) => money(r.revenue), pdf: (r) => pdfM(r.revenue) },
];

const revenueColumns = (money, pdfM) => [
  { key: 'paidOn', header: 'Paid on', sortable: true, render: (r) => fmtDateKey(r.paidOn), className: 'whitespace-nowrap' },
  { key: 'paidAt', header: 'Time' },
  { key: 'reference', header: 'Reference', render: (r) => <span className="font-mono text-xs">{r.reference}</span> },
  { key: 'patient', header: 'Patient' },
  { key: 'doctor', header: 'Doctor' },
  { key: 'service', header: 'Service' },
  { key: 'method', header: 'Method', render: (r) => PAYMENT_METHOD[r.method] ?? r.method, pdf: (r) => PAYMENT_METHOD[r.method] ?? r.method },
  { key: 'amount', header: 'Amount', ...num, render: (r) => money(r.amount), pdf: (r) => pdfM(r.amount) },
  { key: 'refunded', header: 'Refunded', ...num, render: (r) => (r.refunded ? money(r.refunded) : '—'), pdf: (r) => (r.refunded ? pdfM(r.refunded) : '') },
  { key: 'net', header: 'Net', ...num, render: (r) => <span className="font-medium text-slate-900">{money(r.net)}</span>, pdf: (r) => pdfM(r.net) },
];

const customerColumns = (money, pdfM) => [
  {
    key: 'name',
    header: 'Patient',
    sortable: true,
    render: (r) => (
      <div>
        <p className="font-medium text-slate-900">{r.name}</p>
        <p className="text-xs text-slate-500">{r.email}</p>
      </div>
    ),
  },
  { key: 'email', header: 'E-mail', pdfOnly: true },
  { key: 'phone', header: 'Phone', render: (r) => r.phone || '—', className: 'whitespace-nowrap' },
  { key: 'total', header: 'Bookings', sortable: true, ...num },
  { key: 'upcoming', header: 'Upcoming', ...num },
  { key: 'completed', header: 'Completed', sortable: true, ...num },
  { key: 'cancelled', header: 'Cancelled', sortable: true, ...num },
  { key: 'noShow', header: 'No-show', sortable: true, ...num },
  { key: 'spent', header: 'Net paid', sortable: true, ...num, render: (r) => money(r.spent), pdf: (r) => pdfM(r.spent) },
  { key: 'lastVisit', header: 'Last visit', render: (r) => (r.lastVisit ? fmtDateKey(r.lastVisit) : '—'), className: 'whitespace-nowrap' },
];

/* -------------------------------- tab registry -------------------------------- */

const TABS = [
  { value: 'appointments', label: 'Appointments', icon: CalendarCheck },
  { value: 'employees', label: 'Doctors', icon: Stethoscope },
  { value: 'services', label: 'Services', icon: ClipboardList },
  { value: 'revenue', label: 'Revenue', icon: Wallet },
  { value: 'cancellations', label: 'Cancellations', icon: CalendarX },
  { value: 'customers', label: 'Patients', icon: Users },
];

const REPORTS = {
  appointments: {
    endpoint: '/reports/appointments',
    title: 'Appointments report',
    file: 'appointments',
    timeSeries: true,
    filters: ['status', 'doctor', 'service'],
    searchPlaceholder: 'Search reference, patient, doctor or service…',
    columns: appointmentColumns,
    emptyTitle: 'No appointments in this period',
    cards: (s, money) => [
      { label: 'Appointments', value: fmtNumber(s.total), icon: CalendarCheck, tone: 'brand' },
      { label: 'Completed', value: fmtNumber(s.byStatus.COMPLETED), icon: CheckCircle2, tone: 'green', hint: `${fmtNumber(s.byStatus.PENDING + s.byStatus.CONFIRMED)} still upcoming` },
      { label: 'Cancelled', value: fmtNumber(s.byStatus.CANCELLED), icon: XCircle, tone: 'red', hint: `${s.cancellationRate}% of bookings` },
      { label: 'No-shows', value: fmtNumber(s.byStatus.NO_SHOW), icon: UserX, tone: 'violet', hint: `${s.noShowRate}% of bookings` },
      { label: 'Booked value', value: money(s.bookedValue), icon: Wallet, tone: 'slate', hint: 'Fees of non-cancelled bookings' },
    ],
    summaryLines: (s, pdfM) => [
      ['Appointments', s.total],
      ...APPOINTMENT_STATUS_ORDER.map((k) => [APPOINTMENT_STATUS[k].label, s.byStatus[k]]),
      ['Booked value', pdfM(s.bookedValue)],
    ],
    chartTitle: 'Appointments over time',
    chartDescription: 'By scheduled date, split by status',
    chart: (series, { groupBy }) => <StackedStatusBar data={series} xKey="period" formatX={periodLabel(groupBy)} />,
  },
  employees: {
    endpoint: '/reports/employees',
    title: 'Doctor-wise bookings',
    file: 'doctor_bookings',
    grouped: true,
    defaultSort: 'total',
    searchPlaceholder: 'Search doctor…',
    columns: (money, pdfM) => groupColumns('Doctor', 'Title', money, pdfM),
    emptyTitle: 'No doctors found',
    cards: (s, money) => [
      { label: 'Bookings', value: fmtNumber(s.total), icon: CalendarCheck, tone: 'brand' },
      { label: 'Completed', value: fmtNumber(s.completed), icon: CheckCircle2, tone: 'green' },
      { label: 'Cancelled', value: fmtNumber(s.cancelled), icon: XCircle, tone: 'red' },
      { label: 'No-shows', value: fmtNumber(s.noShow), icon: UserX, tone: 'violet' },
      { label: 'Net revenue', value: money(s.revenue), icon: Wallet, tone: 'slate' },
    ],
    summaryLines: (s, pdfM) => [['Bookings', s.total], ['Completed', s.completed], ['Cancelled', s.cancelled], ['No-show', s.noShow], ['Net revenue', pdfM(s.revenue)]],
    chartTitle: 'Bookings per doctor',
    chartDescription: 'Top 10 by number of bookings',
    chart: (series) => <HorizontalBar data={series} nameKey="name" valueKey="total" name="Bookings" />,
  },
  services: {
    endpoint: '/reports/services',
    title: 'Service-wise bookings',
    file: 'service_bookings',
    grouped: true,
    defaultSort: 'total',
    searchPlaceholder: 'Search service or department…',
    columns: (money, pdfM) => groupColumns('Service', 'Department', money, pdfM),
    emptyTitle: 'No services found',
    cards: (s, money) => [
      { label: 'Bookings', value: fmtNumber(s.total), icon: CalendarCheck, tone: 'brand' },
      { label: 'Completed', value: fmtNumber(s.completed), icon: CheckCircle2, tone: 'green' },
      { label: 'Cancelled', value: fmtNumber(s.cancelled), icon: XCircle, tone: 'red' },
      { label: 'No-shows', value: fmtNumber(s.noShow), icon: UserX, tone: 'violet' },
      { label: 'Net revenue', value: money(s.revenue), icon: Wallet, tone: 'slate' },
    ],
    summaryLines: (s, pdfM) => [['Bookings', s.total], ['Completed', s.completed], ['Cancelled', s.cancelled], ['No-show', s.noShow], ['Net revenue', pdfM(s.revenue)]],
    chartTitle: 'Bookings per service',
    chartDescription: 'Top 10 by number of bookings',
    chart: (series) => <HorizontalBar data={series} nameKey="name" valueKey="total" name="Bookings" />,
  },
  revenue: {
    endpoint: '/reports/revenue',
    title: 'Revenue report',
    file: 'revenue',
    timeSeries: true,
    filters: ['method', 'doctor', 'service'],
    searchPlaceholder: 'Search reference, patient or payment id…',
    columns: revenueColumns,
    emptyTitle: 'No payments received in this period',
    cards: (s, money) => [
      { label: 'Net revenue', value: money(s.net), icon: Wallet, tone: 'green', hint: `${fmtNumber(s.transactions)} payment${s.transactions === 1 ? '' : 's'}` },
      { label: 'Gross received', value: money(s.gross), icon: Receipt, tone: 'brand' },
      { label: 'Refunds', value: money(s.refunds), icon: Undo2, tone: 'red' },
      { label: 'Paid at clinic', value: money(s.byMethod.CASH), icon: Wallet, tone: 'slate', hint: `Online: ${money(s.byMethod.ONLINE)}` },
      { label: 'Outstanding', value: money(s.outstanding), icon: FileText, tone: 'amber', hint: 'Unpaid fees of bookings in this period' },
    ],
    summaryLines: (s, pdfM) => [
      ['Net revenue', pdfM(s.net)],
      ['Gross', pdfM(s.gross)],
      ['Refunds', pdfM(s.refunds)],
      ['Paid at clinic', pdfM(s.byMethod.CASH)],
      ['Online', pdfM(s.byMethod.ONLINE)],
      ['Outstanding', pdfM(s.outstanding)],
    ],
    chartTitle: 'Net revenue over time',
    chartDescription: 'Payments received minus refunds, by payment date',
    chart: (series, { groupBy, money }) => (
      <SingleSeriesBar data={series} xKey="period" yKey="net" name="Net revenue" formatValue={money} formatX={periodLabel(groupBy)} allowDecimals />
    ),
  },
  cancellations: {
    endpoint: '/reports/cancellations',
    title: 'Cancelled appointments',
    file: 'cancellations',
    timeSeries: true,
    filters: ['doctor', 'service'],
    searchPlaceholder: 'Search reference, patient, doctor or service…',
    columns: cancellationColumns,
    emptyTitle: 'No cancellations in this period',
    cards: (s) => [{ label: 'Cancelled appointments', value: fmtNumber(s.total), icon: CalendarX, tone: 'red', hint: 'Scheduled within the selected dates' }],
    summaryLines: (s) => [['Cancelled appointments', s.total]],
    chartTitle: 'Cancellations over time',
    chartDescription: 'By the date the appointment was scheduled for',
    chart: (series, { groupBy }) => (
      <SingleSeriesBar data={series} xKey="period" yKey="cancelled" name="Cancelled" formatX={periodLabel(groupBy)} color="#ec4647" />
    ),
  },
  customers: {
    endpoint: '/reports/customers',
    title: 'Patient booking history',
    file: 'patient_bookings',
    grouped: true,
    defaultSort: 'total',
    searchPlaceholder: 'Search patient name, e-mail or phone…',
    columns: customerColumns,
    emptyTitle: 'No patients with bookings in this period',
    cards: (s, money) => [
      { label: 'Patients', value: fmtNumber(s.patients), icon: Users, tone: 'brand' },
      { label: 'Bookings', value: fmtNumber(s.bookings), icon: CalendarCheck, tone: 'blue' },
      { label: 'Net paid', value: money(s.spent), icon: Wallet, tone: 'green' },
    ],
    summaryLines: (s, pdfM) => [['Patients', s.patients], ['Bookings', s.bookings], ['Net paid', pdfM(s.spent)]],
    chartTitle: 'Most frequent patients',
    chartDescription: 'Top 10 by number of bookings',
    chart: (series) => <HorizontalBar data={series} nameKey="name" valueKey="total" name="Bookings" />,
  },
};

/* ----------------------------------- one tab ----------------------------------- */

function ReportTab({ tab, range, doctors, services }) {
  const config = REPORTS[tab];
  const toast = useToast();
  const { settings } = useSettings();

  const [groupBy, setGroupBy] = useState('day');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState(config.defaultSort ?? 'date');
  const [sortOrder, setSortOrder] = useState('desc');
  const [exporting, setExporting] = useState(null);
  const debouncedSearch = useDebounced(search);

  const has = (f) => config.filters?.includes(f);
  const change = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  const params = useMemo(
    () => ({
      from: range.from,
      to: range.to,
      search: debouncedSearch,
      sortOrder,
      ...(config.grouped ? { sortBy } : {}),
      ...(config.timeSeries ? { groupBy } : {}),
      ...(has('status') ? { status } : {}),
      ...(has('doctor') ? { employeeId } : {}),
      ...(has('service') ? { serviceId } : {}),
      ...(has('method') ? { method } : {}),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.from, range.to, debouncedSearch, sortOrder, sortBy, groupBy, status, employeeId, serviceId, method, tab],
  );

  const invalidRange = !range.from || !range.to || range.to < range.from;
  const { data, meta, loading, refreshing, error, reload } = useFetch(
    () => api.get(config.endpoint, { ...params, page, pageSize: 10 }),
    [JSON.stringify(params), page],
    { enabled: !invalidRange },
  );

  const currency = data?.currency ?? settings?.currency ?? 'INR';
  const money = (n) => fmtMoney(n, currency);
  const pdfM = (n) => pdfMoney(n, currency);
  const allColumns = useMemo(() => config.columns(money, pdfM), [tab, currency]); // eslint-disable-line react-hooks/exhaustive-deps
  const tableColumns = allColumns.filter((c) => !c.pdfOnly);

  const onSort = (key) => {
    // time-series reports can only be ordered by date; grouped ones by column
    if (config.grouped) {
      if (sortBy === key) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
      else {
        setSortBy(key);
        setSortOrder(key === 'name' ? 'asc' : 'desc');
      }
    } else {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    }
    setPage(1);
  };

  const rangeText = `${fmtDateKey(range.from)} to ${fmtDateKey(range.to)}`;

  const exportCsv = async () => {
    setExporting('csv');
    try {
      await api.download(config.endpoint, { ...params, format: 'csv' }, `${config.file}_${range.from}_to_${range.to}.csv`);
      toast.success('CSV export downloaded.');
    } catch (e) {
      toast.error(e, 'Could not export the CSV file.');
    } finally {
      setExporting(null);
    }
  };

  const exportPdf = async () => {
    setExporting('pdf');
    try {
      const all = await api.get(config.endpoint, { ...params, format: 'all' });
      const columns = allColumns.map((c) => ({ key: c.key, label: c.header, align: c.align }));
      const rows = all.data.rows.map((row) => Object.fromEntries(allColumns.map((c) => [c.key, c.pdf ? c.pdf(row) : (row[c.key] ?? '')])));
      exportTablePdf({
        title: `${settings?.businessName ? `${settings.businessName} – ` : ''}${config.title}`,
        subtitle: `${rangeText}${config.timeSeries ? ` · grouped by ${groupBy}` : ''} · ${rows.length} row${rows.length === 1 ? '' : 's'}`,
        columns,
        rows,
        summary: config.summaryLines(all.data.summary, pdfM),
        filename: `${config.file}_${range.from}_to_${range.to}.pdf`,
      });
      toast.success('PDF export downloaded.');
    } catch (e) {
      toast.error(e, 'Could not create the PDF.');
    } finally {
      setExporting(null);
    }
  };

  if (invalidRange) {
    return <Alert tone="warning">Choose a valid date range: the end date must not be before the start date.</Alert>;
  }

  const cards = data ? config.cards(data.summary, money) : [];

  return (
    <div className="space-y-6">
      {/* tab-specific filters + export */}
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <SearchInput value={search} onChange={change(setSearch)} placeholder={config.searchPlaceholder} className="w-full sm:w-72" />
          {config.timeSeries && (
            <Select
              label="Group by"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
              options={[
                { value: 'day', label: 'Daily' },
                { value: 'week', label: 'Weekly' },
                { value: 'month', label: 'Monthly' },
              ]}
              wrapperClassName="w-full sm:w-36"
            />
          )}
          {has('status') && (
            <Select
              label="Status"
              value={status}
              onChange={(e) => change(setStatus)(e.target.value)}
              placeholder="All statuses"
              options={APPOINTMENT_STATUS_ORDER.map((s) => ({ value: s, label: APPOINTMENT_STATUS[s].label }))}
              wrapperClassName="w-full sm:w-40"
            />
          )}
          {has('method') && (
            <Select
              label="Payment method"
              value={method}
              onChange={(e) => change(setMethod)(e.target.value)}
              placeholder="All methods"
              options={Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }))}
              wrapperClassName="w-full sm:w-40"
            />
          )}
          {has('doctor') && (
            <Select
              label="Doctor"
              value={employeeId}
              onChange={(e) => change(setEmployeeId)(e.target.value)}
              placeholder="All doctors"
              options={doctors.map((d) => ({ value: d.id, label: d.name }))}
              wrapperClassName="w-full sm:w-48"
            />
          )}
          {has('service') && (
            <Select
              label="Service"
              value={serviceId}
              onChange={(e) => change(setServiceId)(e.target.value)}
              placeholder="All services"
              options={services.map((s) => ({ value: s.id, label: s.name }))}
              wrapperClassName="w-full sm:w-48"
            />
          )}
          <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">
            <Button variant="secondary" icon={Download} onClick={exportCsv} loading={exporting === 'csv'} disabled={Boolean(exporting) || loading} className="flex-1 sm:flex-none">
              CSV
            </Button>
            <Button variant="secondary" icon={FileText} onClick={exportPdf} loading={exporting === 'pdf'} disabled={Boolean(exporting) || loading} className="flex-1 sm:flex-none">
              PDF
            </Button>
          </div>
        </div>
      </Card>

      {/* summary */}
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5" aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : (
        cards.length > 0 && (
          <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${cards.length >= 5 ? 'lg:grid-cols-5' : cards.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
            {cards.map((c) => (
              <StatCard key={c.label} {...c} />
            ))}
          </div>
        )
      )}

      {/* chart */}
      {data && (
        <Card className={refreshing ? 'opacity-70' : ''}>
          <CardHeader title={config.chartTitle} description={`${config.chartDescription} · ${rangeText}`} className="mb-4" />
          {config.chart(data.series, { groupBy, money })}
        </Card>
      )}

      {/* rows */}
      <DataTable
        columns={tableColumns}
        rows={data?.rows}
        rowKey="id"
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRetry={reload}
        sortBy={config.grouped ? sortBy : config.columns === revenueColumns ? 'paidOn' : 'date'}
        sortOrder={sortOrder}
        onSort={onSort}
        meta={meta}
        onPageChange={setPage}
        emptyIcon={BarChart3}
        emptyTitle={config.emptyTitle}
        emptyDescription="Try a wider date range or remove some filters."
      />
    </div>
  );
}

/* ------------------------------------ page ------------------------------------ */

export default function Reports() {
  const [tab, setTab] = useState('appointments');
  const today = todayKey();
  const [range, setRange] = useState({ from: addDaysKey(today, -29), to: today });

  const doctors = useFetch(() => api.get('/employees', { pageSize: 100 }), []);
  const services = useFetch(() => api.get('/services', { includeInactive: true, pageSize: 100 }), []);

  const quick = [
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: addDaysKey(today, -6), to: today },
    { label: 'Last 30 days', from: addDaysKey(today, -29), to: today },
    { label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  ];

  return (
    <>
      <PageHeader title="Reports" description="Appointments, revenue and booking history for any date range." />

      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Input label="From" type="date" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} wrapperClassName="w-full sm:w-44" />
          <Input label="To" type="date" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} wrapperClassName="w-full sm:w-44" />
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick date ranges">
            {quick.map((q) => {
              const active = range.from === q.from && range.to === q.to;
              return (
                <Button key={q.label} size="sm" variant={active ? 'primary' : 'secondary'} aria-pressed={active} onClick={() => setRange({ from: q.from, to: q.to })} className="h-10">
                  {q.label}
                </Button>
              );
            })}
          </div>
        </div>
      </Card>

      <Tabs tabs={TABS} value={tab} onChange={setTab} className="mb-6" />

      {(doctors.error || services.error) && (
        <Alert tone="warning" className="mb-4">
          The doctor and service filters could not be loaded.{' '}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              doctors.reload();
              services.reload();
            }}
          >
            Try again
          </button>
        </Alert>
      )}

      {/* keyed by tab so each report keeps its own filters, page and data */}
      <ReportTab key={tab} tab={tab} range={range} doctors={doctors.data ?? []} services={services.data ?? []} />
    </>
  );
}
