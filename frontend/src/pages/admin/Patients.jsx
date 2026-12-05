import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Power, UserPlus, Users } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { fmtDate, todayKey } from '../../lib/format.js';
import { useAction, useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import {
  ActiveBadge,
  Alert,
  Avatar,
  Button,
  ConfirmDialog,
  DataTable,
  IconButton,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Textarea,
} from '../../components/ui/index.jsx';

const GENDERS = ['Male', 'Female', 'Other'].map((v) => ({ value: v, label: v }));
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((v) => ({ value: v, label: v }));
const emptyPatient = { firstName: '', lastName: '', email: '', phone: '', dateOfBirth: '', gender: '', bloodGroup: '', address: '', notes: '', password: '' };

/** Admin dialog to register or edit a patient. Reused by the patient detail page. */
export function PatientModal({ patient, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyPatient);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const open = patient !== null;
  const editing = Boolean(patient?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setForm(
      editing
        ? {
            firstName: patient.firstName,
            lastName: patient.lastName,
            email: patient.email,
            phone: patient.phone ?? '',
            dateOfBirth: patient.dateOfBirth ?? '',
            gender: patient.gender ?? '',
            bloodGroup: patient.bloodGroup ?? '',
            address: patient.address ?? '',
            notes: patient.notes ?? '',
          }
        : emptyPatient,
    );
  }, [open, editing, patient]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    const { password, ...rest } = form;
    const body = { ...rest, ...(editing ? {} : { password: password || null }), dateOfBirth: form.dateOfBirth || null, gender: form.gender || null, bloodGroup: form.bloodGroup || null };
    run(async () => {
      try {
        const { data } = editing ? await api.put(`/customers/${patient.id}`, body) : await api.post('/customers', body);
        toast.success(editing ? 'Patient updated.' : password ? 'Patient registered. Give them the temporary password so they can sign in.' : 'Patient registered without a password. They can only sign in after using "Forgot password", which needs e-mail delivery to be configured.');
        onSaved(data);
        onClose();
      } catch (err) {
        const fe = fieldErrors(err);
        setErrors(fe);
        if (!Object.keys(fe).length) setFormError(errorMessage(err));
      }
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      size="lg"
      title={editing ? 'Edit patient' : 'Add patient'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="patient-form" loading={busy}>{editing ? 'Save changes' : 'Add patient'}</Button>
        </>
      }
    >
      <form id="patient-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError && <Alert>{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" required value={form.firstName} onChange={set('firstName')} error={errors.firstName} maxLength={60} />
          <Input label="Last name" required value={form.lastName} onChange={set('lastName')} error={errors.lastName} maxLength={60} />
          <Input label="E-mail" required type="email" value={form.email} onChange={set('email')} error={errors.email} autoComplete="off" />
          <Input label="Phone" required type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="+91 98765 43210" />
          <Input label="Date of birth" type="date" max={todayKey()} value={form.dateOfBirth} onChange={set('dateOfBirth')} error={errors.dateOfBirth} />
          <div className="grid grid-cols-2 gap-4">
            <Select label="Gender" value={form.gender} onChange={set('gender')} error={errors.gender} placeholder="—" options={GENDERS} />
            <Select label="Blood group" value={form.bloodGroup} onChange={set('bloodGroup')} error={errors.bloodGroup} placeholder="—" options={BLOOD_GROUPS} />
          </div>
        </div>
        {!editing && (
          <Input label="Temporary password" type="text" value={form.password ?? ''} onChange={set('password')} error={errors.password} autoComplete="off" hint="Optional. Lets the patient sign in to manage bookings online. At least 8 characters with a letter and a number; ask them to change it under My account." />
        )}
        <Textarea label="Address" rows={2} value={form.address} onChange={set('address')} error={errors.address} maxLength={500} />
        <Textarea label="Staff notes" value={form.notes} onChange={set('notes')} error={errors.notes} maxLength={2000} hint="Visible to administrators only — never shown to the patient." />
      </form>
    </Modal>
  );
}

/** Activate / deactivate a patient account (admin). */
export function PatientStatusDialog({ patient, onClose, onChanged }) {
  const toast = useToast();
  const deactivating = patient?.isActive;
  const confirm = async () => {
    try {
      await api.patch(`/customers/${patient.id}/status`, { isActive: !patient.isActive });
      toast.success(patient.isActive ? `${patient.name}'s account was deactivated.` : `${patient.name}'s account was activated.`);
      onChanged();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };
  return (
    <ConfirmDialog
      open={Boolean(patient)}
      onClose={onClose}
      onConfirm={confirm}
      tone={deactivating ? 'danger' : 'primary'}
      title={deactivating ? 'Deactivate account' : 'Activate account'}
      confirmLabel={deactivating ? 'Deactivate' : 'Activate'}
      message={
        deactivating ? (
          <>
            <strong>{patient?.name}</strong> will be signed out and will not be able to sign in or book appointments. Existing appointments are kept.
          </>
        ) : (
          <>
            <strong>{patient?.name}</strong> will be able to sign in and book appointments again.
          </>
        )
      }
    />
  );
}

/** Patient list for administrators (all patients) and doctors (their own patients). */
export default function Patients() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const base = isAdmin ? '/admin' : '/doctor';
  const { filters, setFilter, toggleSort } = useListParams({ sortBy: 'name', sortOrder: 'asc', isActive: '', hasBookings: '' });
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const params = { ...filters, search: debounced };
  const { data, meta, loading, refreshing, error, reload } = useFetch(() => api.get('/customers', params), [JSON.stringify(params)]);

  const [adding, setAdding] = useState(null);
  const [statusFor, setStatusFor] = useState(null);

  useEffect(() => {
    setFilter('page', 1);
  }, [debounced, setFilter]);

  const columns = [
    {
      key: 'name',
      header: 'Patient',
      sortable: true,
      render: (c) => (
        <div className="flex items-center gap-3">
          <Avatar name={c.name} size="sm" />
          <span className="font-medium text-slate-900">{c.name}</span>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (c) => (
        <div className="text-xs">
          <p className="text-slate-700">{c.email}</p>
          <p className="text-slate-500">{c.phone ?? '—'}</p>
        </div>
      ),
    },
    { key: 'totalBookings', header: isAdmin ? 'Bookings' : 'Bookings with you', align: 'right' },
    { key: 'lastVisitAt', header: 'Last visit', className: 'whitespace-nowrap', render: (c) => (c.lastVisitAt ? fmtDate(c.lastVisitAt) : '—') },
    { key: 'createdAt', header: 'Registered', sortable: true, className: 'whitespace-nowrap', render: (c) => fmtDate(c.createdAt) },
    { key: 'isActive', header: 'Account', render: (c) => <ActiveBadge active={c.isActive} /> },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (c) => (
              <IconButton
                icon={Power}
                label={c.isActive ? `Deactivate ${c.name}` : `Activate ${c.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setStatusFor(c);
                }}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Patients"
        description={isAdmin ? 'Everyone registered with the clinic.' : 'Patients who have, or had, an appointment with you.'}
        actions={isAdmin && <Button icon={UserPlus} onClick={() => setAdding({})}>Add patient</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name, e-mail or phone…" className="w-full sm:w-72" />
        <Select
          aria-label="Account status"
          wrapperClassName="w-full sm:w-44"
          value={filters.isActive}
          onChange={(e) => setFilter('isActive', e.target.value)}
          placeholder="Any account status"
          options={[
            { value: 'true', label: 'Active accounts' },
            { value: 'false', label: 'Inactive accounts' },
          ]}
        />
        {isAdmin && (
          <Select
            aria-label="Bookings"
            wrapperClassName="w-full sm:w-44"
            value={filters.hasBookings}
            onChange={(e) => setFilter('hasBookings', e.target.value)}
            placeholder="With or without bookings"
            options={[
              { value: 'true', label: 'With bookings' },
              { value: 'false', label: 'No bookings yet' },
            ]}
          />
        )}
      </div>

      <DataTable
        columns={columns}
        rows={data}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRetry={reload}
        sortBy={filters.sortBy}
        sortOrder={filters.sortOrder}
        onSort={toggleSort}
        meta={meta}
        onPageChange={(p) => setFilter('page', p)}
        onRowClick={(c) => navigate(`${base}/patients/${c.id}`)}
        emptyIcon={Users}
        emptyTitle="No patients found"
        emptyDescription={isAdmin ? 'Patients appear here when they register or when you add them.' : 'Patients appear here once they book an appointment with you.'}
        emptyAction={isAdmin ? <Button size="sm" icon={Plus} onClick={() => setAdding({})}>Add patient</Button> : undefined}
      />

      {isAdmin && (
        <>
          <PatientModal patient={adding} onClose={() => setAdding(null)} onSaved={(p) => navigate(`${base}/patients/${p.id}`)} />
          <PatientStatusDialog patient={statusFor} onClose={() => setStatusFor(null)} onChanged={reload} />
        </>
      )}
    </>
  );
}
