import { useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, SeverityBar, SeverityChip, StatusPill, type SeverityLevel } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { getEngagement, getAuthorization } from '../lib/queries.ts';
import {
  generateReport,
  getReport,
  listReports,
  REPORT_AUDIENCES,
  type ReportAudience,
  type ReportContent,
} from '../lib/reports.ts';
import { getOrgSettings } from '../lib/settings.ts';
import { EngagementContextBar } from '../components/EngagementContextBar.tsx';
import { EmptyState } from '../components/EmptyState.tsx';
import { MiniMarkdown } from '../components/MiniMarkdown.tsx';

const SEV_ORDER: SeverityLevel[] = ['critical', 'high', 'medium', 'low', 'info'];

type Selection = { kind: 'audience'; key: ReportAudience } | { kind: 'template'; id: string; name: string };

export function ReportPage() {
  const { engagementId } = useParams({ strict: false }) as { engagementId: string };
  const { activeOrgId, memberships } = useAuth();
  const qc = useQueryClient();
  const canGenerate = ['owner', 'admin', 'lead'].includes(
    memberships.find((m) => m.org_id === activeOrgId)?.role ?? '',
  );
  const [sel, setSel] = useState<Selection>({ kind: 'audience', key: 'executive' });

  const eng = useQuery({ queryKey: ['engagement', engagementId], queryFn: () => getEngagement(engagementId) });
  const auth = useQuery({ queryKey: ['authorization', engagementId], queryFn: () => getAuthorization(engagementId) });
  const reports = useQuery({
    queryKey: ['reports', activeOrgId, engagementId],
    queryFn: () => listReports(activeOrgId!, engagementId),
    enabled: !!activeOrgId,
  });
  const templates = useQuery({
    queryKey: ['org-settings', activeOrgId],
    queryFn: () => getOrgSettings(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.settings.reportTemplates ?? [],
  });

  const engName = eng.data?.name ?? '';
  // Match the latest report for the current tab (custom by title, built-in by audience).
  const activeId = (() => {
    const list = reports.data?.reports ?? [];
    if (sel.kind === 'template') return list.find((r) => r.title === `${engName} — ${sel.name}`)?.id ?? null;
    return list.find((r) => r.audience === sel.key && /Security Assessment Report/.test(r.title))?.id ?? null;
  })();
  const report = useQuery({
    queryKey: ['report', activeOrgId, activeId],
    queryFn: () => getReport(activeOrgId!, activeId!),
    enabled: !!activeOrgId && !!activeId,
  });

  const generate = useMutation({
    mutationFn: () =>
      sel.kind === 'template'
        ? generateReport(activeOrgId!, engagementId, 'compliance', sel.id)
        : generateReport(activeOrgId!, engagementId, sel.key),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reports', activeOrgId, engagementId] }),
  });

  if (eng.isLoading) return <div className="empty">Loading…</div>;
  if (!eng.data) return <div className="empty">Engagement not found.</div>;
  const content = activeId ? report.data?.report.content : undefined;
  const selLabel =
    sel.kind === 'template' ? sel.name : REPORT_AUDIENCES.find((a) => a.key === sel.key)?.label;

  return (
    <div className="page">
      <EngagementContextBar engagementName={eng.data.name} auth={auth.data ?? null} activeTab="report" engagementId={engagementId} />
      <div className="page-h">
        <h1>Report studio</h1>
        <p>
          Evidence‑bound reports from real run output — every perspective is compiled to NIST SP
          800‑115; custom formats are built in Settings → Report Templates.
        </p>
      </div>

      <div className="rc-studio">
        {/* Audience + custom-template rail */}
        <aside className="rc-rrail">
          {REPORT_AUDIENCES.map((a) => (
            <button
              key={a.key}
              className={sel.kind === 'audience' && sel.key === a.key ? 'rc-rtab rc-rtab--sel' : 'rc-rtab'}
              onClick={() => setSel({ kind: 'audience', key: a.key })}
              type="button"
            >
              <div className="rc-rtab__label">{a.label}</div>
              <div className="rc-rtab__blurb">{a.blurb}</div>
            </button>
          ))}
          {(templates.data ?? []).map((t) => (
            <button
              key={t.id}
              className={sel.kind === 'template' && sel.id === t.id ? 'rc-rtab rc-rtab--sel' : 'rc-rtab'}
              onClick={() => setSel({ kind: 'template', id: t.id, name: t.name })}
              type="button"
            >
              <div className="rc-rtab__label">{t.name}</div>
              <div className="rc-rtab__blurb">Custom · {t.authority ?? `${t.sections.length} sections`}</div>
            </button>
          ))}
          <div className="rc-rexport">
            {canGenerate && (
              <Button variant="primary" size="sm" onClick={() => generate.mutate()} disabled={generate.isPending}>
                {generate.isPending ? 'Generating…' : content ? 'Regenerate draft' : 'Generate draft'}
              </Button>
            )}
            {content && (
              <Button size="sm" onClick={() => window.print()}>
                Export branded PDF
              </Button>
            )}
            {generate.isError && <div className="auth-err">{(generate.error as Error).message}</div>}
          </div>
        </aside>

        {/* Paper */}
        <div>
          {!content ? (
            <EmptyState
              title={`No ${selLabel} report yet`}
              action={
                canGenerate && (
                  <Button variant="primary" onClick={() => generate.mutate()} disabled={generate.isPending}>
                    {generate.isPending ? 'Generating…' : 'Generate draft'}
                  </Button>
                )
              }
            >
              Generate this report from the engagement's collected evidence. Every claim is compiled
              from the NIST SP 800‑115 evidence recorded during the run — system details, exploitation
              steps, proof‑of‑concept, and a risk impact assessment.
            </EmptyState>
          ) : (
            <ReportPaper content={content} />
          )}
        </div>
      </div>
    </div>
  );
}

function ReportPaper({ content }: { content: ReportContent }) {
  // Defensive against reports generated before the NIST-evidence fields existed.
  const counts = content.severity_counts ?? {};
  const gaps = content.evidence_gaps ?? [];
  const findings = content.findings ?? [];
  return (
    <div className="rc-stat report-paper" style={{ maxWidth: 860, margin: '0 auto', padding: 34 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ fontFamily: 'var(--mono)', fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--accent)', fontWeight: 600 }}>
          {content.standard ?? 'Security Assessment Report'}
        </div>
        {content.nist_bound && <StatusPill tone="success">NIST SP 800‑115</StatusPill>}
      </div>
      <h1 style={{ fontSize: 24, letterSpacing: '-0.02em', margin: '8px 0 0' }}>{content.title}</h1>
      <div style={{ color: 'var(--muted)', fontSize: 12.5, marginTop: 6, fontFamily: 'var(--mono)' }}>
        Generated {new Date(content.generated_at).toLocaleString()}
      </div>
      <div style={{ height: 1, background: 'var(--border)', margin: '20px 0' }} />

      {/* Prove-before-report: surface any claim that outran its evidence. */}
      {gaps.length > 0 && (
        <div className="rc-insight" style={{ borderColor: 'color-mix(in srgb, var(--warning) 40%, transparent)', background: 'color-mix(in srgb, var(--warning) 8%, transparent)', marginBottom: 16 }}>
          <strong style={{ color: 'var(--warning)' }}>Evidence review:</strong> {gaps.length} finding
          {gaps.length > 1 ? 's are' : ' is'} reported at reduced confidence pending
          complete evidence (per NIST SP 800‑115). Each is flagged inline below.
        </div>
      )}

      <h3 style={{ fontSize: 15, margin: '0 0 10px' }}>Severity roll‑up</h3>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
        <SeverityBar counts={counts} />
        {SEV_ORDER.map((s) => (
          <span key={s} style={{ fontSize: 12.5, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <SeverityChip level={s} /> {counts[s] ?? 0}
          </span>
        ))}
      </div>

      {content.sections.map((sec) => (
        <div key={sec.key}>
          <h3 style={{ fontSize: 15, margin: '22px 0 10px' }}>{sec.title}</h3>
          {sec.key === 'findings' || sec.key === 'safeguard_findings' ? (
            <div style={{ display: 'grid', gap: 12 }}>
              {findings.length === 0 ? (
                <p style={{ fontSize: 13, color: 'var(--muted)' }}>No findings recorded for this engagement.</p>
              ) : (
                findings.map((f, i) => (
                  <div
                    key={i}
                    style={{
                      border: '1px solid var(--border)',
                      borderLeft: `3px solid ${f.validation?.supported === false ? 'var(--warning)' : 'var(--border)'}`,
                      borderRadius: 10,
                      padding: 16,
                    }}
                  >
                    {f.block ? <MiniMarkdown text={f.block} /> : <LegacyFinding f={f} />}
                  </div>
                ))
              )}
            </div>
          ) : (
            <p style={{ fontSize: 13.5, color: 'var(--text-2)', lineHeight: 1.65, margin: 0, whiteSpace: 'pre-wrap' }}>
              {sec.body}
            </p>
          )}
        </div>
      ))}
      <div style={{ marginTop: 24, paddingTop: 14, borderTop: '1px solid var(--border)', fontSize: 11, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
        Authorized testing only · findings compiled from collected evidence · {content.nist_bound ? 'NIST SP 800‑115 bound' : 'audience view'}
      </div>
    </div>
  );
}

/** Render a finding from a report generated before the NIST evidence block existed. */
function LegacyFinding({
  f,
}: {
  f: { title: string; severity: SeverityLevel; target: string | null; cve: string | null; status: string; evidence: Record<string, unknown> };
}) {
  const ev = f.evidence ?? {};
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <SeverityChip level={f.severity} />
        <b style={{ fontSize: 13.5 }}>{f.title}</b>
        <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)' }}>{f.status}</span>
      </div>
      <div style={{ fontFamily: 'var(--mono)', fontSize: 11.5, color: 'var(--muted)' }}>
        {f.target ?? '—'}
        {f.cve ? ` · ${f.cve}` : ''}
      </div>
      {Object.keys(ev).length > 0 && (
        <pre style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-2)', background: 'var(--surface-2)', borderRadius: 6, padding: '8px 10px', overflowX: 'auto', whiteSpace: 'pre-wrap' }}>
          {JSON.stringify(ev, null, 2)}
        </pre>
      )}
    </div>
  );
}
