// Design-system primitives. Every screen is built from these, so spacing,
// colours and states stay consistent across the app.
import { forwardRef, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ImagePlus, Inbox, Loader2, RefreshCw, Search, Trash2, X } from 'lucide-react';
import api from '../../lib/api.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  APPOINTMENT_STATUS,
  NOTIFICATION_STATUS,
  PAYMENT_STATUS,
  REFUND_STATUS,
  initials,
} from '../../lib/format.js';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export { Modal, ConfirmDialog } from './Modal.jsx';
export { DataTable, Pagination } from './DataTable.jsx';

/* --------------------------------- Spinner --------------------------------- */

export function Spinner({ className = 'h-5 w-5', label = 'Loading' }) {
  return <Loader2 className={cx('animate-spin text-brand-600', className)} role="status" aria-label={label} />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
      <Spinner className="h-7 w-7" />
      {label}
    </div>
  );
}

/* --------------------------------- Button --------------------------------- */

const BUTTON_VARIANTS = {
  primary: 'bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:bg-brand-300',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700 disabled:bg-red-300',
  'danger-outline': 'bg-white text-red-700 ring-1 ring-inset ring-red-300 hover:bg-red-50 disabled:text-red-300',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:text-slate-300',
};
const BUTTON_SIZES = {
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-xs',
  md: 'h-10 gap-2 rounded-lg px-4 text-sm',
  lg: 'h-12 gap-2 rounded-xl px-6 text-base',
};

/**
 * <Button variant="primary|secondary|danger|danger-outline|ghost" size="sm|md|lg"
 *         icon={Icon} loading to="/link">
 */
export const Button = forwardRef(function Button(
  { variant = 'primary', size = 'md', icon: Icon, loading = false, disabled, to, className, children, type = 'button', ...rest },
  ref,
) {
  const classes = cx(
    'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-medium transition-colors',
    BUTTON_VARIANTS[variant],
    BUTTON_SIZES[size],
    className,
  );
  const content = (
    <>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
      {children}
    </>
  );
  if (to) {
    return (
      <Link ref={ref} to={to} className={classes} {...rest}>
        {content}
      </Link>
    );
  }
  return (
    <button ref={ref} type={type} disabled={disabled || loading} className={classes} {...rest}>
      {content}
    </button>
  );
});

export function IconButton({ icon: Icon, label, className, variant = 'ghost', ...rest }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:opacity-40',
        variant === 'danger' ? 'text-slate-500 hover:bg-red-50 hover:text-red-600' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900',
        className,
      )}
      {...rest}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/* ---------------------------------- Forms ---------------------------------- */

const CONTROL =
  'block w-full rounded-lg border bg-white px-3 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500';
const controlState = (error) =>
  error ? 'border-red-400 focus:border-red-500 focus:ring-red-500/30' : 'border-slate-300 focus:border-brand-500 focus:ring-brand-500/30';

/** Label + control + hint / error message. Pass the control as children, or use the wrappers below. */
export function Field({ label, error, hint, required, htmlFor, className, children }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-slate-700">
          {label}
          {required && <span className="ml-0.5 text-red-500" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 text-xs text-red-600" role="alert">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** <Input label error hint required … /> – a labelled text input. */
export const Input = forwardRef(function Input({ label, error, hint, required, className, wrapperClassName, id, ...rest }, ref) {
  const auto = useId();
  const inputId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} required={required} htmlFor={inputId} className={wrapperClassName}>
      <input ref={ref} id={inputId} required={required} aria-invalid={Boolean(error)} className={cx(CONTROL, 'h-10', controlState(error), className)} {...rest} />
    </Field>
  );
});

/** <Select label options={[{ value, label }]} placeholder … /> */
export const Select = forwardRef(function Select(
  { label, error, hint, required, options = [], placeholder, className, wrapperClassName, id, children, ...rest },
  ref,
) {
  const auto = useId();
  const selectId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} required={required} htmlFor={selectId} className={wrapperClassName}>
      <select ref={ref} id={selectId} required={required} aria-invalid={Boolean(error)} className={cx(CONTROL, 'h-10 pr-8', controlState(error), className)} {...rest}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
    </Field>
  );
});

export const Textarea = forwardRef(function Textarea({ label, error, hint, required, className, wrapperClassName, id, rows = 3, ...rest }, ref) {
  const auto = useId();
  const areaId = id ?? auto;
  return (
    <Field label={label} error={error} hint={hint} required={required} htmlFor={areaId} className={wrapperClassName}>
      <textarea ref={ref} id={areaId} rows={rows} required={required} aria-invalid={Boolean(error)} className={cx(CONTROL, 'py-2', controlState(error), className)} {...rest} />
    </Field>
  );
});

export function SearchInput({ value, onChange, placeholder = 'Search…', className, label = 'Search' }) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className={cx(CONTROL, 'h-10 pl-9', controlState(false), '[&::-webkit-search-cancel-button]:hidden')}
      />
      {value && (
        <button type="button" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-600" aria-label="Clear search">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Accessible on/off switch. */
export function Toggle({ checked, onChange, label, description, disabled, 'aria-label': ariaLabel }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      {(label || description) && (
        <div>
          {label && <label htmlFor={id} className="text-sm font-medium text-slate-800">{label}</label>}
          {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
        </div>
      )}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label ? undefined : ariaLabel}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-brand-600' : 'bg-slate-300')}
      >
        <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-0.5')} />
      </button>
    </div>
  );
}

export function Checkbox({ checked, onChange, label, description, disabled }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx('flex items-start gap-3 rounded-lg border p-3 transition-colors', checked ? 'border-brand-300 bg-brand-50/60' : 'border-slate-200 hover:bg-slate-50', disabled && 'opacity-50')}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-brand-600" />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {description && <span className="block truncate text-xs text-slate-500">{description}</span>}
      </span>
    </label>
  );
}

/**
 * Uploads one image (PNG / JPEG / WebP, max 2 MB) and reports its media id.
 *   <ImageUpload value={imageId} url={imageUrl} onChange={(id, url) => …} />
 */
export function ImageUpload({ label = 'Image', value, url, onChange, shape = 'wide' }) {
  const toast = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(url ?? null);
  const current = value ? preview ?? url : null;

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return toast.error('Choose a PNG, JPEG or WebP image.');
    if (file.size > 2 * 1024 * 1024) return toast.error('The image is larger than 2 MB.');
    setBusy(true);
    try {
      const media = await api.upload(file);
      setPreview(media.url);
      onChange(media.id, media.url);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field label={label} hint="PNG, JPEG or WebP, up to 2 MB.">
      <div className="flex items-center gap-4">
        <div className={cx('flex shrink-0 items-center justify-center overflow-hidden border border-slate-200 bg-slate-50', shape === 'round' ? 'h-20 w-20 rounded-full' : 'h-20 w-32 rounded-lg')}>
          {busy ? <Spinner /> : current ? <img src={current} alt="" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-slate-300" aria-hidden="true" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} />
          <Button variant="secondary" size="sm" icon={ImagePlus} onClick={() => input.current?.click()} disabled={busy}>
            {current ? 'Replace' : 'Upload'}
          </Button>
          {current && (
            <Button variant="ghost" size="sm" icon={Trash2} onClick={() => { setPreview(null); onChange(null, null); }} disabled={busy}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </Field>
  );
}

/* ---------------------------------- Layout ---------------------------------- */

export function Card({ className, children, padded = true, ...rest }) {
  return (
    <div className={cx('min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm', padded && 'p-5', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, description, action, className }) {
  return (
    <div className={cx('flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/** Page title row with optional description and action buttons. */
export function PageHeader({ title, description, actions, back }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        {back}
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Dashboard KPI tile. `tone` only tints the icon chip. */
export function StatCard({ label, value, icon: Icon, hint, tone = 'brand', to }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700',
    blue: 'bg-blue-50 text-blue-700',
    green: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    red: 'bg-red-50 text-red-700',
    violet: 'bg-violet-50 text-violet-700',
    slate: 'bg-slate-100 text-slate-600',
  };
  const body = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-500">{label}</p>
        <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{value}</p>
        {hint && <p className="mt-1 truncate text-xs text-slate-500">{hint}</p>}
      </div>
      {Icon && (
        <span className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', tones[tone])}>
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      )}
    </div>
  );
  const classes = 'block rounded-xl border border-slate-200 bg-white p-5 shadow-sm';
  return to ? <Link to={to} className={cx(classes, 'transition-shadow hover:shadow-md')}>{body}</Link> : <div className={classes}>{body}</div>;
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div className={cx('flex gap-1 overflow-x-auto border-b border-slate-200', className)} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors',
            value === t.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700',
          )}
        >
          {t.icon && <t.icon className="h-4 w-4" aria-hidden="true" />}
          {t.label}
          {t.count !== undefined && <span className="rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------- States ---------------------------------- */

export function EmptyState({ icon: Icon = Inbox, title, description, action, compact }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry, compact }) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')} role="alert">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-slate-900">Could not load this</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRetry} className="mt-4">
          Try again
        </Button>
      )}
    </div>
  );
}

/** Inline banner for form-level errors, warnings and notices. */
export function Alert({ tone = 'error', title, children, className }) {
  const tones = {
    error: 'border-red-200 bg-red-50 text-red-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  };
  return (
    <div className={cx('rounded-lg border px-3.5 py-3 text-sm', tones[tone], className)} role={tone === 'error' ? 'alert' : 'status'}>
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? 'mt-0.5' : ''}>{children}</div>
    </div>
  );
}

/* ---------------------------------- Badges ---------------------------------- */

export function Badge({ className, children, dot }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dot }} aria-hidden="true" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const s = APPOINTMENT_STATUS[status];
  return s ? <Badge className={s.badge} dot={s.color}>{s.label}</Badge> : null;
}

export function PaymentBadge({ status, refundStatus }) {
  if (refundStatus && refundStatus !== 'NONE' && status !== 'REFUNDED') {
    const r = REFUND_STATUS[refundStatus];
    return <Badge className={r.badge}>{r.label}</Badge>;
  }
  const s = PAYMENT_STATUS[status ?? 'NONE'] ?? PAYMENT_STATUS.NONE;
  return <Badge className={s.badge}>{s.label}</Badge>;
}

export function DeliveryBadge({ status }) {
  const s = NOTIFICATION_STATUS[status];
  return s ? <Badge className={s.badge}>{s.label}</Badge> : null;
}

export function ActiveBadge({ active }) {
  return (
    <Badge className={active ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-slate-100 text-slate-600 ring-slate-500/20'}>
      {active ? 'Active' : 'Inactive'}
    </Badge>
  );
}

export function Avatar({ name, src, size = 'md' }) {
  const sizes = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-base', xl: 'h-20 w-20 text-xl' };
  return src ? (
    <img src={src} alt="" className={cx('shrink-0 rounded-full object-cover', sizes[size])} />
  ) : (
    <span className={cx('flex shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800', sizes[size])} aria-hidden="true">
      {initials(name) || '?'}
    </span>
  );
}

/** Label / value pair used in detail views. */
export function Detail({ label, children, className }) {
  return (
    <div className={className}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{children ?? '—'}</dd>
    </div>
  );
}
