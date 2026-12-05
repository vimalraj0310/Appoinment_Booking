# CityCare – Clinic Appointment Booking & Management

A full-stack appointment system for hospitals and clinics. Patients book consultations online; doctors manage their schedule and visits; administrators run the clinic (services, doctors, patients, payments, reports, settings).

| Layer | Stack |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, React Router, Axios, Recharts, FullCalendar |
| Backend | Node.js 22, Express 5 REST API, JWT + rotating refresh cookie, bcrypt, Zod |
| Database | PostgreSQL, Prisma ORM (migrations + seed) |
| Tests | Vitest + Supertest (API, 154 tests), Playwright (end-to-end, 41 tests) |
| Hosting | Vercel (static frontend + serverless API + schedule), Neon PostgreSQL |

See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) for what is finished, what was tested, and what is not verified.

## Run it locally

Requirements: Node.js 22+. No PostgreSQL install is needed – a local PostgreSQL 17 is downloaded as an npm package and stored in `backend/.pgdata`.

```bash
npm install
cp backend/.env.example backend/.env      # then set JWT_ACCESS_SECRET (command is in the file)
npm run db:start                          # local PostgreSQL on port 5433
npm run db:migrate                        # create the tables
npm run db:seed                           # admin account + demo clinic data
npm run dev                               # API on :4000, web app on http://localhost:5173
```

To use your own PostgreSQL instead, set `DATABASE_URL` and `DIRECT_URL` in `backend/.env` and skip `db:start`.

### Demo accounts (development seed only)

| Role | E-mail | Password |
|---|---|---|
| Administrator | `admin@citycare.test` | `Admin@123` |
| Doctor | `anita.desai@citycare.test` (all seeded doctors) | `Doctor@123` |
| Patient | `priya.menon@example.test` (all seeded patients) | `Patient@123` |

In production the seed creates only the administrator from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (no demo data unless `SEED_DEMO=true`).

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Database + API + web app with reload |
| `npm run build` | Production build of the frontend (`frontend/dist`) |
| `npm test` | API tests against the `clinic_test` database |
| `npm run e2e` | Playwright tests; starts its own servers and a throw-away `clinic_e2e` database (first time: `npx playwright install chromium`) |
| `npm run db:start` / `db:stop` | Local PostgreSQL |
| `npm run db:migrate` / `db:seed` | Apply migrations / seed |

## Project structure

```
api/                 Vercel entry points (index.js = Express app, reminders.js = scheduled job)
backend/
  prisma/            schema.prisma, migrations, seed.js
  src/
    config/          validated environment
    lib/             prisma client, errors, time-zone helpers, http helpers
    middleware/      auth (JWT + roles), validation, rate limit, error handler
    modules/         auth, settings, media, services, employees, customers,
                     availability, appointments, payments, notifications, reports
  tests/             Vitest + Supertest
frontend/
  src/
    lib/             api client (token refresh), formatting, hooks, pdf export
    context/         auth, settings, toasts
    components/      ui kit, layout, booking wizard, appointments, schedule, charts
    pages/           public, admin, doctor, patient, shared
e2e/                 Playwright tests
vercel.json          build, routing (API + SPA fallback), schedule
```

Vocabulary: the database uses the generic names from the specification (`employees`, `customers`, `services`, `service_categories`); the interface calls them doctors, patients, services and departments.

## How the important parts work

**Roles.** Every API route checks the role on the server; the frontend guards only keep the UI tidy. Doctors see only their own appointments and patients; patients see only their own bookings (a foreign appointment answers 404).

**Sessions.** Sign-in returns a 15-minute access token (kept in memory, never in localStorage) and sets a 7-day refresh token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). The refresh token is stored only as a SHA-256 hash, is rotated on every use, and all sessions are revoked on password change/reset or deactivation.

**Availability.** Slots are computed on the server from: clinic opening hours ∩ the doctor's weekly hours, minus breaks, time off (holidays) and existing appointments including the service's buffer time; a "special working day" overrides the weekly pattern for one date; time off always wins. Minimum notice, booking horizon and slot interval come from Settings. All times are stored in UTC and shown in the clinic time zone.

**No double booking.** Creating or moving an appointment runs in one transaction that takes a per-doctor and per-patient advisory lock, re-checks availability, and is finally guarded by two PostgreSQL exclusion constraints (no overlapping active appointments per doctor, incl. buffer, or per patient). Eight simultaneous requests for one slot produce exactly one booking (tested).

**Appointment life cycle.** `PENDING → CONFIRMED → COMPLETED | NO_SHOW`, or `CANCELLED` from pending/confirmed. Every change is written to the status history with who did it. Patients can cancel or reschedule until the cancellation window (default 24 h) before the start.

**Notifications.** Every event stores a notification that the user sees in the app. E-mail is sent only when SMTP is configured; otherwise the record is marked `SKIPPED` and the interface says that no e-mail was sent. Reminders run hourly through a Vercel schedule (or the "Run reminders now" button).

**Payments.** Pay-at-clinic is recorded by staff. Online payment uses Razorpay Checkout (order created and signature verified on the server) and is switched off until `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` are set. Card details never reach this application. Refunds: Razorpay refunds go through the Razorpay API; cash refunds are bookkeeping entries.

**Uploads.** Service images, doctor photos and the logo (PNG/JPEG/WebP ≤ 2 MB, checked by file signature) are stored in the database because Vercel functions have no persistent disk.

## API overview

All routes are under `/api`. Success: `{ "data": …, "meta": … }`. Error: `{ "error": { "code", "message", "details" } }`.

| Area | Routes |
|---|---|
| Auth | `POST /auth/register · login · refresh · logout · forgot-password · reset-password · change-password`, `GET /auth/me`, `PUT /auth/profile` |
| Settings | `GET /settings` (public), `PUT /settings` (admin) |
| Catalogue | `/categories`, `/services` (CRUD, status), `POST /media`, `GET /media/:id` |
| Doctors | `/employees` (CRUD, status), `/employees/:id/schedule`, `/holidays`, `/special-days` |
| Patients | `/customers` (list, create, read, update, status) |
| Availability | `GET /availability`, `GET /availability/days` |
| Appointments | `/appointments` (list, create, read, reschedule/notes, status, delete), `GET /appointments/calendar` |
| Payments | `GET /payments`, `GET /payments/config`, `POST /payments/razorpay/order · verify`, `POST /payments/:id/mark-paid · refund` |
| Notifications | `GET /notifications`, `POST /notifications/read-all`, `PATCH /notifications/:id/read`, `POST /notifications/reminders/run` |
| Reports | `GET /reports/appointments · cancellations · employees · services · revenue · customers` (`format=json|csv|all`), `GET /dashboard/admin · employee` |

## Deploy to Vercel + Neon

> These steps follow the committed configuration but **have not been executed** from this workspace (no Vercel or Neon account was available). Expect to verify the first deployment.

1. **Database.** Create a Neon project. Copy the *pooled* connection string to `DATABASE_URL` and the *direct* one to `DIRECT_URL` (both with `?sslmode=require`).
2. **Project.** Push this repository to GitHub and import it in Vercel. Keep the root directory at the repository root; `vercel.json` sets the build command, output directory and routing.
3. **Environment variables.** Add the variables from [.env.example](.env.example) in Project Settings → Environment Variables. Required: `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `APP_URL`, `CORS_ORIGINS`.
4. **Deploy.** The build runs `prisma generate`, `prisma migrate deploy` and the frontend build. Migrations are therefore applied on every deployment.
5. **Create the administrator** once, from your machine, against the production database:
   ```bash
   cd backend
   NODE_ENV=production DATABASE_URL="<direct url>" DIRECT_URL="<direct url>" \
   SEED_ADMIN_EMAIL="you@clinic.example" SEED_ADMIN_PASSWORD="<strong password>" node prisma/seed.js
   ```
6. **Reminders.** `vercel.json` declares an hourly schedule that calls the private function `api/reminders.js`. It is active in production after the first deployment (check Project → Schedules).

Routing in production: `/api/*` → the Express function, `/assets/*` → static files with long-term caching, everything else → `index.html` (SPA fallback). Frontend and API share one origin, so cookies are first-party and CORS is only an allow-list safeguard.

## Security notes

- Passwords hashed with bcrypt (12 rounds); password rules enforced on the server.
- All input validated with Zod; database access only through Prisma (parameterised queries).
- Rate limiting on the whole API and stricter on auth routes. The counter is in memory per server instance – on serverless this is a soft limit; use the Vercel Firewall or a shared store for hard limits.
- Helmet security headers, CORS allow-list, 100 kB JSON body limit, CSV export protected against formula injection.
- Secrets live only in environment variables; `.env` files are git-ignored. The only value sent to the browser is the public Razorpay key id.
