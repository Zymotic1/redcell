import type { ReactNode } from 'react';

export interface Column<T> {
  /** Stable key; also used as the React key for the cell. */
  key: string;
  header: ReactNode;
  /** Cell renderer. Defaults to `String((row as any)[key])`. */
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right';
  /** Optional fixed/max width (any CSS length). */
  width?: string;
  /** Render as monospace tabular cell (for IDs, dates, numbers). */
  mono?: boolean;
}

/**
 * Firm-grade data table (prototype `.tbl`): mono uppercase headers, soft row borders,
 * optional clickable rows. Horizontally scrolls inside its own container so wide tables
 * never break the page. Generic over the row type.
 */
export function DataTable<T>({
  columns,
  rows,
  getKey,
  onRowClick,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  getKey: (row: T, index: number) => string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
}) {
  if (rows.length === 0 && empty != null) return <>{empty}</>;
  return (
    <div className="rc-table-wrap">
      <table className="rc-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} style={{ textAlign: c.align ?? 'left', width: c.width }}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr
              key={getKey(row, i)}
              className={onRowClick ? 'rc-table__row--clickable' : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={c.mono ? 'rc-mono' : undefined}
                  style={{ textAlign: c.align ?? 'left' }}
                >
                  {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
