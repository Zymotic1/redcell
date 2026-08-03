import { Link } from '@tanstack/react-router';
import { AuthorizationBadge, type AuthorizationState } from '@redcell/design-system';
import { checkAuthorization, type AuthorizationRecord } from '@redcell/policy';
import type { Authorization } from '../lib/queries.ts';

/** Map a DB authorization row → the trust-badge state (valid window is evaluated live). */
export function deriveAuthState(auth: Authorization | null): AuthorizationState {
  if (!auth) return 'draft';
  if (auth.status === 'revoked') return 'revoked';
  const check = checkAuthorization(auth as AuthorizationRecord);
  if (check.valid) return 'authorized';
  if (check.reason === 'expired' || check.reason === 'not-yet-valid') return 'expired';
  if (auth.status === 'authorized') return 'awaiting';
  return auth.status === 'awaiting' ? 'awaiting' : 'draft';
}

export function EngagementContextBar({
  engagementName,
  auth,
  activeTab,
  engagementId,
}: {
  engagementName: string;
  auth: Authorization | null;
  activeTab:
    | 'overview'
    | 'scope'
    | 'runs'
    | 'sessions'
    | 'findings'
    | 'report'
    | 'team'
    | 'activity'
    | 'settings';
  engagementId: string;
}) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
        margin: '-24px -24px 20px',
        padding: '0 24px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 0 10px' }}>
        <Link to="/engagements" style={{ color: 'var(--muted)', textDecoration: 'none', fontSize: 13 }}>
          Engagements
        </Link>
        <span style={{ color: 'var(--muted)' }}>›</span>
        <b style={{ fontSize: 14 }}>{engagementName}</b>
        <span style={{ flex: 1 }} />
        <AuthorizationBadge state={deriveAuthState(auth)} />
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        <Link
          to="/engagements/$engagementId"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'overview')}
          aria-current={activeTab === 'overview' ? 'page' : undefined}
        >
          Overview
        </Link>
        <Link
          to="/engagements/$engagementId/scope"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'scope')}
          aria-current={activeTab === 'scope' ? 'page' : undefined}
        >
          Scope &amp; Authorization
        </Link>
        <Link
          to="/engagements/$engagementId/runs"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'runs')}
          aria-current={activeTab === 'runs' ? 'page' : undefined}
        >
          Runs
        </Link>
        <Link
          to="/engagements/$engagementId/sessions"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'sessions')}
          aria-current={activeTab === 'sessions' ? 'page' : undefined}
        >
          Sessions
        </Link>
        <Link
          to="/engagements/$engagementId/findings"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'findings')}
          aria-current={activeTab === 'findings' ? 'page' : undefined}
        >
          Findings
        </Link>
        <Link
          to="/engagements/$engagementId/report"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'report')}
          aria-current={activeTab === 'report' ? 'page' : undefined}
        >
          Report
        </Link>
        <Link
          to="/engagements/$engagementId/team"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'team')}
          aria-current={activeTab === 'team' ? 'page' : undefined}
        >
          Team
        </Link>
        <Link
          to="/engagements/$engagementId/activity"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'activity')}
          aria-current={activeTab === 'activity' ? 'page' : undefined}
        >
          Activity
        </Link>
        <Link
          to="/engagements/$engagementId/settings"
          params={{ engagementId }}
          style={tabStyle(activeTab === 'settings')}
          aria-current={activeTab === 'settings' ? 'page' : undefined}
        >
          Settings
        </Link>
      </div>
    </div>
  );
}

function tabStyle(active: boolean) {
  return {
    padding: '9px 12px',
    fontSize: 13,
    textDecoration: 'none',
    fontWeight: active ? 600 : 500,
    color: active ? 'var(--accent)' : 'var(--text-2)',
    borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
  } as const;
}
