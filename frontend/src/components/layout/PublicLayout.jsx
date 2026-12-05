import { Link, Outlet } from 'react-router-dom';
import { Mail, MapPin, Phone, Stethoscope } from 'lucide-react';
import { homePathFor, useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { Button } from '../ui/index.jsx';

/** Header + footer for the public pages (home, booking, sign-in). */
export default function PublicLayout() {
  const { user } = useAuth();
  const { settings } = useSettings();
  const name = settings?.businessName ?? 'Clinic';

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            {settings?.logoUrl ? (
              <img src={settings.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
                <Stethoscope className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
            <span className="truncate text-base font-semibold text-slate-900">{name}</span>
          </Link>
          <nav className="flex items-center gap-2" aria-label="Account">
            {user ? (
              <Button to={homePathFor(user.role)} variant="secondary" size="sm" className="sm:h-10 sm:px-4 sm:text-sm">
                {user.role === 'CUSTOMER' ? 'My appointments' : 'Dashboard'}
              </Button>
            ) : (
              <>
                <Button to="/login" variant="ghost" size="sm" className="sm:h-10 sm:px-4 sm:text-sm">Sign in</Button>
                <Button to="/register" variant="secondary" size="sm" className="hidden sm:inline-flex sm:h-10 sm:px-4 sm:text-sm">Create account</Button>
              </>
            )}
            <Button to="/book" size="sm" className="sm:h-10 sm:px-4 sm:text-sm">Book now</Button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="font-medium text-slate-700">{name}</p>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-5">
            {settings?.address && (
              <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />{settings.address}</span>
            )}
            {settings?.phone && (
              <a href={`tel:${settings.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 hover:text-slate-700"><Phone className="h-4 w-4 shrink-0" aria-hidden="true" />{settings.phone}</a>
            )}
            {settings?.email && (
              <a href={`mailto:${settings.email}`} className="inline-flex items-center gap-1.5 hover:text-slate-700"><Mail className="h-4 w-4 shrink-0" aria-hidden="true" />{settings.email}</a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
