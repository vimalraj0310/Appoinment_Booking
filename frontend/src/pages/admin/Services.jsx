import { useEffect, useState } from 'react';
import { Building2, ClipboardList, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import api, { errorMessage, fieldErrors } from '../../lib/api.js';
import { fmtDuration, fmtMoney } from '../../lib/format.js';
import { useAction, useDebounced, useFetch, useListParams } from '../../lib/hooks.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  ActiveBadge,
  Alert,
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
  Tabs,
  Textarea,
  Toggle,
} from '../../components/ui/index.jsx';

const ACTIVE_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

/* ------------------------------ service form ------------------------------ */

const emptyService = { name: '', description: '', categoryId: '', durationMinutes: '30', bufferMinutes: '0', price: '', imageId: null, imageUrl: null, isActive: true, employeeIds: [] };

function ServiceModal({ service, categories, doctors, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyService);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const open = service !== null;
  const editing = Boolean(service?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setForm(
      editing
        ? {
            name: service.name,
            description: service.description ?? '',
            categoryId: service.category?.id ?? '',
            durationMinutes: String(service.durationMinutes),
            bufferMinutes: String(service.bufferMinutes),
            price: String(service.price),
            imageId: service.imageId,
            imageUrl: service.imageUrl,
            isActive: service.isActive,
            employeeIds: service.employees.map((e) => e.id),
          }
        : emptyService,
    );
  }, [open, editing, service]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleDoctor = (id, checked) =>
    setForm((f) => ({ ...f, employeeIds: checked ? [...f.employeeIds, id] : f.employeeIds.filter((x) => x !== id) }));

  const submit = (e) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    const body = {
      name: form.name,
      description: form.description,
      categoryId: form.categoryId || null,
      durationMinutes: Number(form.durationMinutes),
      bufferMinutes: Number(form.bufferMinutes || 0),
      price: Number(form.price),
      imageId: form.imageId || null,
      isActive: form.isActive,
      employeeIds: form.employeeIds,
    };
    run(async () => {
      try {
        if (editing) await api.put(`/services/${service.id}`, body);
        else await api.post('/services', body);
        toast.success(editing ? 'Service updated.' : 'Service added.');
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
      title={editing ? 'Edit service' : 'Add service'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="service-form" loading={busy}>{editing ? 'Save changes' : 'Add service'}</Button>
        </>
      }
    >
      <form id="service-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError && <Alert>{formError}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Service name" required value={form.name} onChange={set('name')} error={errors.name} maxLength={120} />
          <Select
            label="Department"
            value={form.categoryId}
            onChange={set('categoryId')}
            error={errors.categoryId}
            placeholder="No department"
            options={categories.map((c) => ({ value: c.id, label: c.isActive ? c.name : `${c.name} (inactive)` }))}
          />
        </div>
        <Textarea label="Description" value={form.description} onChange={set('description')} error={errors.description} maxLength={2000} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Duration (minutes)" required type="number" min="5" max="480" step="5" value={form.durationMinutes} onChange={set('durationMinutes')} error={errors.durationMinutes} />
          <Input label="Buffer after (minutes)" type="number" min="0" max="120" step="5" value={form.bufferMinutes} onChange={set('bufferMinutes')} error={errors.bufferMinutes} hint="Kept free after each appointment." />
          <Input label="Price" required type="number" min="0" step="0.01" value={form.price} onChange={set('price')} error={errors.price} />
        </div>
        <ImageUpload label="Service image" value={form.imageId} url={form.imageUrl} onChange={(id, url) => setForm((f) => ({ ...f, imageId: id, imageUrl: url }))} />
        <Toggle label="Active" description="Inactive services cannot be booked." checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Doctors who offer this service</p>
          {doctors.length === 0 ? (
            <p className="text-sm text-slate-500">No doctors yet. Add doctors first, then assign them here.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {doctors.map((d) => (
                <Checkbox
                  key={d.id}
                  label={d.name}
                  description={[d.title, d.isActive ? null : 'Inactive'].filter(Boolean).join(' · ') || undefined}
                  checked={form.employeeIds.includes(d.id)}
                  onChange={(checked) => toggleDoctor(d.id, checked)}
                />
              ))}
            </div>
          )}
          {errors.employeeIds && <p className="mt-1.5 text-xs text-red-600">{errors.employeeIds}</p>}
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------ services tab ------------------------------ */

function ServicesTab({ categories }) {
  const toast = useToast();
  const { filters, setFilter, toggleSort } = useListParams({ sortBy: 'name', sortOrder: 'asc', categoryId: '', isActive: '' });
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search);
  const params = { ...filters, search: debounced, includeInactive: 'true' };
  const { data, meta, loading, refreshing, error, reload } = useFetch(() => api.get('/services', params), [JSON.stringify(params)]);
  const doctors = useFetch(() => api.get('/employees', { pageSize: 100 }), []);

  const [editing, setEditing] = useState(null); // null = closed, {} = new, service = edit
  const [deleting, setDeleting] = useState(null);

  useEffect(() => {
    setFilter('page', 1);
  }, [debounced, setFilter]);

  const toggleActive = async (s) => {
    try {
      await api.patch(`/services/${s.id}/status`, { isActive: !s.isActive });
      toast.success(s.isActive ? `"${s.name}" deactivated.` : `"${s.name}" activated.`);
      reload();
    } catch (err) {
      toast.error(err);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/services/${deleting.id}`);
      toast.success('Service deleted.');
      reload();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };

  const columns = [
    {
      key: 'name',
      header: 'Service',
      sortable: true,
      render: (s) => (
        <div className="flex items-center gap-3">
          {s.imageUrl ? (
            <img src={s.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="font-medium text-slate-900">{s.name}</p>
            <p className="text-xs text-slate-500">{s.category?.name ?? 'No department'}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'durationMinutes',
      header: 'Duration',
      sortable: true,
      className: 'whitespace-nowrap',
      render: (s) => (
        <>
          {fmtDuration(s.durationMinutes)}
          {s.bufferMinutes > 0 && <span className="text-xs text-slate-500"> + {s.bufferMinutes} min buffer</span>}
        </>
      ),
    },
    { key: 'price', header: 'Price', sortable: true, align: 'right', render: (s) => fmtMoney(s.price) },
    {
      key: 'employees',
      header: 'Doctors',
      render: (s) =>
        s.employees.length ? (
          <span title={s.employees.map((e) => e.name).join(', ')}>{s.employees.length} assigned</span>
        ) : (
          <span className="text-amber-700">None assigned</span>
        ),
    },
    { key: 'isActive', header: 'Status', render: (s) => <ActiveBadge active={s.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (s) => (
        <div className="flex justify-end gap-1">
          <IconButton icon={Pencil} label={`Edit ${s.name}`} onClick={() => setEditing(s)} />
          <IconButton icon={Power} label={s.isActive ? `Deactivate ${s.name}` : `Activate ${s.name}`} onClick={() => toggleActive(s)} />
          <IconButton icon={Trash2} variant="danger" label={`Delete ${s.name}`} onClick={() => setDeleting(s)} />
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchInput value={search} onChange={setSearch} placeholder="Search services…" className="w-full sm:w-64" />
        <Select
          aria-label="Department"
          wrapperClassName="w-full sm:w-52"
          value={filters.categoryId}
          onChange={(e) => setFilter('categoryId', e.target.value)}
          placeholder="All departments"
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
        <Select aria-label="Status" wrapperClassName="w-full sm:w-40" value={filters.isActive} onChange={(e) => setFilter('isActive', e.target.value)} placeholder="Any status" options={ACTIVE_OPTIONS} />
        <Button icon={Plus} onClick={() => setEditing({})} className="w-full sm:ml-auto sm:w-auto">Add service</Button>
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
        emptyIcon={ClipboardList}
        emptyTitle="No services found"
        emptyDescription="Add the consultations and procedures patients can book."
        emptyAction={<Button size="sm" icon={Plus} onClick={() => setEditing({})}>Add service</Button>}
      />

      <ServiceModal service={editing} categories={categories} doctors={doctors.data ?? []} onClose={() => setEditing(null)} onSaved={reload} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Delete service"
        confirmLabel="Delete"
        message={
          <>
            Delete <strong>{deleting?.name}</strong>? Past appointments keep their records. A service with upcoming appointments cannot be deleted — deactivate it instead.
          </>
        }
      />
    </>
  );
}

/* ----------------------------- departments tab ----------------------------- */

function DepartmentModal({ department, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '', isActive: true });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [busy, run] = useAction();
  const open = department !== null;
  const editing = Boolean(department?.id);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setForm(editing ? { name: department.name, description: department.description ?? '', isActive: department.isActive } : { name: '', description: '', isActive: true });
  }, [open, editing, department]);

  const submit = (e) => {
    e.preventDefault();
    setErrors({});
    setFormError(null);
    run(async () => {
      try {
        if (editing) await api.put(`/categories/${department.id}`, form);
        else await api.post('/categories', form);
        toast.success(editing ? 'Department updated.' : 'Department added.');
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
      title={editing ? 'Edit department' : 'Add department'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" form="department-form" loading={busy}>{editing ? 'Save changes' : 'Add department'}</Button>
        </>
      }
    >
      <form id="department-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError && <Alert>{formError}</Alert>}
        <Input label="Department name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} error={errors.name} maxLength={80} />
        <Textarea label="Description" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} error={errors.description} maxLength={500} />
        <Toggle label="Active" description="Services of an inactive department are hidden from patients." checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
      </form>
    </Modal>
  );
}

function DepartmentsTab({ state }) {
  const toast = useToast();
  const { data, loading, refreshing, error, reload } = state;
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const remove = async () => {
    try {
      await api.delete(`/categories/${deleting.id}`);
      toast.success('Department deleted.');
      reload();
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };

  const columns = [
    {
      key: 'name',
      header: 'Department',
      render: (c) => (
        <div>
          <p className="font-medium text-slate-900">{c.name}</p>
          {c.description && <p className="max-w-md truncate text-xs text-slate-500">{c.description}</p>}
        </div>
      ),
    },
    { key: 'serviceCount', header: 'Services', align: 'right' },
    { key: 'isActive', header: 'Status', render: (c) => <ActiveBadge active={c.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (c) => (
        <div className="flex justify-end gap-1">
          <IconButton icon={Pencil} label={`Edit ${c.name}`} onClick={() => setEditing(c)} />
          <IconButton icon={Trash2} variant="danger" label={`Delete ${c.name}`} onClick={() => setDeleting(c)} />
        </div>
      ),
    },
  ];

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button icon={Plus} onClick={() => setEditing({})} className="w-full sm:w-auto">Add department</Button>
      </div>
      <DataTable
        columns={columns}
        rows={data}
        loading={loading}
        refreshing={refreshing}
        error={error}
        onRetry={reload}
        emptyIcon={Building2}
        emptyTitle="No departments yet"
        emptyDescription="Departments group your services, for example Cardiology or Dental Care."
        emptyAction={<Button size="sm" icon={Plus} onClick={() => setEditing({})}>Add department</Button>}
      />
      <DepartmentModal department={editing} onClose={() => setEditing(null)} onSaved={reload} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        title="Delete department"
        confirmLabel="Delete"
        message={
          <>
            Delete <strong>{deleting?.name}</strong>? A department that still has services cannot be deleted.
          </>
        }
      />
    </>
  );
}

/* ----------------------------------- page ----------------------------------- */

export default function Services() {
  const [tab, setTab] = useState('services');
  const categories = useFetch(() => api.get('/categories', { includeInactive: 'true' }), []);

  return (
    <>
      <PageHeader title="Services" description="Consultations and procedures patients can book, grouped by department." />
      <Tabs
        className="mb-5"
        value={tab}
        onChange={(t) => {
          setTab(t);
          categories.reload();
        }}
        tabs={[
          { value: 'services', label: 'Services', icon: ClipboardList },
          { value: 'departments', label: 'Departments', icon: Building2, count: categories.data?.length },
        ]}
      />
      {tab === 'services' ? <ServicesTab categories={categories.data ?? []} /> : <DepartmentsTab state={categories} />}
    </>
  );
}
