import { useState, type ReactNode } from 'react';
import { useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import { evaluateScope, type ScopeEntry } from '@redcell/policy';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  addScopeTarget,
  getAuthorization,
  getEngagement,
  listScopeTargets,
  removeScopeTarget,
  revokeAuthorization,
  signAuthorization,
  type ScopeTarget,
} from '../lib/queries.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { ComplianceProfilePanel } from './ComplianceProfilePanel.tsx';
import { DiscoveryPanel } from './DiscoveryPanel.tsx';
import { CredentialsPanel } from './CredentialsPanel.tsx';

export function ScopeAuthPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const canEditScope = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );
  const qc = useQueryClient();

  const eng = useQuery({
    queryKey: ['engagement', engagementId],
    queryFn: () => getEngagement(engagementId),
  });
  const scope = useQuery({
    queryKey: ['scope', engagementId],
    queryFn: () => listScopeTargets(engagementId),
  });
  const auth = useQuery({
    queryKey: ['authorization', engagementId],
    queryFn: () => getAuthorization(engagementId),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['scope', engagementId] });
    qc.invalidateQueries({ queryKey: ['authorization', engagementId] });
  };

  if (eng.isLoading) return <div className="empty">Loading…</div>;
  if (!eng.data) return <div className="empty">Engagement not found.</div>;

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data.name}
        auth={auth.data ?? null}
        activeTab="scope"
        engagementId={engagementId}
      />
      <DiscoveryPanel orgId={activeOrgId!} engagementId={engagementId} onChange={invalidate} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18, alignItems: 'start', marginTop: 18 }}>
        <ScopePanel
          orgId={activeOrgId!}
          engagementId={engagementId}
          targets={scope.data ?? []}
          onChange={invalidate}
        />
        <AuthPanel
          orgId={activeOrgId!}
          engagementId={engagementId}
          authId={auth.data?.id ?? null}
          existing={auth.data ?? null}
          onChange={invalidate}
        />
      </div>
      <ComplianceProfilePanel engagementId={engagementId} profileId={eng.data.profile_id} />
      <CredentialsPanel orgId={activeOrgId!} engagementId={engagementId} canEdit={canEditScope} />
    </div>
  );
}

// ── Scope ────────────────────────────────────────────────────────────────
function ScopePanel({
  orgId,
  engagementId,
  targets,
  onChange,
}: {
  orgId: string;
  engagementId: string;
  targets: ScopeTarget[];
  onChange: () => void;
}) {
  const [kind, setKind] = useState<ScopeTarget['kind']>('cidr');
  const [value, setValue] = useState('');
  const [inScope, setInScope] = useState(true);
  const [testTarget, setTestTarget] = useState('');

  const add = useMutation({
    mutationFn: () => addScopeTarget(orgId, engagementId, { kind, value: value.trim(), in_scope: inScope }),
    onSuccess: () => {
      setValue('');
      onChange();
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => removeScopeTarget(id),
    onSuccess: onChange,
  });

  const entries: ScopeEntry[] = targets.map((t) => ({ kind: t.kind, value: t.value, in_scope: t.in_scope }));
  const testResult = testTarget.trim() ? evaluateScope(testTarget.trim(), entries) : null;

  return (
    <div className="rc-stat">
      <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>Scope</h3>
      <p style={{ margin: '0 0 14px', color: 'var(--muted)', fontSize: 12.5 }}>
        In-scope targets define what agents may touch. Out-of-scope entries explicitly deny.
      </p>

      {targets.length === 0 ? (
        <div style={{ color: 'var(--muted)', fontSize: 13, padding: '10px 0' }}>
          No scope defined yet.
        </div>
      ) : (
        <div style={{ marginBottom: 14 }}>
          {targets.map((t) => (
            <div
              key={t.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 0',
                borderTop: '1px solid var(--border-soft)',
                fontFamily: 'var(--mono)',
                fontSize: 12.5,
              }}
            >
              <span
                style={{
                  fontSize: 10,
                  padding: '1px 6px',
                  borderRadius: 4,
                  background: t.in_scope
                    ? 'color-mix(in srgb, var(--success) 15%, transparent)'
                    : 'color-mix(in srgb, var(--danger) 15%, transparent)',
                  color: t.in_scope ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {t.in_scope ? 'IN' : 'OUT'}
              </span>
              <span style={{ color: 'var(--muted)' }}>{t.kind}</span>
              <span style={{ flex: 1 }}>{t.value}</span>
              <button
                className="iconbtn"
                style={{ width: 26, height: 26 }}
                onClick={() => del.mutate(t.id)}
                aria-label={`Remove ${t.value}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) add.mutate();
        }}
        style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--border-soft)', paddingTop: 14 }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <select className="orgswitch" value={kind} onChange={(e) => setKind(e.target.value as ScopeTarget['kind'])}>
            <option value="cidr">CIDR</option>
            <option value="host">Host/IP</option>
            <option value="domain">Domain</option>
            <option value="url">URL</option>
          </select>
          <input
            className="orgswitch"
            style={{ flex: 1, fontFamily: 'var(--mono)' }}
            placeholder="10.88.12.226/32"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-2)' }}>
          <input type="checkbox" checked={inScope} onChange={(e) => setInScope(e.target.checked)} />
          In scope (uncheck to mark as an explicit exclusion)
        </label>
        <Button variant="primary" size="sm" type="submit" disabled={add.isPending}>
          {add.isPending ? 'Adding…' : 'Add target'}
        </Button>
        {add.isError && <div className="auth-err">{(add.error as Error).message}</div>}
      </form>

      <div style={{ borderTop: '1px solid var(--border-soft)', marginTop: 14, paddingTop: 12 }}>
        <label style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
          Test a target against this scope
        </label>
        <input
          className="orgswitch"
          style={{ width: '100%', marginTop: 6, fontFamily: 'var(--mono)' }}
          placeholder="http://10.88.12.226:3000"
          value={testTarget}
          onChange={(e) => setTestTarget(e.target.value)}
        />
        {testResult && (
          <div
            style={{
              marginTop: 8,
              fontSize: 12.5,
              color: testResult.allowed ? 'var(--success)' : 'var(--danger)',
              fontFamily: 'var(--mono)',
            }}
          >
            {testResult.allowed ? '✓ in scope' : `✗ blocked — ${testResult.reason}`}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Authorization ──────────────────────────────────────────────────────────
function AuthPanel({
  orgId,
  engagementId,
  authId,
  existing,
  onChange,
}: {
  orgId: string;
  engagementId: string;
  authId: string | null;
  existing: { approver_name: string | null; approver_email: string | null; evidence_url: string | null; valid_from: string | null; valid_to: string | null; status: string } | null;
  onChange: () => void;
}) {
  const toLocal = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
  const [approver, setApprover] = useState(existing?.approver_name ?? '');
  const [email, setEmail] = useState(existing?.approver_email ?? '');
  const [evidence, setEvidence] = useState(existing?.evidence_url ?? '');
  const [from, setFrom] = useState(toLocal(existing?.valid_from ?? null));
  const [to, setTo] = useState(toLocal(existing?.valid_to ?? null));

  const sign = useMutation({
    mutationFn: () =>
      signAuthorization(orgId, engagementId, authId, {
        approver_name: approver.trim(),
        approver_email: email.trim(),
        evidence_url: evidence.trim(),
        valid_from: from,
        valid_to: to,
      }),
    onSuccess: onChange,
  });
  const revoke = useMutation({
    mutationFn: () => revokeAuthorization(orgId, engagementId),
    onSuccess: onChange,
  });

  return (
    <div className="rc-stat">
      <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>Authorization</h3>
      <p style={{ margin: '0 0 14px', color: 'var(--muted)', fontSize: 12.5 }}>
        A signed Rules-of-Engagement authorization is required before any run can dispatch.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (approver.trim() && email.trim()) sign.mutate();
        }}
        style={{ display: 'grid', gap: 10 }}
      >
        <Field label="Approver name">
          <input className="orgswitch" value={approver} onChange={(e) => setApprover(e.target.value)} required />
        </Field>
        <Field label="Approver email">
          <input className="orgswitch" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Evidence URL (signed RoE document)">
          <input className="orgswitch" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" />
        </Field>
        <div style={{ display: 'flex', gap: 10 }}>
          <Field label="Valid from">
            <input className="orgswitch" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Valid to">
            <input className="orgswitch" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        {sign.isError && <div className="auth-err">{(sign.error as Error).message}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="primary" size="sm" type="submit" disabled={sign.isPending}>
            {sign.isPending ? 'Signing…' : existing ? 'Re-sign & authorize' : 'Sign & authorize'}
          </Button>
          {authId && existing?.status === 'authorized' && (
            <Button size="sm" type="button" onClick={() => revoke.mutate()} disabled={revoke.isPending}>
              Revoke
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600, flex: 1 }}>
      {label}
      {children}
    </label>
  );
}
