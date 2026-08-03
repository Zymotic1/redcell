import type { CSSProperties } from 'react';

export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';

const LABEL: Record<SeverityLevel, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
};

/** The one severity language, used everywhere (chips, finding rows, roll-ups). */
export function SeverityChip({ level }: { level: SeverityLevel }) {
  return (
    <span className={`rc-sev rc-sev--${level}`} data-severity={level}>
      {LABEL[level]}
    </span>
  );
}

const SEV_VAR: Record<SeverityLevel, string> = {
  critical: 'var(--sev-critical)',
  high: 'var(--sev-high)',
  medium: 'var(--sev-medium)',
  low: 'var(--sev-low)',
  info: 'var(--sev-info)',
};

/** Roll-up mini-bars: one segment per severity present, tinted by level. */
export function SeverityBar({ counts }: { counts: Partial<Record<SeverityLevel, number>> }) {
  const order: SeverityLevel[] = ['critical', 'high', 'medium', 'low', 'info'];
  return (
    <span className="rc-sevbar" role="img" aria-label="severity breakdown">
      {order
        .filter((l) => (counts[l] ?? 0) > 0)
        .map((l) => (
          <span
            key={l}
            title={`${LABEL[l]}: ${counts[l]}`}
            style={{ background: SEV_VAR[l] } as CSSProperties}
          />
        ))}
    </span>
  );
}
