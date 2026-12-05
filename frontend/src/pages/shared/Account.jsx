import { useState } from 'react';
import { KeyRound, Save } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { todayKey } from '../../lib/format.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Avatar, Button, Card, CardHeader, Input, PageHeader, Select, Textarea } from '../../components/ui/index.jsx';

const ROLE = { ADMIN: 'Administrator', EMPLOYEE: 'Doctor', CUSTOMER: 'Patient' };
const opts = (list) => list.map((v) => ({ value: v, label: v }));

function ProfileForm() {
  const { user, setUser, isPatient, isDoctor } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone ?? '',
    dateOfBirth: user.profile?.dateOfBirth ?? '',
    gender: user.profile?.gender ?? '',
    bloodGroup: user.profile?.bloodGroup ?? '',
    address: user.profile?.address ?? '',
    bio: user.profile?.bio ?? '',
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const { data } = await api.put('/auth/profile', {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        ...(isPatient
          ? { dateOfBirth: form.dateOfBirth || null, gender: form.gender || null, bloodGroup: form.bloodGroup || null, address: form.address.trim() || null }
          : {}),
        ...(isDoctor ? { bio: form.bio.trim() || null } : {}),
      });
      setUser(data);
      toast.success('Profile saved.');
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (!Object.keys(fields).length) setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Profile" description="Your name and contact details." />
      <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" required value={form.firstName} onChange={set('firstName')} error={errors.firstName} autoComplete="given-name" />
          <Input label="Last name" required value={form.lastName} onChange={set('lastName')} error={errors.lastName} autoComplete="family-name" />
          <Input label="E-mail" value={user.email} disabled hint="Contact the clinic to change your e-mail address." />
          <Input label="Phone" type="tel" required value={form.phone} onChange={set('phone')} error={errors.phone} autoComplete="tel" />
          {isPatient && (
            <>
              <Input label="Date of birth" type="date" max={todayKey()} value={form.dateOfBirth} onChange={set('dateOfBirth')} error={errors.dateOfBirth} />
              <Select label="Gender" value={form.gender} onChange={set('gender')} placeholder="Prefer not to say" options={opts(['Male', 'Female', 'Other'])} error={errors.gender} />
              <Select label="Blood group" value={form.bloodGroup} onChange={set('bloodGroup')} placeholder="Unknown" options={opts(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'])} error={errors.bloodGroup} />
              <Textarea label="Address" value={form.address} onChange={set('address')} error={errors.address} maxLength={500} wrapperClassName="sm:col-span-2" />
            </>
          )}
          {isDoctor && (
            <Textarea label="About you" hint="Shown to patients when they choose a doctor." value={form.bio} onChange={set('bio')} error={errors.bio} maxLength={2000} rows={4} wrapperClassName="sm:col-span-2" />
          )}
        </div>
        <div className="flex justify-end">
          <Button type="submit" icon={Save} loading={busy}>Save profile</Button>
        </div>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const local = {};
    if (!form.currentPassword) local.currentPassword = 'Enter your current password';
    if (form.newPassword.length < 8 || !/[A-Za-z]/.test(form.newPassword) || !/\d/.test(form.newPassword)) local.newPassword = 'At least 8 characters, with a letter and a number';
    if (form.confirm !== form.newPassword) local.confirm = 'Passwords do not match';
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast.success('Password changed. Other devices have been signed out.');
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(Object.keys(fields).length ? fields : { currentPassword: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Password" description="Changing your password signs you out on all other devices." />
      <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
        <Input label="Current password" type="password" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} error={errors.currentPassword} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="New password" type="password" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} error={errors.newPassword} />
          <Input label="Confirm new password" type="password" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} error={errors.confirm} />
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" icon={KeyRound} loading={busy}>Change password</Button>
        </div>
      </form>
    </Card>
  );
}

export default function Account() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="My account" />
      <div className="space-y-6">
        <Card className="flex items-center gap-4">
          <Avatar name={user.fullName} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-sm text-slate-600">{user.email}</p>
            <p className="text-xs text-slate-500">{ROLE[user.role]}</p>
          </div>
        </Card>
        <ProfileForm />
        <PasswordForm />
      </div>
    </div>
  );
}
