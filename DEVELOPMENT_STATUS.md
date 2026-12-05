# Development status

Last updated: 2026-12-05

## Test results (this workspace)

| Suite | Result | Command |
|---|---|---|
| API – Vitest + Supertest, real PostgreSQL | **154 / 154 passed** | `npm test` |
| End-to-end – Playwright, Chromium (desktop 1366 px, tablet 820 px, phone Pixel 7) | **41 / 41 passed** | `npm run e2e` |
| Frontend production build | passes | `npm run build` |

## Modules

| # | Module | Status | How it was tested |
|---|---|---|---|
| 1 | Authentication (register, login, logout, forgot/reset, refresh rotation, roles, protected routes, sessions) | Done | API tests; E2E: register, validation, wrong password, role landing pages, session after reload, full reset flow, route guards |
| 2 | Admin dashboard (totals, revenue, status chart, monthly chart, recent, upcoming) | Done | API tests on the numbers; E2E compares the on-screen total with the API |
| 3 | Service management (CRUD, departments, duration, price, image upload, status, eligible doctors) | Done | API tests; E2E: create, validate, search, edit, deactivate, delete; department CRUD. Image upload: API tests only |
| 4 | Doctor management (CRUD, services, weekly hours, breaks, time off, special days, history) | Done | API tests; E2E: create doctor, new doctor signs in, change and persist weekly schedule. Breaks / time off / special days: API tests + availability engine tests, not driven through the browser |
| 5 | Patient management (list, search, profile, history, activate/deactivate) | Done | API tests; E2E: register walk-in with temporary password, profile page, deactivate blocks sign-in |
| 6 | Booking wizard (service → doctor/any → date → time → details → review → confirmation, unique reference) | Done | E2E: full flow as patient, sign-in detour keeps the selection, admin booking on behalf of a patient |
| 7 | Calendar (day / week / month, doctor and service filters, status colours, details popup) | Done | E2E: three views render, events shown, popup opens. Filters: exercised by API tests of `/appointments/calendar` |
| 8 | Availability engine (hours, breaks, holidays, special days, duration, buffer, server re-check, concurrency) | Done | Unit tests of the engine; API tests incl. 8 simultaneous bookings → 1 success and direct tests of the database exclusion constraints; E2E: booked slot disappears, second booking gets 409 |
| 9 | Appointment management (statuses, reschedule, cancel with reason, internal notes, status history) | Done | API tests of every transition and permission; E2E: reschedule, confirm, notes hidden from the patient, cancel |
| 10 | Notifications (in-app records, e-mail through SMTP, reminders) | Done – e-mail delivery not exercised against a real provider | API tests with a stub transport (SENT / FAILED / SKIPPED); E2E: without SMTP the UI states that nothing was e-mailed |
| 11 | Payments (cash, Razorpay order/verify/refund, transaction history, refund status) | Done – Razorpay not exercised against the real service | API tests (Razorpay HTTP calls stubbed, real signature check); E2E: record cash payment, cancellation creates a refund request, admin processes the refund |
| 12 | Reports (appointments daily/weekly/monthly, doctors, services, revenue, cancellations, patients; filters, search, pagination, CSV, PDF, charts) | Done | API tests of the calculations and CSV; E2E: all six tabs load, total equals the API, CSV and PDF files download. PDF content was not inspected |
| 13 | Business settings (profile, logo, opening hours, currency, time zone, booking rules, cancellation policy) | Done | API tests; E2E: save and apply |
| – | Responsive layout | Done | E2E on three viewports: no horizontal scrolling on public, admin and patient pages; mobile navigation drawer |

## Not verified / known limitations

These are the things you should not assume work until checked.

1. **Vercel deployment was not executed.** `vercel.json`, `api/index.js` and `api/reminders.js` are written from the documentation; no deployment was made (no Vercel or Neon account in this workspace). Points most likely to need attention on the first deploy: the Prisma engine being bundled into the functions (`includeFiles`), and the schedule trigger (`experimentalTriggers: schedule/v1beta`, a beta feature of Vercel Schedules).
2. **No real e-mail was sent.** SMTP delivery is implemented with Nodemailer and tested with a stub. Until `SMTP_*` is configured, notifications are stored as "Not e-mailed" and password-reset e-mails are not sent (the screen says so).
3. **Razorpay was not called for real.** Order creation, signature verification and refunds are tested against a stubbed HTTP layer. Test with `rzp_test_` keys before relying on it. There is **no Razorpay webhook**: if a patient pays but closes the browser before the confirmation returns, the payment stays "Unpaid" here and must be reconciled from the Razorpay dashboard.
4. **Rate limiting is per server instance** (in memory). On serverless it is a soft limit only.
5. **A refund request cannot be declined** in the UI; it can only be processed or left open.
6. **Clinic-registered patients** can sign in only if the admin sets the optional temporary password, or after "Forgot password" (which needs e-mail).
7. **Uploaded images are stored in PostgreSQL** (max 2 MB each). Fine for a clinic's catalogue; move to object storage for heavy use.
8. **Report exports are capped at 50,000 rows**; pickers for doctors/services load at most 100 entries.
9. **Time off does not cancel existing bookings** automatically; the admin is warned how many appointments fall in the period.
10. **Dependency audit:** `npm audit` reports 7 high-severity advisories in transitive packages: `deepmerge-ts` and `effect` (pulled in by the Prisma command-line tool – build-time tooling; fixing needs Prisma 7, a breaking upgrade that was not attempted) and an older `zod` copy nested under `@vercel/schedules` → `@vercel/oidc` (used only by the scheduled reminder function; `npm audit fix` did not resolve it). The application's own `zod` is current.
11. **Browsers:** automated tests ran in Chromium only. Firefox and Safari were not tested.
12. **Git:** the folder is not yet a git repository (`git init` was not run). `.gitignore` already excludes `.env`, `node_modules`, the local database and build output.
