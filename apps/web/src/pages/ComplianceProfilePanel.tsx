import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  assignProfile,
  getCompiled,
  getLibrary,
  instantiateStarter,
  listOrgProfiles,
} from '../lib/compliance.ts';

/**
 * Engagement-level compliance selection (Scope & Authorization → Test objectives).
 * The lead selects a profile; the compiled agent instruction is shown here — visible,
 * never a black box. Only approved profiles are selectable.
 */
export function ComplianceProfilePanel({
  engagementId,
  profileId,
}: {
  engagementId: string;
  profileId: string | null;
}) {
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canEdit = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const profiles = useQuery({
    queryKey: ['compliance-profiles', activeOrgId],
    queryFn: () => listOrgProfiles(activeOrgId!),
    enabled: !!activeOrgId,
  });
  const library = useQuery({ queryKey: ['compliance-library'], queryFn: getLibrary, enabled: !!activeOrgId });
  const addStandard = useMutation({
    mutationFn: (key: string) => instantiateStarter(activeOrgId!, key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compliance-profiles', activeOrgId] }),
  });
  const compiled = useQuery({
    queryKey: ['compiled', activeOrgId, engagementId, profileId],
    queryFn: () => getCompiled(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
    retry: false,
  });

  const assign = useMutation({
    mutationFn: (pid: string | null) => assignProfile(activeOrgId!, engagementId, pid),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['engagement', engagementId] });
      qc.invalidateQueries({ queryKey: ['compiled', activeOrgId, engagementId] });
    },
  });

  const approvedProfiles = (profiles.data?.profiles ?? []).filter((p) => p.is_approved);
  const c = compiled.data?.compiled;

  return (
    <div className="rc-stat" style={{ marginTop: 18, display: 'grid', gap: 12 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>
          Compliance profile &amp; test objectives
        </h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5 }}>
          Selecting a standard derives the agent's objectives, constraints, and the mandated report
          format — bounded by the signed authorization.
        </p>
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600, maxWidth: 420 }}>
        Profile
        <select
          className="orgswitch"
          value={profileId ?? ''}
          disabled={!canEdit || assign.isPending}
          onChange={(e) => assign.mutate(e.target.value || null)}
        >
          <option value="">None</option>
          {approvedProfiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {approvedProfiles.length === 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            No compliance standards in your firm library yet. Add one below to make it selectable here
            (or manage the full library in Global Settings → Compliance Library). Leaving this as
            <b> None</b> runs the engagement without a mandated standard.
          </div>
          {canEdit && (
            <div style={{ display: 'grid', gap: 6, maxWidth: 520 }}>
              {(library.data?.profiles ?? []).map((p) => {
                const installed = (profiles.data?.profiles ?? []).some((op) => op.key === p.key);
                return (
                  <div
                    key={p.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      border: '1px solid var(--border-soft)',
                      borderRadius: 8,
                      background: 'var(--surface-2)',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{p.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{p.authority}</div>
                    </div>
                    {installed ? (
                      <StatusPill tone="muted">added</StatusPill>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => addStandard.mutate(p.key)}
                        disabled={addStandard.isPending}
                      >
                        {addStandard.isPending ? 'Adding…' : 'Add'}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {compiled.isError && (
        <div className="auth-err">
          {/pending/i.test((compiled.error as Error).message)
            ? 'This profile is a custom profile pending human review — approve it in Settings before use.'
            : (compiled.error as Error).message}
        </div>
      )}

      {c && (
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
            {c.standard} · objectives: {c.objectives.length} · allowed:{' '}
            {c.allowedToolClasses.join(', ')} · HITL: {c.requiredHitlActions.join(', ') || 'none'} ·
            hash {c.instructionHash}
          </div>
          <details>
            <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--accent)', fontWeight: 600 }}>
              View compiled agent instruction
            </summary>
            <pre
              style={{
                marginTop: 8,
                fontSize: 11,
                color: 'var(--text-2)',
                background: 'var(--surface-2)',
                borderRadius: 8,
                padding: '12px 14px',
                overflowX: 'auto',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.5,
              }}
            >
              {c.systemInstruction}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}
