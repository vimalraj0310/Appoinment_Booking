import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, Plus, Power, Settings2, Stethoscope } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { useAction, useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  ActiveBadge,
  Alert,
  Avatar,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  IconButton,
  ImageUpload,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  Select,
  Textarea,
} from '../../components/ui/index.jsx';

const emptyDoctor = { firstName: '', lastName: '', email: '', phone: '', title: '', qualification: '', bio: '', avatarId: null, avatarUrl: null, serviceIds: [], password: '' };

/** Add / edit dialog. Exported so the doctor detail page can reuse it. */
export function DoctorModal({ doctor, services, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyDoctor);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const open = doctor !== null;
  const editing = Boolean(doctor?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setForm(
      editing
        ? {
            firstName: doctor.firstName,
            lastName: doctor.lastName,
            email: doctor.email,
            phone: doctor.phone ?? '',
            title: doctor.title ?? '',
            qualification: doctor.qualification ?? '',
            bio: doctor.bio ?? '',
            avatarId: doctor.avatarId,
            avatarUrl: doctor.avatarUrl,
            serviceIds: doctor.services.map((s) => s.id),
            password: '',
          }
        : emptyDoctor,
    );
  }, [open, editing, doctor]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleService = (id, checked) =>
    setForm((f) => ({ ...f, serviceIds: checked ? [...f.serviceIds, id] : f.serviceIds.filter((x) => x !== id) }));

  const submit = (e) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    const { avatarUrl, ...body } = form;
    body.avatarId = body.avatarId || null;
    run(async () => {
      try {
        if (editing) await api.put(`/employees/${doctor.id}`, body);
        else await api.post('/employees', { ...body, isActive: true });
        toast.success(editing ? 'Doctor updated.' : 'Doctor added. A default weekly schedule was created — review it under Schedule.');
        onSaved();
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
      title={editing ? 'Edit doctor' : 'Add doctor'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="doctor-form" loading={busy}>{editing ? 'Save changes' : 'Add doctor'}</Button>
        </>
      }
    >
      <form id="doctor-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError && <Alert>{formError}</Alert>}
        <ImageUpload label="Photo" shape="round" value={form.avatarId} url={form.avatarUrl} onChange={(id, url) => setForm((f) => ({ ...f, avatarId: id, avatarUrl: url }))} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="First name" required value={form.firstName} onChange={set('firstName')} error={errors.firstName} maxLength={60} />
          <Input label="Last name" required value={form.lastName} onChange={set('lastName')} error={errors.lastName} maxLength={60} />
          <Input label="E-mail" required type="email" value={form.email} onChange={set('email')} error={errors.email} hint="Used to sign in." autoComplete="off" />
          <Input label="Phone" required type="tel" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="+91 98765 43210" />
          <Input label="Title" value={form.title} onChange={set('title')} error={errors.title} placeholder="Consultant Cardiologist" maxLength={120} />
          <Input label="Qualification" value={form.qualification} onChange={set('qualification')} error={errors.qualification} placeholder="MBBS, MD" maxLength={200} />
        </div>
        <Textarea label="About" value={form.bio} onChange={set('bio')} error={errors.bio} maxLength={2000} hint="Shown to patients on the booking page." />
        <Input
          label={editing ? 'New password' : 'Password'}
          required={!editing}
          type="password"
          value={form.password}
          onChange={set('password')}
          error={errors.password}
          autoComplete="new-password"
          hint={editing ? 'Leave empty to keep the current password. Setting one signs the doctor out everywhere.' : 'At least 8 characters with a letter and a number.'}
        />
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Services this doctor offers</p>
          {services.length === 0 ? (
            <p className="text-sm text-slate-500">No services yet. You can assign services later.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {services.map((s) => (
                <Checkbox
                  key={s.id}
                  label={s.name}
                  description={[s.category?.name, s.isActive ? null : 'Inactive'].filter(Boolean).join(' · ') || undefined}
                  checked={form.serviceIds.includes(s.id)}
                  onChange={(checked) => toggleService(s.id, checked)}
                />
              ))}
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Activate / deactivate confirmation, shared with the detail page. */
export function DoctorStatusDialog({ doctor, onClose, onChanged }) {
  const toast = useToast();
  const confirm = async () => {
    try {
      const { data } = await api.patch(`/employees/${doctor.id}/status`, { isActive: !doctor.isActive });
      if (doctor.isActive) {
        toast.success(`${doctor.name} was deactivated.`);
        if (data.upcomingAppointments > 0) {
          toast.info(`${doctor.name} still has ${data.upcomingAppointments} upcoming appointment(s). They were not cancelled — reschedule or cancel them.`);
        }
      } else {
        toast.success(`${doctor.name} was activated.`);
      }
      onChanged();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };
  const deactivating = doctor?.isActive;
  return (
    <ConfirmDialog
      open={Boolean(doctor)}
      onClose={onClose}
      onConfirm={confirm}
      tone={deactivating ? 'danger' : 'primary'}
      title={deactivating ? 'Deactivate doctor' : 'Activate doctor'}
      confirmLabel={deactivating ? 'Deactivate' : 'Activate'}
      message={
        deactivating ? (
          <>
            <strong>{doctor?.name}</strong> will no longer be able to sign in and will not be offered to patients. Existing appointments are kept.
          </>
        ) : (
          <>
            <strong>{doctor?.name}</strong> will be able to sign in and can be booked again.
          </>
        )
      }
    />
  );
}

export default function Doctors() {
  const navigate = useNavigate();
  const { filters, setFilter, toggleSort } = useListParams({ sortBy: 'name', sortOrder: 'asc', isActive: '', serviceId: '' });
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const params = { ...filters, search: debounced };
  const { data, meta, loading, refreshing, error, reload } = useFetch(() => api.get('/employees', params), [JSON.stringify(params)]);
  const services = useFetch(() => api.get('/services', { includeInactive: 'true', pageSize: 100 }), []);

  const [editing, setEditing] = useState(null);
  const [statusFor, setStatusFor] = useState(null);

  useEffect(() => {
    setFilter('page', 1);
  }, [debounced, setFilter]);

  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };

  const columns = [
    {
      key: 'name',
      header: 'Doctor',
      sortable: true,
      render: (d) => (
        <div className="flex items-center gap-3">
          <Avatar name={d.name} src={d.avatarUrl} />
          <div className="min-w-0">
            <p className="font-medium text-slate-900">{d.name}</p>
            <p className="text-xs text-slate-500">{d.title ?? '—'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact',
      render: (d) => (
        <div className="text-xs">
          <p className="text-slate-700">{d.email}</p>
          <p className="text-slate-500">{d.phone ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'services',
      header: 'Services',
      render: (d) =>
        d.services.length ? (
          <span title={d.services.map((s) => s.name).join(', ')}>
            {d.services.slice(0, 2).map((s) => s.name).join(', ')}
            {d.services.length > 2 && ` +${d.services.length - 2}`}
          </span>
        ) : (
          <span className="text-amber-700">None assigned</span>
        ),
    },
    { key: 'isActive', header: 'Status', render: (d) => <ActiveBadge active={d.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (d) => (
        <div className="flex justify-end gap-1">
          <IconButton icon={Settings2} label={`Manage ${d.name}`} onClick={stop(() => navigate(`/admin/doctors/${d.id}`))} />
          <IconButton icon={Pencil} label={`Edit ${d.name}`} onClick={stop(() => setEditing(d))} />
          <IconButton icon={Power} label={d.isActive ? `Deactivate ${d.name}` : `Activate ${d.name}`} onClick={stop(() => setStatusFor(d))} />
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Doctors"
        description="Manage doctors, the services they offer and their working schedule."
        actions={<Button icon={Plus} onClick={() => setEditing({})}>Add doctor</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name, title or e-mail…" className="w-full sm:w-72" />
        <Select
          aria-label="Service"
          wrapperClassName="w-full sm:w-56"
          value={filters.serviceId}
          onChange={(e) => setFilter('serviceId', e.target.value)}
          placeholder="All services"
          options={(services.data ?? []).map((s) => ({ value: s.id, label: s.name }))}
        />
        <Select
          aria-label="Status"
          wrapperClassName="w-full sm:w-40"
          value={filters.isActive}
          onChange={(e) => setFilter('isActive', e.target.value)}
          placeholder="Any status"
          options={[
            { value: 'true', label: 'Active' },
            { value: 'false', label: 'Inactive' },
          ]}
        />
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
        onRowClick={(d) => navigate(`/admin/doctors/${d.id}`)}
        emptyIcon={Stethoscope}
        emptyTitle="No doctors found"
        emptyDescription="Add a doctor to start taking appointments."
        emptyAction={<Button size="sm" icon={Plus} onClick={() => setEditing({})}>Add doctor</Button>}
      />

      <DoctorModal doctor={editing} services={services.data ?? []} onClose={() => setEditing(null)} onSaved={reload} />
      <DoctorStatusDialog doctor={statusFor} onClose={() => setStatusFor(null)} onChanged={reload} />
    </>
  );
}
