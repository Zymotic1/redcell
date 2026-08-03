/**
 * Authorization validity — the second half of the trust core. An engagement may
 * only dispatch a Run under a valid, signed Authorization (approver + evidence +
 * signature, within its validity window). Enforced in the API (DB trigger +
 * dispatch check), never only in the UI.
 */
export type AuthorizationStatus = 'draft' | 'awaiting' | 'authorized' | 'expired' | 'revoked';

export interface AuthorizationRecord {
  status: AuthorizationStatus;
  approver_name?: string | null;
  approver_email?: string | null;
  evidence_url?: string | null;
  signature?: string | null;
  valid_from?: string | Date | null;
  valid_to?: string | Date | null;
}

export interface AuthorizationCheck {
  valid: boolean;
  reason: string;
}

function toDate(v: string | Date | null | undefined): Date | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Is this authorization valid to dispatch at `now`?
 * Requires: status 'authorized' + a signature + an approver + now within
 * [valid_from, valid_to] (either bound may be open).
 */
export function checkAuthorization(
  auth: AuthorizationRecord | null | undefined,
  now: Date = new Date(),
): AuthorizationCheck {
  if (!auth) return { valid: false, reason: 'no-authorization' };
  if (auth.status === 'revoked') return { valid: false, reason: 'revoked' };
  if (auth.status === 'expired') return { valid: false, reason: 'expired' };
  if (auth.status !== 'authorized') return { valid: false, reason: `status-${auth.status}` };

  if (!auth.signature || auth.signature.trim() === '') {
    return { valid: false, reason: 'unsigned' };
  }
  if (!auth.approver_name || auth.approver_name.trim() === '') {
    return { valid: false, reason: 'no-approver' };
  }

  const from = toDate(auth.valid_from);
  const to = toDate(auth.valid_to);
  if (from && now < from) return { valid: false, reason: 'not-yet-valid' };
  if (to && now > to) return { valid: false, reason: 'expired' };

  return { valid: true, reason: 'valid' };
}
