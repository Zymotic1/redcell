import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  approveProfile,
  getLibrary,
  instantiateStarter,
  listOrgProfiles,
} from '../lib/compliance.ts';

/**
 * Firm compliance library (Global Settings). Instantiate standard profiles (PCI,
 * HIPAA, NIST 800-115, PTES) and approve custom ones. Custom profiles cannot be used
 * on an engagement until approved here (mandatory human review).
 */
export function ComplianceSettingsPanel() {
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canEdit = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const library = useQuery({ queryKey: ['compliance-library'], queryFn: getLibrary });
  const profiles = useQuery({
    queryKey: ['compliance-profiles', activeOrgId],
    queryFn: () => listOrgProfiles(activeOrgId!),
    enabled: !!activeOrgId,
  });

  const add = useMutation({
    mutationFn: (key: string) => instantiateStarter(activeOrgId!, key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compliance-profiles', activeOrgId] }),
  });
  const approve = useMutation({
    mutationFn: (id: string) => approveProfile(activeOrgId!, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['compliance-profiles', activeOrgId] }),
  });

  const installedKeys = new Set((profiles.data?.profiles ?? []).map((p) => p.key));

  return (
    <div className="rc-stat" style={{ display: 'grid', gap: 14 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>Compliance profiles</h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5 }}>
          A profile compiles into agent objectives, constraints, and a mandated report format. Select
          one on an engagement's Scope &amp; Authorization tab.
        </p>
      </div>

      <div>
        <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 8 }}>
          Your library
        </div>
        {(profiles.data?.profiles.length ?? 0) === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>
            No profiles yet — add one from the standards below.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {profiles.data!.profiles.map((p) => (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 12px',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
                    {p.key} · v{p.version} · {p.class}
                  </div>
                </div>
                {p.is_approved ? (
                  <StatusPill tone="success">approved</StatusPill>
                ) : (
                  <>
                    <StatusPill tone="warning">pending review</StatusPill>
                    {canEdit && (
                      <Button size="sm" onClick={() => approve.mutate(p.id)} disabled={approve.isPending}>
                        Approve
                      </Button>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 8 }}>
          Add from standard library
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {(library.data?.profiles ?? []).map((p) => (
            <div
              key={p.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                border: '1px solid var(--border-soft)',
                borderRadius: 8,
                background: 'var(--surface-2)',
              }}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{p.authority}</div>
              </div>
              {installedKeys.has(p.key) ? (
                <StatusPill tone="muted">added</StatusPill>
              ) : (
                canEdit && (
                  <Button size="sm" variant="primary" onClick={() => add.mutate(p.key)} disabled={add.isPending}>
                    Add
                  </Button>
                )
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
