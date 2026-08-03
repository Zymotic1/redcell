import type { ReactNode } from 'react';

/** Dashboard metric tile. Value uses tabular numerals for aligned metrics. */
export function StatTile({
  label,
  value,
  sub,
  icon,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="rc-stat">
      <div className="rc-stat__lab">
        {icon}
        {label}
      </div>
      <div className="rc-stat__val">{value}</div>
      {sub != null && <div className="rc-stat__sub">{sub}</div>}
    </div>
  );
}

export function KpiRow({ cols = 4, children }: { cols?: number; children: ReactNode }) {
  return (
    <div className="rc-kpirow" style={{ ['--rc-kpi-cols' as string]: String(cols) }}>
      {children}
    </div>
  );
}
