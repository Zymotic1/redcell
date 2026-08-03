import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate } from '@tanstack/react-router';
import { Button, InheritableSetting } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  getEngagement,
  getAuthorization,
  getEngagementSettings,
  updateEngagementSettings,
  deleteEngagement,
} from '../lib/queries.ts';
import { getOrgSettings } from '../lib/settings.ts';
import { gateway } from '../lib/gateway.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { TrashIcon } from '../components/TrashIcon.tsx';

const AUTONOMY_LABEL: Record<string, string> = {
  supervised: 'Supervised',
  semi: 'Semi-autonomous',
  autonomous: 'Autonomous + guardrails',
};

/**
 * Engagement Settings — per-project overrides (UX spec §6). Each setting inherits the firm
 * default unless overridden here (the `InheritableSetting` control shows which altitude is
 * in effect). Overrides persist on the engagement and are read at run dispatch.
 */
export function EngagementSettingsPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canEdit = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const overrides = useQuery({
    queryKey: ['eng-settings', engagementId],
    queryFn: () => getEngagementSettings(engagementId),
  });
  const firmAutonomy = useQuery({
    queryKey: ['org-settings', activeOrgId],
    queryFn: () => getOrgSettings(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.settings.autonomy ?? 'semi',
  });
  const firmLlm = useQuery({
    queryKey: ['llm-effective', activeOrgId, engagementId],
    queryFn: () => gateway.get<{ orgDefault: { model: string } }>(`/api/llm/settings?orgId=${activeOrgId}`),
    enabled: !!activeOrgId,
    select: (r) => r.orgDefault.model,
  });

  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) => updateEngagementSettings(engagementId, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['eng-settings', engagementId] }),
  });

  const [confirmName, setConfirmName] = useState('');
  const del = useMutation({
    mutationFn: () => deleteEngagement(activeOrgId!, engagementId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['engagements', activeOrgId] });
      navigate({ to: '/engagements' });
    },
  });

  const ov = overrides.data ?? {};
  const engName = eng.data?.name ?? '';
  const confirmMatches = confirmName.trim() === engName && engName !== '';
  const firmBudget = 500; // firm default LLM budget ($) — surfaced as the inherited value

  return (
    <div className="page">
      <EngagementContextBar
        engagementName={eng.data?.name ?? 'Engagement'}
        auth={auth.data ?? null}
        activeTab="settings"
        engagementId={engagementId}
      />
      <div className="page-h">
        <h1>Engagement Settings</h1>
        <p>Per-project overrides — inherit from firm defaults unless overridden here.</p>
      </div>

      <div style={{ display: 'grid', gap: 12, maxWidth: 640 }}>
        {/* Autonomy override */}
        <InheritableSetting
          label="Autonomy level"
          description="How much the agents do before a human gate on this engagement."
          inheritedLabel={AUTONOMY_LABEL[firmAutonomy.data ?? 'semi']}
          overridden={ov.autonomy != null}
          disabled={!canEdit || save.isPending}
          onToggle={(on) => save.mutate({ autonomy: on ? (firmAutonomy.data ?? 'semi') : null })}
          onReset={() => save.mutate({ autonomy: null })}
        >
          <select
            className="orgswitch"
            value={ov.autonomy ?? firmAutonomy.data ?? 'semi'}
            disabled={!canEdit}
            onChange={(e) => save.mutate({ autonomy: e.target.value })}
          >
            <option value="supervised">Supervised</option>
            <option value="semi">Semi-autonomous</option>
            <option value="autonomous">Autonomous + guardrails</option>
          </select>
        </InheritableSetting>

        {/* Primary model override */}
        <InheritableSetting
          label="Primary model"
          description="The model the agents reason with on this engagement."
          inheritedLabel={firmLlm.data ?? 'firm default'}
          overridden={ov.model != null}
          disabled={!canEdit || save.isPending}
          onToggle={(on) => save.mutate({ model: on ? (firmLlm.data ?? '') : null })}
          onReset={() => save.mutate({ model: null })}
        >
          <input
            className="orgswitch"
            style={{ fontFamily: 'var(--mono)', minWidth: 220 }}
            value={ov.model ?? firmLlm.data ?? ''}
            disabled={!canEdit}
            onChange={(e) => save.mutate({ model: e.target.value })}
          />
        </InheritableSetting>

        {/* LLM budget override */}
        <InheritableSetting
          label="LLM budget"
          description="Spend ceiling for this engagement (USD)."
          inheritedLabel={`$${firmBudget}`}
          overridden={ov.tokenBudget != null}
          disabled={!canEdit || save.isPending}
          onToggle={(on) => save.mutate({ tokenBudget: on ? firmBudget : null })}
          onReset={() => save.mutate({ tokenBudget: null })}
        >
          <input
            className="orgswitch"
            type="number"
            style={{ width: 120 }}
            value={ov.tokenBudget ?? firmBudget}
            disabled={!canEdit}
            onChange={(e) => save.mutate({ tokenBudget: Number(e.target.value) })}
          />
        </InheritableSetting>

        <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--muted)' }}>
          Firm‑wide defaults live in <b>Settings → Global Settings</b>. Overrides here apply only to
          this engagement and are read when a run is dispatched.
        </p>

        {/* Danger zone — irreversible deletion of the engagement and all of its data. */}
        {canEdit && (
          <div
            className="rc-stat"
            style={{
              marginTop: 10,
              display: 'grid',
              gap: 10,
              borderColor: 'color-mix(in srgb, var(--danger) 45%, transparent)',
              background: 'color-mix(in srgb, var(--danger) 6%, transparent)',
            }}
          >
            <div>
              <h3 style={{ margin: '0 0 4px', color: 'var(--danger)', fontSize: 15 }}>Danger zone</h3>
              <p style={{ margin: 0, color: 'var(--text-2)', fontSize: 12.5 }}>
                Permanently delete this engagement and <b>everything</b> under it — scope, authorization,
                runs, findings, reports, sessions, credentials, and its audit trail. Any live agent run is
                stopped. This cannot be undone.
              </p>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600, maxWidth: 420 }}>
              Type the engagement name <span style={{ fontFamily: 'var(--mono)', color: 'var(--text-2)' }}>{engName}</span> to confirm
              <input
                className="orgswitch"
                value={confirmName}
                placeholder={engName}
                onChange={(e) => setConfirmName(e.target.value)}
                aria-label="Type the engagement name to confirm deletion"
              />
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Button
                variant="danger"
                size="sm"
                type="button"
                disabled={!confirmMatches || del.isPending}
                onClick={() => del.mutate()}
              >
                <TrashIcon size={14} />
                {del.isPending ? 'Deleting…' : 'Delete engagement permanently'}
              </Button>
              {del.isError && <span className="auth-err">{(del.error as Error).message}</span>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
