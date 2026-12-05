import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole, ROLES } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, sendCsv } from '../../lib/http.js';
import { forbidden } from '../../lib/errors.js';
import { isValidDate } from '../../lib/time.js';
import * as svc from './reports.service.js';

const date = z.string().refine(isValidDate, 'Use the format YYYY-MM-DD');
const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'];

const base = {
  from: date.optional(),
  to: date.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  // format=csv returns every matching row as a file; format=all returns
  // every row as JSON (used by the PDF export in the browser).
  format: z.enum(['json', 'csv', 'all']).default('json'),
};

const timeSeries = {
  ...base,
  groupBy: z.enum(['day', 'week', 'month']).default('day'),
  employeeId: z.string().uuid().optional(),
  serviceId: z.string().uuid().optional(),
};

const statusList = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined))
  .pipe(z.array(z.enum(STATUSES)).optional());

const grouped = (sortable) => ({
  ...base,
  sortBy: z.enum(sortable).default('total'),
});

/**
 * Shared responder: JSON (paginated), JSON with all rows, or a CSV download.
 * `columns` drives the CSV header and is also what the UI tables show.
 */
const respond = (name, columns, run) => async (req, res) => {
  const q = req.valid.query;
  const report = await run({ ...q, all: q.format !== 'json' });
  if (q.format === 'csv') {
    return sendCsv(res, `${name}_${report.range.from}_to_${report.range.to}.csv`, columns, report.rows);
  }
  return ok(res, { range: report.range, currency: report.currency, summary: report.summary, series: report.series, rows: report.rows }, report.meta);
};

const APPOINTMENT_COLUMNS = [
  { key: 'reference', label: 'Reference' },
  { key: 'date', label: 'Date' },
  { key: 'time', label: 'Time' },
  { key: 'patient', label: 'Patient' },
  { key: 'doctor', label: 'Doctor' },
  { key: 'service', label: 'Service' },
  { key: 'status', label: 'Status' },
  { key: 'price', label: 'Fee' },
  { key: 'paymentStatus', label: 'Payment' },
];

const GROUP_COLUMNS = (first) => [
  { key: 'name', label: first },
  { key: 'subtitle', label: first === 'Doctor' ? 'Title' : 'Department' },
  { key: 'total', label: 'Bookings' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'noShow', label: 'No-show' },
  { key: 'completionRate', label: 'Completion %' },
  { key: 'revenue', label: 'Net revenue' },
];

/* --------------------------------- /api/reports --------------------------------- */

export const reportsRouter = Router();
reportsRouter.use(authenticate, requireRole(ROLES.ADMIN));

reportsRouter.get(
  '/appointments',
  validate({ query: z.object({ ...timeSeries, status: statusList }) }),
  respond('appointments', APPOINTMENT_COLUMNS, svc.appointmentsReport),
);

reportsRouter.get(
  '/cancellations',
  validate({ query: z.object(timeSeries) }),
  respond(
    'cancellations',
    [
      ...APPOINTMENT_COLUMNS.filter((c) => !['status', 'paymentStatus'].includes(c.key)),
      { key: 'cancelledOn', label: 'Cancelled on' },
      { key: 'cancelledBy', label: 'Cancelled by' },
      { key: 'cancelReason', label: 'Reason' },
    ],
    svc.cancellationsReport,
  ),
);

reportsRouter.get(
  '/employees',
  validate({ query: z.object(grouped(['name', 'total', 'completed', 'cancelled', 'noShow', 'revenue'])) }),
  respond('doctor_bookings', GROUP_COLUMNS('Doctor'), svc.employeesReport),
);

reportsRouter.get(
  '/services',
  validate({ query: z.object(grouped(['name', 'total', 'completed', 'cancelled', 'noShow', 'revenue'])) }),
  respond('service_bookings', GROUP_COLUMNS('Service'), svc.servicesReport),
);

reportsRouter.get(
  '/revenue',
  validate({ query: z.object({ ...timeSeries, method: z.enum(['CASH', 'ONLINE']).optional() }) }),
  respond(
    'revenue',
    [
      { key: 'paidOn', label: 'Paid on' },
      { key: 'paidAt', label: 'Time' },
      { key: 'reference', label: 'Reference' },
      { key: 'patient', label: 'Patient' },
      { key: 'doctor', label: 'Doctor' },
      { key: 'service', label: 'Service' },
      { key: 'method', label: 'Method' },
      { key: 'amount', label: 'Amount' },
      { key: 'refunded', label: 'Refunded' },
      { key: 'net', label: 'Net' },
    ],
    svc.revenueReport,
  ),
);

reportsRouter.get(
  '/customers',
  validate({ query: z.object(grouped(['name', 'total', 'completed', 'cancelled', 'noShow', 'spent'])) }),
  respond(
    'patient_bookings',
    [
      { key: 'name', label: 'Patient' },
      { key: 'email', label: 'E-mail' },
      { key: 'phone', label: 'Phone' },
      { key: 'total', label: 'Bookings' },
      { key: 'upcoming', label: 'Upcoming' },
      { key: 'completed', label: 'Completed' },
      { key: 'cancelled', label: 'Cancelled' },
      { key: 'noShow', label: 'No-show' },
      { key: 'spent', label: 'Net paid' },
      { key: 'lastVisit', label: 'Last visit' },
    ],
    svc.customersReport,
  ),
);

/* -------------------------------- /api/dashboard -------------------------------- */

export const dashboardRouter = Router();
dashboardRouter.use(authenticate);

dashboardRouter.get('/admin', requireRole(ROLES.ADMIN), async (_req, res) => {
  ok(res, await svc.adminDashboard());
});

dashboardRouter.get('/employee', requireRole(ROLES.EMPLOYEE), async (req, res) => {
  if (!req.user.employeeId) throw forbidden();
  ok(res, await svc.employeeDashboard(req.user.employeeId));
});
