import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '@redcell/design-system';
import {
  ENGINES,
  selectEngine,
  type Domain,
  type EngineId,
} from '@redcell/orchestration';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { getOrgSettings, updateOrgSettings } from '../../lib/settings.ts';

const DOMAINS: { key: Domain; label: string }[] = [
  { key: 'web-app', label: 'External web application' },
  { key: 'network', label: 'Internal network' },
  { key: 'cloud', label: 'Cloud — AWS · Azure · GCP' },
  { key: 'mobile', label: 'Mobile application' },
  { key: 'red-team', label: 'Full-scope red team' },
];

/**
 * Agent Engines (Phase B2) — the admin "garage" for the orchestration Conductor. This is
 * the ONE surface that names engines on purpose (see docs/ORCHESTRATION.md): the admin
 * enables frameworks and sees how the Conductor would route each engagement domain. The
 * operator-facing views never show any of this.
 */
export function AgentEnginesPanel() {
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canEdit = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const settings = useQuery({
    queryKey: ['org-settings', activeOrgId],
    queryFn: () => getOrgSettings(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.settings,
  });
  // Default: every adapter-ready engine is enabled; specialists opt-in as adapters land.
  const enabled: EngineId[] =
    settings.data?.enabledEngines ?? ENGINES.filter((e) => e.adapterReady).map((e) => e.id);

  const save = useMutation({
    mutationFn: (next: EngineId[]) => updateOrgSettings(activeOrgId!, { enabledEngines: next }, 'engines'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-settings', activeOrgId] }),
  });

  const toggle = (id: EngineId) => {
    const next = enabled.includes(id) ? enabled.filter((e) => e !== id) : [...enabled, id];
    save.mutate(next);
  };

  // Conductor routing preview per domain (include not-yet-wired specialists so the admin
  // sees the intended best-in-breed path; mark adapter-pending clearly).
  const routing = useMemo(
    () =>
      DOMAINS.map((d) => {
        const rec = selectEngine(
          { key: `validate:${d.key}`, domain: d.key, phase: 'validate' },
          { enabled, requireAdapterReady: false },
        );
        return { domain: d, owner: rec.owner, rationale: rec.rationale };
      }),
    [enabled],
  );

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Agent Engines</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          Pluggable engines behind one governed adapter — the Conductor assigns exactly one to each
          task so they complement, never compete. Configured here; never surfaced to operators.
        </p>
      </div>

      {/* Installed engines */}
      <section style={{ display: 'grid', gap: 8 }}>
        <div className="rc-grouplab">Installed engines</div>
        {ENGINES.map((e) => (
          <div key={e.id} className="rc-prov">
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <b style={{ fontSize: 13.5, color: 'var(--head)' }}>{e.name}</b>
                <span className="rc-badge">{e.license}</span>
                {e.kind === 'c2' && <span className="rc-badge">C2</span>}
                {e.isolated && <span className="rc-badge">isolated</span>}
                {!e.adapterReady && <StatusPill tone="warning">adapter pending</StatusPill>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>{e.blurb}</div>
            </div>
            <button
              type="button"
              className={`rc-toggle ${enabled.includes(e.id) ? 'rc-toggle--on' : ''}`}
              aria-pressed={enabled.includes(e.id)}
              aria-label={`toggle ${e.name}`}
              disabled={!canEdit || save.isPending}
              onClick={() => toggle(e.id)}
            >
              <span className="rc-toggle__knob" />
            </button>
          </div>
        ))}
      </section>

      {/* Conductor routing preview */}
      <section style={{ display: 'grid', gap: 8 }}>
        <div className="rc-grouplab">Engine routing — how the Conductor assigns each domain</div>
        <div className="rc-table-wrap">
          <table className="rc-table">
            <thead>
              <tr>
                <th>Engagement type</th>
                <th>Primary owner</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {routing.map((r) => (
                <tr key={r.domain.key}>
                  <td>{r.domain.label}</td>
                  <td>
                    <b style={{ color: 'var(--head)' }}>{r.owner?.name ?? '—'}</b>
                    {r.owner && !r.owner.adapterReady && (
                      <span style={{ color: 'var(--muted)', fontSize: 11 }}> · falls back to a wired engine today</span>
                    )}
                  </td>
                  <td style={{ color: 'var(--text-2)', fontSize: 12 }}>{r.rationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--muted)' }}>
          Every graph must include a prove-before-report validator. Specialists are engaged only where
          they beat the generalist by a margin; otherwise the generalist owns the task.
        </p>
      </section>
    </div>
  );
}
