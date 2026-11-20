import { useCallback, useEffect, useState } from 'react';

/**
 * Small table helper: debounced filters, explicit pagination, reload support.
 * The loader must be stable (defined at module scope or memoised).
 */
export function usePagedList(loader, { rowsKey, limit = 15, initialFilters = {} } = {}) {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(initialFilters);
  const [debouncedFilters, setDebouncedFilters] = useState(initialFilters);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFilters(filters), 280);
    return () => window.clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    setPage(1);
  }, [debouncedFilters]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { page, limit };
      Object.entries(debouncedFilters).forEach(([key, value]) => {
        if (value !== '' && value !== null && value !== undefined) params[key] = value;
      });
      const data = await loader(params);
      setRows(data[rowsKey] || []);
      setPagination(data.pagination || null);
    } catch (err) {
      setError(err?.response?.data?.error?.message || err.message || 'Unable to load records.');
      setRows([]);
      setPagination(null);
    } finally {
      setLoading(false);
    }
  }, [loader, rowsKey, page, limit, debouncedFilters]);

  useEffect(() => { load(); }, [load]);

  return {
    rows,
    pagination,
    page,
    setPage,
    filters,
    setFilters,
    loading,
    error,
    reload: load,
    updateFilter: (key, value) => setFilters((current) => ({ ...current, [key]: value })),
  };
}
