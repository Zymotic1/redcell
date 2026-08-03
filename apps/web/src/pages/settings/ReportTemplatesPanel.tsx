import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, StatusPill } from '@redcell/design-system';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { getOrgSettings, updateOrgSettings } from '../../lib/settings.ts';
import type { ReportTemplate, ReportTemplateSection } from '../../lib/reports.ts';

/**
 * Report building blocks — the palette a custom template is assembled from. Each maps to a
 * section the report engine knows how to fill from the collected NIST evidence, so any
 * custom format (e.g. NJAC 13:69D-2.1..2.4) still produces an evidence-bound report.
 */
const BLOCKS: { key: string; label: string; blurb: string }[] = [
  { key: 'executive_summary', label: 'Executive / Assessment Summary', blurb: 'LLM-drafted overview + risk posture' },
  { key: 'introduction', label: 'Scope & Introduction', blurb: 'authorized targets + RoE' },
  { key: 'methodology', label: 'Assessment Methodology', blurb: 'NIST SP 800-115 phases + objectives' },
  { key: 'findings', label: 'Findings & Evidence', blurb: 'per-finding NIST evidence blocks' },
  { key: 'crosswalk', label: 'Control-Objective Conformance', blurb: 'requirement/clause crosswalk' },
  { key: 'risk_methodology', label: 'Risk Rating Methodology', blurb: 'likelihood × impact' },
  { key: 'recommendations', label: 'Recommendations', blurb: 'prioritized remediation' },
  { key: 'evidence_handling', label: 'Evidence Handling & Retention', blurb: 'collection + retention' },
  { key: 'attestation', label: 'Attestation', blurb: 'assessor sign-off' },
];

let seq = 0;
const uid = () => `tpl-${Date.now().toString(36)}-${seq++}`;

/** Report Templates (Phase C) — the guided custom report builder. */
export function ReportTemplatesPanel() {
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canEdit = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );

  const settings = useQuery({
    queryKey: ['org-settings', activeOrgId],
    queryFn: () => getOrgSettings(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.settings.reportTemplates ?? [],
  });

  const [building, setBuilding] = useState(false);
  const [name, setName] = useState('');
  const [authority, setAuthority] = useState('');
  const [sections, setSections] = useState<ReportTemplateSection[]>([
    { key: 'executive_summary', title: 'Assessment Summary', required: true },
    { key: 'findings', title: 'Findings & Evidence', required: true },
  ]);

  const save = useMutation({
    mutationFn: (templates: ReportTemplate[]) => updateOrgSettings(activeOrgId!, { reportTemplates: templates }, 'reportTemplates'),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['org-settings', activeOrgId] }),
  });

  const addSection = (key: string) => {
    const b = BLOCKS.find((x) => x.key === key)!;
    setSections((s) => [...s, { key: `${b.key}::${uid()}`, title: b.label, required: false }]);
  };
  const move = (i: number, d: -1 | 1) =>
    setSections((s) => {
      const n = [...s];
      const j = i + d;
      if (j < 0 || j >= n.length) return s;
      [n[i], n[j]] = [n[j]!, n[i]!];
      return n;
    });
  const removeAt = (i: number) => setSections((s) => s.filter((_, n) => n !== i));

  const commit = () => {
    if (!name.trim()) return;
    // Section keys carry a base block key before "::" so the engine picks the right filler.
    const clean = sections.map((s) => ({ key: s.key.split('::')[0]!, title: s.title.trim() || s.key, required: s.required }));
    const tpl: ReportTemplate = { id: uid(), name: name.trim(), authority: authority.trim() || undefined, sections: clean };
    save.mutate([...(settings.data ?? []), tpl]);
    setBuilding(false);
    setName('');
    setAuthority('');
    setSections([
      { key: 'executive_summary', title: 'Assessment Summary', required: true },
      { key: 'findings', title: 'Findings & Evidence', required: true },
    ]);
  };

  const del = (id: string) => save.mutate((settings.data ?? []).filter((t) => t.id !== id));

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Report Templates</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          Built-in perspectives (Senior Management, Customer, Regulatory, Technical) are always
          available. Build a custom format here — e.g. a state gaming assessment (N.J.A.C. 13:69D) —
          and it appears as a tab in every engagement's Report studio, compiled from the same
          collected evidence.
        </p>
      </div>

      {/* Existing templates */}
      <section style={{ display: 'grid', gap: 8 }}>
        <div className="rc-grouplab">Custom templates</div>
        {(settings.data ?? []).length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>No custom templates yet.</div>
        ) : (
          (settings.data ?? []).map((t) => (
            <div key={t.id} className="rc-prov">
              <div style={{ flex: 1 }}>
                <b style={{ fontSize: 13.5, color: 'var(--head)' }}>{t.name}</b>
                {t.authority && <span className="rc-badge" style={{ marginLeft: 8 }}>{t.authority}</span>}
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                  {t.sections.map((s) => s.title).join(' · ')}
                </div>
              </div>
              {canEdit && (
                <button className="iconbtn" style={{ width: 28, height: 28 }} onClick={() => del(t.id)} aria-label={`delete ${t.name}`}>
                  ×
                </button>
              )}
            </div>
          ))
        )}
      </section>

      {/* Builder */}
      {canEdit &&
        (building ? (
          <section className="rc-stat" style={{ display: 'grid', gap: 12 }}>
            <div className="rc-grouplab">New template</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
                Template name
                <input className="orgswitch" value={name} onChange={(e) => setName(e.target.value)} placeholder="Casino Systems Assessment" />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
                Authority / citation
                <input className="orgswitch" value={authority} onChange={(e) => setAuthority(e.target.value)} placeholder="N.J.A.C. 13:69D-2.1..2.4" />
              </label>
            </div>

            <div className="rc-grouplab">Sections (in order)</div>
            <div style={{ display: 'grid', gap: 6 }}>
              {sections.map((s, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', width: 18 }}>{i + 1}</span>
                  <input
                    className="orgswitch"
                    style={{ flex: 1 }}
                    value={s.title}
                    onChange={(e) => setSections((arr) => arr.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)))}
                  />
                  <span className="rc-badge">{s.key.split('::')[0]}</span>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => move(i, -1)} aria-label="up">↑</button>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => move(i, 1)} aria-label="down">↓</button>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => removeAt(i)} aria-label="remove">×</button>
                </div>
              ))}
            </div>

            <div className="rc-grouplab">Add a building block</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {BLOCKS.map((b) => (
                <button key={b.key} type="button" className="rc-chip" title={b.blurb} onClick={() => addSection(b.key)}>
                  + {b.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <Button variant="primary" size="sm" onClick={commit} disabled={!name.trim() || save.isPending}>
                {save.isPending ? 'Saving…' : 'Save template'}
              </Button>
              <Button size="sm" onClick={() => setBuilding(false)}>Cancel</Button>
              {save.isError && <span className="auth-err">{(save.error as Error).message}</span>}
            </div>
            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--muted)' }}>
              Every "Findings & Evidence" block renders the NIST SP 800‑115 evidence collected during
              the engagement (system details, exploitation steps, proof‑of‑concept, risk impact).
            </p>
          </section>
        ) : (
          <div>
            <Button variant="primary" size="sm" onClick={() => setBuilding(true)}>
              Build a custom report
            </Button>
          </div>
        ))}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <StatusPill tone="muted">Built-in</StatusPill>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
          Senior Management · Customer Report · Regulatory (NIST) · Technical (NIST SP 800‑115)
        </span>
      </div>
    </div>
  );
}
