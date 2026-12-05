import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Inbox, Loader2, RefreshCw } from 'lucide-react';

/**
 * Data table with loading, empty and error states, sortable headers and
 * pagination. On phones the table scrolls horizontally inside its card.
 *
 *   <DataTable
 *     columns={[{ key: 'name', header: 'Name', sortable: true, render: (row) => …, align: 'right', className: '…' }]}
 *     rows={rows} rowKey="id"
 *     loading={loading} refreshing={refreshing} error={error} onRetry={reload}
 *     sortBy={filters.sortBy} sortOrder={filters.sortOrder} onSort={toggleSort}
 *     meta={meta} onPageChange={(p) => setFilter('page', p)}
 *     onRowClick={(row) => …}
 *     emptyTitle="No services" emptyDescription="…" emptyAction={<Button/>}
 *   />
 */
export function DataTable({
  columns,
  rows,
  rowKey = 'id',
  loading = false,
  refreshing = false,
  error = null,
  onRetry,
  sortBy,
  sortOrder,
  onSort,
  meta,
  onPageChange,
  onRowClick,
  emptyTitle = 'Nothing to show',
  emptyDescription,
  emptyAction,
  emptyIcon: EmptyIcon = Inbox,
  footer,
}) {
  const list = rows ?? [];
  const showSkeleton = loading && list.length === 0;
  const showError = !loading && error && list.length === 0;
  const showEmpty = !loading && !error && list.length === 0;

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="relative overflow-x-auto">
        {refreshing && (
          <div className="absolute right-3 top-2.5 z-10 text-brand-600" role="status" aria-label="Updating">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        )}
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50">
            <tr>
              {columns.map((c) => {
                const active = c.sortable && sortBy === (c.sortKey ?? c.key);
                const Icon = !active ? ArrowUpDown : sortOrder === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500 ${c.align === 'right' ? 'text-right' : 'text-left'} ${c.headerClassName ?? ''}`}
                  >
                    {c.sortable && onSort ? (
                      <button type="button" onClick={() => onSort(c.sortKey ?? c.key)} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800 ${active ? 'text-slate-800' : ''}`}>
                        {c.header}
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 ${refreshing ? 'opacity-60' : ''}`}>
            {showSkeleton &&
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i} aria-hidden="true">
                  {columns.map((c) => (
                    <td key={c.key} className="px-4 py-3.5">
                      <div className="h-4 animate-pulse rounded bg-slate-100" style={{ width: `${50 + ((i * 17 + c.key.length * 11) % 45)}%` }} />
                    </td>
                  ))}
                </tr>
              ))}
            {!showSkeleton &&
              list.map((row) => (
                <tr
                  key={typeof rowKey === 'function' ? rowKey(row) : row[rowKey]}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={onRowClick ? 'cursor-pointer hover:bg-slate-50' : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`px-4 py-3 align-middle text-slate-700 ${c.align === 'right' ? 'text-right tabular-nums' : ''} ${c.className ?? ''}`}>
                      {c.render ? c.render(row) : (row[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {showSkeleton && <span className="sr-only" role="status">Loading…</span>}

      {showError && (
        <div className="flex flex-col items-center px-6 py-12 text-center" role="alert">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-500">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">Could not load this list</h3>
          <p className="mt-1 max-w-sm text-sm text-slate-500">{error}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Try again
            </button>
          )}
        </div>
      )}

      {showEmpty && (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
            <EmptyIcon className="h-6 w-6" aria-hidden="true" />
          </span>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">{emptyTitle}</h3>
          {emptyDescription && <p className="mt-1 max-w-sm text-sm text-slate-500">{emptyDescription}</p>}
          {emptyAction && <div className="mt-4">{emptyAction}</div>}
        </div>
      )}

      {/* a failed refresh keeps the old rows on screen but must still be reported */}
      {!loading && error && list.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-t border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700" role="alert">
          <span>Could not refresh: {error}</span>
          {onRetry && <button type="button" onClick={onRetry} className="font-medium underline">Try again</button>}
        </div>
      )}

      {footer}
      {meta && onPageChange && list.length > 0 && <Pagination meta={meta} onPageChange={onPageChange} />}
    </div>
  );
}

export function Pagination({ meta, onPageChange }) {
  const { page, pageSize, total, totalPages } = meta;
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  const button = 'inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 bg-white';
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3" aria-label="Pagination">
      <p className="text-xs text-slate-500">
        Showing <span className="font-medium text-slate-700">{first}</span>–<span className="font-medium text-slate-700">{last}</span> of{' '}
        <span className="font-medium text-slate-700">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className={button} disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Previous
        </button>
        <span className="text-xs text-slate-500">
          Page {page} of {totalPages}
        </span>
        <button type="button" className={button} disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
          Next <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
