import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell } from 'lucide-react';
import api from '../../lib/api.js';
import { fmtDateTime, NOTIFICATION_TYPE } from '../../lib/format.js';
import { useFetch } from '../../lib/hooks.js';
import { DeliveryBadge, Spinner } from '../ui/index.jsx';

/** Top-bar bell: unread count and the five latest notifications of the user. */
export default function NotificationBell({ to }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  const { data, meta, loading, error, reload } = useFetch(() => api.get('/notifications', { pageSize: 5 }), []);

  // refresh the badge when the user moves around the app
  useEffect(() => {
    reload();
    setOpen(false);
  }, [location.pathname, reload]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && meta?.unread) {
      try {
        await api.post('/notifications/read-all');
        reload();
      } catch {
        // the badge simply stays until the next successful load
      }
    }
  };

  const unread = meta?.unread ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={toggle} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={open} className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100">
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] animate-pop rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Notifications</div>
          <div className="max-h-80 overflow-y-auto">
            {loading && (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            )}
            {!loading && error && <p className="px-4 py-6 text-center text-sm text-red-600">{error}</p>}
            {!loading && !error && data?.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">You have no notifications yet.</p>}
            {!loading &&
              data?.map((n) => (
                <div key={n.id} className="border-b border-slate-100 px-4 py-3 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">{NOTIFICATION_TYPE[n.type] ?? n.type}</p>
                    <DeliveryBadge status={n.status} />
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.subject}</p>
                  <p className="mt-1 text-xs text-slate-400">{fmtDateTime(n.createdAt)}</p>
                </div>
              ))}
          </div>
          {to && (
            <Link to={to} className="block border-t border-slate-100 px-4 py-2.5 text-center text-sm font-medium text-brand-700 hover:bg-slate-50">
              View all
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
