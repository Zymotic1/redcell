import type { ReactNode } from 'react';

export type PillTone = 'success' | 'warning' | 'danger' | 'accent' | 'muted';

/** Generic status pill for engagement + run statuses. */
export function StatusPill({
  tone = 'muted',
  children,
  dot = true,
}: {
  tone?: PillTone;
  children: ReactNode;
  dot?: boolean;
}) {
  return (
    <span className={`rc-pill rc-pill--${tone}`}>
      {dot && <span className="rc-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

// Map domain statuses → tone, so callers stay declarative.
export const RUN_STATUS_TONE: Record<string, PillTone> = {
  queued: 'muted',
  running: 'accent',
  awaiting_approval: 'warning',
  paused: 'warning',
  completed: 'success',
  failed: 'danger',
  cancelled: 'muted',
};

export const ENGAGEMENT_STATUS_TONE: Record<string, PillTone> = {
  draft: 'muted',
  scoping: 'muted',
  authorized: 'accent',
  active: 'success',
  paused: 'warning',
  completed: 'success',
  archived: 'muted',
};
