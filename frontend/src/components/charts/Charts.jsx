// Reusable Recharts wrappers. Light theme only.
//
// Rules followed by every chart here:
//  - one axis (never a dual axis), recessive hairline grid, no axis lines
//  - thin bars (max 24px) with a 4px rounded data end, square at the baseline
//  - text always uses slate text colours; a swatch beside it carries identity
//  - a legend whenever there are two or more series, none for a single series
//  - a hover tooltip on every chart, and an accessible name on the wrapper
import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { APPOINTMENT_STATUS, APPOINTMENT_STATUS_ORDER, fmtCompact, fmtNumber } from '../../lib/format.js';
import { EmptyState } from '../ui/index.jsx';

export const CHART = {
  grid: '#e2e8f0',
  tick: { fill: '#64748b', fontSize: 12 },
  label: { fill: '#334155', fontSize: 12 },
  series: '#257de0',
  surface: '#ffffff',
  cursor: { fill: '#f1f5f9' },
  barSize: 24,
};

const truncate = (text, max) => {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

function ChartFrame({ label, height, empty, emptyTitle = 'No data for this period', children }) {
  if (empty) {
    return <EmptyState compact icon={BarChart3} title={emptyTitle} description="Try a different date range or filter." />;
  }
  return (
    <div role="img" aria-label={label} style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Tooltip card. Pass as <Tooltip content={<ChartTooltip formatValue formatLabel />} />.
 * `showTotal` adds a total row (stacked charts).
 */
export function ChartTooltip({ active, payload, label, formatValue = fmtNumber, formatLabel, showTotal = false, labelKey }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value !== undefined && p.value !== null);
  const heading = labelKey ? rows[0]?.payload?.[labelKey] : label;
  const total = rows.reduce((n, p) => n + Number(p.value || 0), 0);
  return (
    <div className="min-w-36 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      {heading !== undefined && heading !== '' && (
        <p className="mb-1.5 font-semibold text-slate-900">{formatLabel ? formatLabel(heading) : heading}</p>
      )}
      <ul className="space-y-1">
        {rows.map((p) => (
          <li key={p.dataKey ?? p.name} className="flex items-center justify-between gap-4 text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: p.payload?.__color ?? p.color ?? p.fill }} aria-hidden="true" />
              {p.name}
            </span>
            <span className="font-medium tabular-nums text-slate-900">{formatValue(p.value)}</span>
          </li>
        ))}
      </ul>
      {showTotal && rows.length > 1 && (
        <p className="mt-1.5 flex items-center justify-between gap-4 border-t border-slate-100 pt-1.5 text-slate-600">
          <span>Total</span>
          <span className="font-medium tabular-nums text-slate-900">{formatValue(total)}</span>
        </p>
      )}
    </div>
  );
}

function ChartLegend({ payload }) {
  if (!payload?.length) return null;
  return (
    <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-xs text-slate-600">
      {payload.map((entry) => (
        <li key={entry.value} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: entry.color }} aria-hidden="true" />
          {entry.value}
        </li>
      ))}
    </ul>
  );
}

/**
 * Appointment counts per status as horizontal bars. The status name is on
 * the axis and the count is printed at the bar tip, so colour is never the
 * only cue.  data: [{ status, count }]
 */
export function StatusBarChart({ data = [], height = 240 }) {
  const byStatus = new Map(data.map((d) => [d.status, d.count]));
  const rows = APPOINTMENT_STATUS_ORDER.map((status) => ({
    status,
    label: APPOINTMENT_STATUS[status].label,
    count: byStatus.get(status) ?? 0,
    __color: APPOINTMENT_STATUS[status].color,
  }));
  const total = rows.reduce((n, r) => n + r.count, 0);
  return (
    <ChartFrame label={`Appointments by status. ${rows.map((r) => `${r.label}: ${r.count}`).join(', ')}.`} height={height} empty={total === 0} emptyTitle="No appointments yet">
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 4 }} barCategoryGap="28%">
        <CartesianGrid horizontal={false} stroke={CHART.grid} strokeWidth={1} />
        <XAxis type="number" allowDecimals={false} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={fmtCompact} />
        <YAxis type="category" dataKey="label" width={84} tick={CHART.tick} tickLine={false} axisLine={false} />
        <Tooltip cursor={CHART.cursor} content={<ChartTooltip labelKey="label" />} />
        <Bar dataKey="count" name="Appointments" maxBarSize={CHART.barSize} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          {rows.map((r) => (
            <Cell key={r.status} fill={r.__color} />
          ))}
          <LabelList dataKey="count" position="right" formatter={fmtNumber} style={CHART.label} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

/** One measure over ordered categories (e.g. bookings per month). No legend: the card title names the series. */
export function SingleSeriesBar({ data = [], xKey, yKey, name = 'Value', formatValue = fmtNumber, formatX, formatAxis = fmtCompact, height = 260, color = CHART.series, allowDecimals = false }) {
  const empty = data.length === 0 || data.every((d) => !Number(d[yKey]));
  const fx = formatX ?? ((v) => v);
  return (
    <ChartFrame label={`${name} chart with ${data.length} values.`} height={height} empty={empty}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={CHART.grid} strokeWidth={1} />
        <XAxis dataKey={xKey} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={fx} minTickGap={16} interval="preserveStartEnd" />
        <YAxis width={44} allowDecimals={allowDecimals} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={formatAxis} />
        <Tooltip cursor={CHART.cursor} content={<ChartTooltip formatValue={formatValue} formatLabel={fx} />} />
        <Bar dataKey={yKey} name={name} fill={color} maxBarSize={CHART.barSize} radius={[4, 4, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartFrame>
  );
}

// bottom-to-top stacking order
const STACK = [
  { key: 'completed', status: 'COMPLETED' },
  { key: 'confirmed', status: 'CONFIRMED' },
  { key: 'pending', status: 'PENDING' },
  { key: 'cancelled', status: 'CANCELLED' },
  { key: 'noShow', status: 'NO_SHOW' },
];

/** Appointments per period, split by status. data rows: { [xKey], completed, confirmed, pending, cancelled, noShow } */
export function StackedStatusBar({ data = [], xKey = 'period', formatX, height = 300 }) {
  const empty = data.length === 0 || data.every((d) => STACK.every((s) => !Number(d[s.key])));
  const fx = formatX ?? ((v) => v);
  return (
    <ChartFrame label={`Appointments per period by status, ${data.length} periods.`} height={height} empty={empty}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke={CHART.grid} strokeWidth={1} />
        <XAxis dataKey={xKey} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={fx} minTickGap={16} interval="preserveStartEnd" />
        <YAxis width={40} allowDecimals={false} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={fmtCompact} />
        <Tooltip cursor={CHART.cursor} content={<ChartTooltip formatLabel={fx} showTotal />} />
        <Legend content={<ChartLegend />} />
        {STACK.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            stackId="status"
            name={APPOINTMENT_STATUS[s.status].label}
            fill={APPOINTMENT_STATUS[s.status].color}
            stroke={CHART.surface}
            strokeWidth={2}
            maxBarSize={CHART.barSize}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ChartFrame>
  );
}

/** Ranked horizontal bars (already sorted, top N). Value printed at the bar tip. */
export function HorizontalBar({ data = [], nameKey = 'name', valueKey = 'total', name = 'Value', formatValue = fmtNumber, limit = 10, color = CHART.series }) {
  const rows = data.slice(0, limit);
  const empty = rows.length === 0 || rows.every((d) => !Number(d[valueKey]));
  const height = Math.max(160, rows.length * 36 + 40);
  return (
    <ChartFrame label={`${name} ranking, top ${rows.length}.`} height={height} empty={empty}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 64, bottom: 4, left: 4 }} barCategoryGap="28%">
        <CartesianGrid horizontal={false} stroke={CHART.grid} strokeWidth={1} />
        <XAxis type="number" allowDecimals={false} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={fmtCompact} />
        <YAxis type="category" dataKey={nameKey} width={132} tick={CHART.tick} tickLine={false} axisLine={false} tickFormatter={(v) => truncate(v, 18)} interval={0} />
        <Tooltip cursor={CHART.cursor} content={<ChartTooltip formatValue={formatValue} labelKey={nameKey} />} />
        <Bar dataKey={valueKey} name={name} fill={color} maxBarSize={CHART.barSize} radius={[0, 4, 4, 0]} isAnimationActive={false}>
          <LabelList dataKey={valueKey} position="right" formatter={formatValue} style={CHART.label} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}
