import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

import authRoutes from './modules/auth/auth.routes.js';
import settingsRoutes from './modules/settings/settings.routes.js';
import mediaRoutes from './modules/media/media.routes.js';
import { categoriesRouter, servicesRouter } from './modules/services/services.routes.js';
import employeeRoutes from './modules/employees/employees.routes.js';
import customerRoutes from './modules/customers/customers.routes.js';
import availabilityRoutes from './modules/availability/availability.routes.js';
import appointmentRoutes from './modules/appointments/appointments.routes.js';
import paymentRoutes from './modules/payments/payments.routes.js';
import { cronRouter, notificationsRouter } from './modules/notifications/notifications.routes.js';
import { dashboardRouter, reportsRouter } from './modules/reports/reports.routes.js';

const app = express();

app.disable('x-powered-by');
// Behind Vercel's proxy (or any single reverse proxy): trust it for req.ip.
app.set('trust proxy', 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
app.use(
  cors({
    // Requests without an Origin header (same-origin, curl, server-to-server)
    // are allowed; browsers from other origins must be on the allow-list.
    origin(origin, callback) {
      if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  }),
);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ data: { status: 'ok', database: 'ok', time: new Date().toISOString() } });
  } catch {
    res.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is not reachable.' } });
  }
});

app.use('/api', apiLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/categories', categoriesRouter);
app.use('/api/services', servicesRouter);
app.use('/api/employees', employeeRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/notifications', notificationsRouter);
app.use('/api/cron', cronRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/reports', reportsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
