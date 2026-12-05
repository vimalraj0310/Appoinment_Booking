// Sign in, create account, forgot password and reset password.
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, LogIn, MailCheck, UserPlus } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { homePathFor, useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Button, Card, Input } from '../../components/ui/index.jsx';

function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 py-10 sm:py-16">
      <Card className="p-6 sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </Card>
      {footer && <p className="mt-5 text-center text-sm text-slate-600">{footer}</p>}
    </div>
  );
}

const linkClass = 'font-medium text-brand-700 hover:underline';

export function Login() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from;
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login(form);
      toast.success(`Welcome back, ${user.firstName}.`);
      // Return to the page that asked for sign-in, if this role may use it.
      const allowed = from && (from === '/book' ? user.role === 'CUSTOMER' : from.startsWith(homePathFor(user.role).split('/').slice(0, 2).join('/')) || from === '/account');
      navigate(allowed ? from : homePathFor(user.role), { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Sign in"
      subtitle={from === '/book' ? 'Sign in to finish booking your appointment.' : 'Welcome back. Enter your details to continue.'}
      footer={<>New here? <Link to="/register" state={location.state} className={linkClass}>Create an account</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Input label="E-mail" type="email" required autoComplete="email" autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <div>
          <Input label="Password" type="password" required autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <div className="mt-1.5 text-right">
            <Link to="/forgot-password" className={`text-sm ${linkClass}`}>Forgot password?</Link>
          </div>
        </div>
        <Button type="submit" className="w-full" icon={LogIn} loading={busy} disabled={!form.email || !form.password}>Sign in</Button>
      </form>
    </AuthShell>
  );
}

const passwordProblem = (password) => {
  if (password.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Za-z]/.test(password)) return 'Password must contain a letter';
  if (!/\d/.test(password)) return 'Password must contain a number';
  return null;
};

export function Register() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from;
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    if (!form.firstName.trim()) local.firstName = 'First name is required';
    if (!form.lastName.trim()) local.lastName = 'Last name is required';
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) local.email = 'Enter a valid e-mail address';
    if (!/^\+?[0-9][0-9\s-]{6,17}$/.test(form.phone.trim())) local.phone = 'Enter a valid phone number';
    const pw = passwordProblem(form.password);
    if (pw) local.password = pw;
    if (form.confirm !== form.password) local.confirm = 'Passwords do not match';
    setErrors(local);
    setError(null);
    if (Object.keys(local).length) return;

    setBusy(true);
    try {
      const { confirm, ...payload } = form;
      const user = await register(payload);
      toast.success(`Welcome, ${user.firstName}. Your account is ready.`);
      navigate(from === '/book' ? '/book' : homePathFor(user.role), { replace: true });
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Book and manage your appointments online."
      footer={<>Already have an account? <Link to="/login" state={location.state} className={linkClass}>Sign in</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" required autoComplete="given-name" value={form.firstName} onChange={set('firstName')} error={errors.firstName} />
          <Input label="Last name" required autoComplete="family-name" value={form.lastName} onChange={set('lastName')} error={errors.lastName} />
        </div>
        <Input label="E-mail" type="email" required autoComplete="email" value={form.email} onChange={set('email')} error={errors.email} />
        <Input label="Phone" type="tel" required autoComplete="tel" placeholder="+91 98765 43210" value={form.phone} onChange={set('phone')} error={errors.phone} />
        <Input label="Password" type="password" required autoComplete="new-password" value={form.password} onChange={set('password')} error={errors.password} hint="At least 8 characters, with a letter and a number." />
        <Input label="Confirm password" type="password" required autoComplete="new-password" value={form.confirm} onChange={set('confirm')} error={errors.confirm} />
        <Button type="submit" className="w-full" icon={UserPlus} loading={busy}>Create account</Button>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setResult((await api.post('/auth/forgot-password', { email })).data);
    } catch (err) {
      setError(fieldErrors(err).email ?? errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    // The server states honestly whether it is able to send e-mail at all.
    return (
      <AuthShell title={result.emailConfigured ? 'Check your inbox' : 'Reset e-mail could not be sent'} footer={<Link to="/login" className={linkClass}>Back to sign in</Link>}>
        <div className="flex gap-3">
          <MailCheck className={`h-6 w-6 shrink-0 ${result.emailConfigured ? 'text-emerald-600' : 'text-amber-600'}`} aria-hidden="true" />
          <p className="text-sm text-slate-700">{result.message}</p>
        </div>
        {result.devResetUrl && (
          <Alert tone="warning" className="mt-5" title="Development mode">
            No e-mail provider is configured, so the link is shown here instead (this never happens in production):
            <a className="mt-1 block break-all font-medium underline" href={result.devResetUrl} data-testid="dev-reset-link">{result.devResetUrl}</a>
          </Alert>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter your e-mail address and we will send you a link to choose a new password." footer={<Link to="/login" className={linkClass}>Back to sign in</Link>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Input label="E-mail" type="email" required autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" className="w-full" icon={KeyRound} loading={busy} disabled={!email}>Send reset link</Button>
      </form>
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    const pw = passwordProblem(form.password);
    if (pw) local.password = pw;
    if (form.confirm !== form.password) local.confirm = 'Passwords do not match';
    setErrors(local);
    setError(null);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api.post('/auth/reset-password', { token, password: form.password });
      setDone(true);
    } catch (err) {
      setError(fieldErrors(err).password ?? errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link is incomplete" footer={<Link to="/forgot-password" className={linkClass}>Request a new link</Link>}>
        <Alert tone="error">This page needs the link from the password-reset e-mail. Please open the link again or request a new one.</Alert>
      </AuthShell>
    );
  }
  if (done) {
    return (
      <AuthShell title="Password changed">
        <div className="flex gap-3">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" aria-hidden="true" />
          <p className="text-sm text-slate-700">Your password has been changed and all other sessions were signed out. You can now sign in with the new password.</p>
        </div>
        <Button to="/login" className="mt-6 w-full" icon={LogIn}>Go to sign in</Button>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" footer={<Link to="/login" className={linkClass}>Back to sign in</Link>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && (
          <Alert tone="error">
            {error} <Link to="/forgot-password" className="font-medium underline">Request a new link</Link>
          </Alert>
        )}
        <Input label="New password" type="password" required autoFocus autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} hint="At least 8 characters, with a letter and a number." />
        <Input label="Confirm new password" type="password" required autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} error={errors.confirm} />
        <Button type="submit" className="w-full" icon={KeyRound} loading={busy}>Change password</Button>
      </form>
    </AuthShell>
  );
}
