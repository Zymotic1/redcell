import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill, type PillTone } from '@redcell/design-system';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { getOrgSettings, updateOrgSettings, type AutonomyLevel } from '../../lib/settings.ts';

const LEVELS: { key: AutonomyLevel; label: string; blurb: string }[] = [
  { key: 'supervised', label: 'Supervised', blurb: 'Advisory gates become blocking — a human confirms most steps.' },
  { key: 'semi', label: 'Semi-autonomous', blurb: 'Default. Blocking only on exploit / creds / destructive / persistence / sign-off.' },
  { key: 'autonomous', label: 'Autonomous + guardrails', blurb: 'Maximum speed — only the locked trust-floor checkpoints block.' },
];

type Policy = 'autonomous' | 'advisory' | 'mandatory';
// Lifecycle checkpoints. `floor: true` = a locked trust-floor that always blocks (can't be lowered).
const CHECKPOINTS: { key: string; label: string; def: Policy; floor: boolean }[] = [
  { key: 'recon', label: 'Recon & enumeration', def: 'autonomous', floor: false },
  { key: 'scan', label: 'Active scanning', def: 'advisory', floor: false },
  { key: 'confirm', label: 'Finding confirmation (false-positive filter)', def: 'advisory', floor: false },
  { key: 'scope-ambiguity', label: 'Scope / target ambiguity', def: 'advisory', floor: false },
  { key: 'exploit', label: 'Exploitation', def: 'mandatory', floor: true },
  { key: 'creds', label: 'Credential attacks', def: 'mandatory', floor: true },
  { key: 'destructive', label: 'Destructive / production actions', def: 'mandatory', floor: true },
  { key: 'lateral', label: 'Lateral movement & persistence', def: 'mandatory', floor: true },
  { key: 'custom-objective', label: 'Custom-compliance objective approval', def: 'mandatory', floor: true },
  { key: 'authz-change', label: 'Authorization / scope changes', def: 'mandatory', floor: true },
  { key: 'report-signoff', label: 'Report sign-off', def: 'mandatory', floor: true },
];

const POLICY_TONE: Record<Policy, PillTone> = { autonomous: 'success', advisory: 'warning', mandatory: 'danger' };
const POLICY_LABEL: Record<Policy, string> = { autonomous: 'AUTONOMOUS', advisory: 'ADVISORY', mandatory: 'MANDATORY' };

export function AutonomyPanel() {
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
  const autonomy: AutonomyLevel = settings.data?.autonomy ?? 'semi';
  const hitl = settings.data?.hitl ?? {};

  const save = useMutation({
    mutationFn: (patch: { autonomy?: AutonomyLevel; hitl?: Record<string, Policy> }) =>
      updateOrgSettings(activeOrgId!, patch, 'autonomy'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-settings', activeOrgId] }),
  });

  const effective = (c: (typeof CHECKPOINTS)[number]): Policy => {
    if (c.floor) return 'mandatory';
    // Under Supervised, advisory checkpoints become blocking (shown as mandatory).
    const override = (hitl[c.key] as Policy) ?? c.def;
    if (autonomy === 'supervised' && override === 'advisory') return 'mandatory';
    return override;
  };

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Autonomy & Human-in-the-Loop</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          Humans in the loop only where judgment or consequence demand it. Locked trust-floor
          checkpoints always block — they cannot be lowered.
        </p>
      </div>

      {/* Autonomy level */}
      <section style={{ display: 'grid', gap: 8 }}>
        <div className="rc-grouplab">Autonomy level</div>
        <div className="rc-modes">
          {LEVELS.map((l) => (
            <button
              key={l.key}
              type="button"
              className={`rc-mode ${autonomy === l.key ? 'rc-mode--sel' : ''}`}
              disabled={!canEdit || save.isPending}
              onClick={() => save.mutate({ autonomy: l.key })}
            >
              <div className="rc-mode__rd" />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--head)' }}>{l.label}</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>{l.blurb}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Checkpoint matrix */}
      <section style={{ display: 'grid', gap: 6 }}>
        <div className="rc-grouplab">HITL checkpoints across the lifecycle</div>
        {CHECKPOINTS.map((c) => {
          const eff = effective(c);
          return (
            <div key={c.key} className="rc-ckrow">
              <div style={{ flex: 1, fontSize: 13, color: 'var(--text-2)' }}>
                {c.label}
                {c.floor && <span className="rc-lockmini" title="locked trust floor"> 🔒</span>}
              </div>
              {c.floor ? (
                <StatusPill tone="danger">MANDATORY</StatusPill>
              ) : (
                <select
                  className="orgswitch"
                  style={{ fontSize: 11, padding: '3px 8px', width: 130 }}
                  value={(hitl[c.key] as Policy) ?? c.def}
                  disabled={!canEdit || save.isPending}
                  onChange={(e) => save.mutate({ hitl: { ...hitl, [c.key]: e.target.value as Policy } })}
                >
                  <option value="autonomous">Autonomous</option>
                  <option value="advisory">Advisory</option>
                  <option value="mandatory">Mandatory</option>
                </select>
              )}
              <StatusPill tone={POLICY_TONE[eff]}>{POLICY_LABEL[eff]}</StatusPill>
            </div>
          );
        })}
        <p style={{ margin: '4px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
          The effective policy (right) reflects the autonomy level: under Supervised, advisory
          checkpoints become blocking. The Conductor passes this to every run's gating.
        </p>
      </section>
    </div>
  );
}
