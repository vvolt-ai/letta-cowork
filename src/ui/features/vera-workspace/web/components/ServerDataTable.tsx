import { useEffect, useRef, useState, type ReactNode } from 'react';

export type SortDirection = 'asc' | 'desc';

export interface CollectionQuery {
  page: number;
  pageSize: number;
  search: string;
  sortBy: string;
  sortDirection: SortDirection;
}

export interface CollectionResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface DataTableColumn<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  sortKey?: string;
  className?: string;
}

export const DEFAULT_COLLECTION_QUERY: CollectionQuery = {
  page: 1,
  pageSize: 25,
  search: '',
  sortBy: '',
  sortDirection: 'asc',
};

export function collectionQueryString(query: CollectionQuery, additional: Record<string, string | undefined> = {}) {
  const parameters = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.search.trim()) parameters.set('search', query.search.trim());
  if (query.sortBy) {
    parameters.set('sortBy', query.sortBy);
    parameters.set('sortDirection', query.sortDirection);
  }
  Object.entries(additional).forEach(([key, value]) => {
    if (value !== undefined && value !== '') parameters.set(key, value);
  });
  return parameters.toString();
}

export function prefixedCollectionQueriesString(queries: Record<string, CollectionQuery>) {
  const parameters = new URLSearchParams();
  Object.entries(queries).forEach(([prefix, query]) => {
    const key = (name: string) => `${prefix}${name.slice(0, 1).toUpperCase()}${name.slice(1)}`;
    parameters.set(key('page'), String(query.page));
    parameters.set(key('pageSize'), String(query.pageSize));
    if (query.search.trim()) parameters.set(key('search'), query.search.trim());
    if (query.sortBy) {
      parameters.set(key('sortBy'), query.sortBy);
      parameters.set(key('sortDirection'), query.sortDirection);
    }
  });
  return parameters.toString();
}

export function isCollectionResponse<T>(value: unknown): value is CollectionResponse<T> {
  return Boolean(value && typeof value === 'object' && Array.isArray((value as CollectionResponse<T>).items) && typeof (value as CollectionResponse<T>).total === 'number');
}

export function ServerDataTable<T>({
  rows,
  columns,
  rowKey,
  query,
  total,
  totalPages,
  loading = false,
  emptyMessage = 'No records found.',
  searchPlaceholder = 'Search records…',
  tableClassName = '',
  getRowClassName,
  additionalRows,
  additionalRowCount = 0,
  onQueryChange,
}: {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T, index: number) => string;
  query: CollectionQuery;
  total: number;
  totalPages: number;
  loading?: boolean;
  emptyMessage?: string;
  searchPlaceholder?: string;
  tableClassName?: string;
  getRowClassName?: (row: T) => string | undefined;
  additionalRows?: ReactNode;
  additionalRowCount?: number;
  onQueryChange: (query: CollectionQuery) => void;
}) {
  const [searchInput, setSearchInput] = useState(query.search);
  const onQueryChangeRef = useRef(onQueryChange);

  useEffect(() => { onQueryChangeRef.current = onQueryChange; }, [onQueryChange]);
  useEffect(() => setSearchInput(query.search), [query.search]);
  useEffect(() => {
    const lastAvailablePage = Math.max(totalPages, 1);
    if (query.page > lastAvailablePage) onQueryChangeRef.current({ ...query, page: lastAvailablePage });
  }, [query, totalPages]);
  useEffect(() => {
    if (searchInput === query.search) return;
    const timeout = window.setTimeout(() => onQueryChangeRef.current({ ...query, search: searchInput, page: 1 }), 300);
    return () => window.clearTimeout(timeout);
  }, [query, searchInput]);

  const firstRecord = total ? (query.page - 1) * query.pageSize + 1 : 0;
  const lastRecord = Math.min(query.page * query.pageSize, total);

  function toggleSort(sortBy: string) {
    onQueryChange({
      ...query,
      page: 1,
      sortBy,
      sortDirection: query.sortBy === sortBy && query.sortDirection === 'asc' ? 'desc' : 'asc',
    });
  }

  return (
    <div className="serverDataTable" aria-busy={loading}>
      <div className="collectionToolbar">
        <label className="collectionSearch">
          <span className="srOnly">Search</span>
          <input
            type="search"
            value={searchInput}
            placeholder={searchPlaceholder}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </label>
        <span className="collectionCount">{loading ? 'Loading…' : `${(total + additionalRowCount).toLocaleString()} record${total + additionalRowCount === 1 ? '' : 's'}`}</span>
      </div>

      <div className="collectionTableScroller" role="region" aria-label="Schedule table" tabIndex={0}>
        <table className={tableClassName}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} className={column.className} aria-sort={column.sortKey && query.sortBy === column.sortKey ? (query.sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {column.sortKey ? (
                    <button className="collectionSortButton" type="button" onClick={() => toggleSort(column.sortKey!)}>
                      <span>{column.header}</span>
                      <span className="collectionSortIndicator" aria-hidden="true">{query.sortBy === column.sortKey ? (query.sortDirection === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  ) : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowKey(row, rowIndex)} className={getRowClassName?.(row)}>
                {columns.map((column) => <td key={column.key} className={column.className}>{column.render(row)}</td>)}
              </tr>
            ))}
            {additionalRows}
            {!rows.length && !additionalRowCount && !loading ? <tr><td colSpan={columns.length}><div className="collectionEmpty"><strong>{query.search.trim() ? 'No matching records' : 'Nothing here yet'}</strong><p>{emptyMessage}</p>{query.search.trim() ? <button className="secondaryButton" type="button" onClick={() => { setSearchInput(''); onQueryChange({ ...query, page: 1, search: '' }); }}>Clear search</button> : null}</div></td></tr> : null}
            {!rows.length && !additionalRowCount && loading ? <tr><td colSpan={columns.length}><div className="collectionEmpty">Loading records…</div></td></tr> : null}
          </tbody>
        </table>
      </div>

      <div className="collectionPagination">
        <span>{firstRecord.toLocaleString()}–{lastRecord.toLocaleString()} of {total.toLocaleString()}</span>
        <label>
          <span>Rows</span>
          <select value={query.pageSize} onChange={(event) => onQueryChange({ ...query, page: 1, pageSize: Number(event.target.value) })}>
            {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <div className="collectionPageButtons">
          <button className="secondaryButton" type="button" disabled={loading || query.page <= 1} onClick={() => onQueryChange({ ...query, page: query.page - 1 })}>Previous</button>
          <span>Page {Math.min(query.page, Math.max(totalPages, 1))} of {Math.max(totalPages, 1)}</span>
          <button className="secondaryButton" type="button" disabled={loading || query.page >= totalPages} onClick={() => onQueryChange({ ...query, page: query.page + 1 })}>Next</button>
        </div>
      </div>
    </div>
  );
}
