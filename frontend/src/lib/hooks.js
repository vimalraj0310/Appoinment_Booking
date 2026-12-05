import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './api.js';

/**
 * Loads data with loading / error state and a `reload` function.
 *
 *   const { data, meta, loading, error, reload } = useFetch(() => api.get('/services', params), [params]);
 *
 * `fn` must return the API envelope ({ data, meta }). Responses that arrive
 * after a newer request has started are ignored. While reloading, the
 * previous data stays visible (`loading` is true only for the first load;
 * `refreshing` is true for later ones).
 */
export function useFetch(fn, deps = [], { enabled = true } = {}) {
  const [state, setState] = useState({ data: null, meta: null, loading: enabled, refreshing: false, error: null });
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const load = useCallback(async () => {
    const id = (seq.current += 1);
    setState((s) => ({ ...s, loading: s.data === null, refreshing: s.data !== null, error: null }));
    try {
      const res = await fnRef.current();
      if (id !== seq.current) return;
      setState({ data: res?.data ?? null, meta: res?.meta ?? null, loading: false, refreshing: false, error: null });
    } catch (e) {
      if (id !== seq.current) return;
      setState((s) => ({ ...s, loading: false, refreshing: false, error: errorMessage(e) }));
    }
  }, []);

  useEffect(() => {
    if (enabled) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, load, ...deps]);

  return { ...state, reload: load };
}

/** Returns `value` after it has stopped changing for `delay` ms. */
export function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

/**
 * State for a filterable, paginated list. Changing any filter jumps back to
 * page 1. `params` is ready to be passed to api.get().
 */
export function useListParams(initial = {}) {
  const [filters, setFilters] = useState({ page: 1, pageSize: 10, ...initial });
  const setFilter = useCallback((key, value) => setFilters((f) => ({ ...f, [key]: value, page: key === 'page' ? value : 1 })), []);
  const setMany = useCallback((patch) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 })), []);
  const toggleSort = useCallback(
    (sortBy) =>
      setFilters((f) => ({ ...f, sortBy, sortOrder: f.sortBy === sortBy && f.sortOrder === 'asc' ? 'desc' : 'asc', page: 1 })),
    [],
  );
  return { filters, setFilter, setMany, toggleSort, setFilters };
}

/** Runs an async action with a `busy` flag; errors are re-thrown. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  }, []);
  return [busy, run];
}
