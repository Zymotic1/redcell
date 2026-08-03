import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { getOrgSettings, updateOrgSettings } from '../../lib/settings.ts';

/**
 * Branding / white-label (Phase B6). The whole app re-skins from a tiny brand token set
 * (product name + accent). Applied live to `--brand-accent` / `--accent` so the change is
 * visible immediately. This is the one-line rebrand the platform is designed around.
 */
export function BrandingPanel() {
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

  const [name, setName] = useState('');
  const [accent, setAccent] = useState('#6366F1');
  useEffect(() => {
    if (settings.data) {
      setName(settings.data.branding?.productName ?? 'RedCell');
      setAccent(settings.data.branding?.accent ?? '#6366F1');
    }
  }, [settings.data]);

  // Live preview: apply the accent to the running app immediately.
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--brand-accent', accent);
  }, [accent]);

  const save = useMutation({
    mutationFn: () => updateOrgSettings(activeOrgId!, { branding: { productName: name.trim(), accent } }, 'branding'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-settings', activeOrgId] }),
  });

  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 460 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Branding / White-label</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          Replace the product name and accent with your brand — a one-token change that re-skins the
          whole console. Client-facing reports inherit it.
        </p>
      </div>

      <label style={{ display: 'grid', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
        Product name
        <input className="orgswitch" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
      </label>

      <label style={{ display: 'grid', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
        Accent color
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} disabled={!canEdit} style={{ width: 44, height: 32, border: 'none', background: 'none' }} />
          <input className="orgswitch" style={{ fontFamily: 'var(--mono)', width: 120 }} value={accent} onChange={(e) => setAccent(e.target.value)} disabled={!canEdit} />
          <span className="rc-pill rc-pill--accent" style={{ marginLeft: 4 }}>Preview</span>
        </div>
      </label>

      {canEdit && (
        <div>
          <Button variant="primary" size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save branding'}
          </Button>
          {save.isError && <div className="auth-err" style={{ marginTop: 8 }}>{(save.error as Error).message}</div>}
        </div>
      )}
    </div>
  );
}
