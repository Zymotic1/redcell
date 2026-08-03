export type AuthorizationState = 'authorized' | 'awaiting' | 'expired' | 'revoked' | 'draft';

interface Spec {
  tone: 'success' | 'warning' | 'danger' | 'muted';
  label: string;
}

const SPEC: Record<AuthorizationState, Spec> = {
  authorized: { tone: 'success', label: 'Authorized' },
  awaiting: { tone: 'warning', label: 'Awaiting authorization' },
  expired: { tone: 'danger', label: 'Authorization expired' },
  revoked: { tone: 'danger', label: 'Authorization revoked' },
  draft: { tone: 'muted', label: 'Not authorized' },
};

/**
 * The trust signal in the engagement context bar. Green = authorized to act,
 * amber = awaiting sign-off, red = expired/revoked. This is the most important
 * status in the product: it says whether a Run may legally dispatch.
 */
export function AuthorizationBadge({ state }: { state: AuthorizationState }) {
  const spec = SPEC[state] ?? SPEC.draft;
  return (
    <span
      className={`rc-pill rc-pill--${spec.tone}`}
      role="status"
      aria-label={spec.label}
      data-auth-state={state}
    >
      <span className="rc-dot" aria-hidden="true" />
      {spec.label}
    </span>
  );
}
