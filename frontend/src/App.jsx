import { lazy, Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { homePathFor, useAuth } from './context/AuthContext.jsx';
import DashboardLayout from './components/layout/DashboardLayout.jsx';
import PublicLayout from './components/layout/PublicLayout.jsx';
import { PageLoader } from './components/ui/index.jsx';

// Pages are code-split so the public booking page does not download the
// admin dashboards, charts and calendar.
const Home = lazy(() => import('./pages/public/Home.jsx'));
const Book = lazy(() => import('./pages/public/Book.jsx'));
const Login = lazy(() => import('./pages/public/Login.jsx'));
const Register = lazy(() => import('./pages/public/Register.jsx'));
const ForgotPassword = lazy(() => import('./pages/public/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/public/ResetPassword.jsx'));

const AdminDashboard = lazy(() => import('./pages/admin/Dashboard.jsx'));
const AdminAppointments = lazy(() => import('./pages/admin/Appointments.jsx'));
const AdminNewAppointment = lazy(() => import('./pages/admin/NewAppointment.jsx'));
const Services = lazy(() => import('./pages/admin/Services.jsx'));
const Doctors = lazy(() => import('./pages/admin/Doctors.jsx'));
const DoctorDetail = lazy(() => import('./pages/admin/DoctorDetail.jsx'));
const Patients = lazy(() => import('./pages/admin/Patients.jsx'));
const PatientDetail = lazy(() => import('./pages/admin/PatientDetail.jsx'));
const Payments = lazy(() => import('./pages/admin/Payments.jsx'));
const Reports = lazy(() => import('./pages/admin/Reports.jsx'));
const Settings = lazy(() => import('./pages/admin/Settings.jsx'));

const DoctorDashboard = lazy(() => import('./pages/doctor/Dashboard.jsx'));
const DoctorAppointments = lazy(() => import('./pages/doctor/Appointments.jsx'));
const DoctorAvailability = lazy(() => import('./pages/doctor/Availability.jsx'));

const MyAppointments = lazy(() => import('./pages/patient/MyAppointments.jsx'));
const MyAppointment = lazy(() => import('./pages/patient/AppointmentPage.jsx'));

const CalendarPage = lazy(() => import('./pages/shared/CalendarPage.jsx'));
const Notifications = lazy(() => import('./pages/shared/Notifications.jsx'));
const Account = lazy(() => import('./pages/shared/Account.jsx'));
const NotFound = lazy(() => import('./pages/shared/NotFound.jsx'));

/**
 * Route guard. Signed-out visitors go to the sign-in page (and come back
 * afterwards); signed-in users with the wrong role go to their own home.
 * The API enforces the same rules – this only keeps the UI tidy.
 */
function RequireAuth({ roles }) {
  const { user, initialising } = useAuth();
  const location = useLocation();
  if (initialising) return <PageLoader label="Checking your session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}

/** Sign-in / sign-up pages are pointless for someone already signed in. */
function GuestOnly() {
  const { user, initialising } = useAuth();
  const location = useLocation();
  if (initialising) return <PageLoader label="Checking your session…" />;
  if (user) return <Navigate to={location.state?.from || homePathFor(user.role)} replace />;
  return <Outlet />;
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/book" element={<Book />} />
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
          </Route>
          <Route path="/reset-password" element={<ResetPassword />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<DashboardLayout />}>
            <Route path="/account" element={<Account />} />

            <Route element={<RequireAuth roles={['ADMIN']} />}>
              <Route path="/admin" element={<AdminDashboard />} />
              <Route path="/admin/appointments" element={<AdminAppointments />} />
              <Route path="/admin/appointments/new" element={<AdminNewAppointment />} />
              <Route path="/admin/calendar" element={<CalendarPage />} />
              <Route path="/admin/services" element={<Services />} />
              <Route path="/admin/doctors" element={<Doctors />} />
              <Route path="/admin/doctors/:id" element={<DoctorDetail />} />
              <Route path="/admin/patients" element={<Patients />} />
              <Route path="/admin/patients/:id" element={<PatientDetail />} />
              <Route path="/admin/payments" element={<Payments />} />
              <Route path="/admin/reports" element={<Reports />} />
              <Route path="/admin/notifications" element={<Notifications />} />
              <Route path="/admin/settings" element={<Settings />} />
            </Route>

            <Route element={<RequireAuth roles={['EMPLOYEE']} />}>
              <Route path="/doctor" element={<DoctorDashboard />} />
              <Route path="/doctor/appointments" element={<DoctorAppointments />} />
              <Route path="/doctor/calendar" element={<CalendarPage />} />
              <Route path="/doctor/availability" element={<DoctorAvailability />} />
              <Route path="/doctor/patients" element={<Patients />} />
              <Route path="/doctor/patients/:id" element={<PatientDetail />} />
              <Route path="/doctor/notifications" element={<Notifications />} />
            </Route>

            <Route element={<RequireAuth roles={['CUSTOMER']} />}>
              <Route path="/my/appointments" element={<MyAppointments />} />
              <Route path="/my/appointments/:id" element={<MyAppointment />} />
              <Route path="/my/notifications" element={<Notifications />} />
            </Route>
          </Route>
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
