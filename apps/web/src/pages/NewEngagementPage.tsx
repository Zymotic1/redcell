import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import {
  listClients,
  createClient,
  createEngagement,
  addScopeTarget,
  signAuthorization,
  updateEngagementMeta,
  type ScopeTarget,
} from '../lib/queries.ts';
import { listOrgProfiles, assignProfile } from '../lib/compliance.ts';
import { discoverHosts, type DiscoveredHost } from '../lib/discovery.ts';

const STEPS = ['Basics', 'Scope', 'Authorization', 'Compliance', 'Engine & cadence', 'Review'];
// Assessment types (Scope & Connectivity). "Vulnerability Assessment" is detection-only —
// the engine runs no exploitation and there is no exploit HITL gate for it.
const ASSESSMENT_TYPES = [
  'Network Penetration Test',
  'Web Application',
  'Cloud Application',
  'Vulnerability Assessment',
];
const KINDS: ScopeTarget['kind'][] = ['url', 'host', 'cidr', 'domain'];

/**
 * New-Engagement wizard (prototype §New engagement). The engagement is created as a
 * draft when leaving step 1; steps 2-5 then configure it live via the existing
 * scope/authorization/compliance/cadence endpoints, so nothing is mocked — each step
 * persists real data. Step 6 reviews and opens the engagement.
 */
export function NewEngagementPage() {
  const { activeOrgId } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [step, setStep] = useState(1);
  const [engId, setEngId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Step 1
  const [clientId, setClientId] = useState('');
  const [newClient, setNewClient] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<string>(ASSESSMENT_TYPES[0] ?? '');
  const [lead, setLead] = useState('');
  const [startsOn, setStartsOn] = useState('');
  const [endsOn, setEndsOn] = useState('');
  // Step 2
  const [targets, setTargets] = useState<{ kind: ScopeTarget['kind']; value: string }[]>([]);
  const [tKind, setTKind] = useState<ScopeTarget['kind']>('url');
  const [tValue, setTValue] = useState('');
  const [discCidr, setDiscCidr] = useState('10.88.12.224/29');
  const [discovered, setDiscovered] = useState<DiscoveredHost[] | null>(null);
  const [discSel, setDiscSel] = useState<Set<string>>(new Set());
  // Step 3
  const [approver, setApprover] = useState('');
  const [email, setEmail] = useState('');
  const [evidence, setEvidence] = useState('');
  const [vFrom, setVFrom] = useState('');
  const [vTo, setVTo] = useState('');
  const [legalAck, setLegalAck] = useState(false);
  // Step 4 / 5
  const [profileId, setProfileId] = useState('');
  const [cadence, setCadence] = useState('one_off');

  const clients = useQuery({ queryKey: ['clients', activeOrgId], queryFn: () => listClients(activeOrgId!), enabled: !!activeOrgId });
  const profiles = useQuery({
    queryKey: ['org-profiles', activeOrgId],
    queryFn: () => listOrgProfiles(activeOrgId!),
    enabled: !!activeOrgId,
    select: (r) => r.profiles.filter((p) => p.is_approved),
  });

  const advancing = useMutation({
    mutationFn: async (from: number) => {
      const org = activeOrgId!;
      if (from === 1) {
        let cid = clientId;
        if (!cid && newClient.trim()) cid = (await createClient(org, newClient.trim())).id;
        if (!cid) throw new Error('Select or create a client');
        if (!name.trim()) throw new Error('Engagement name is required');
        const eng = engId
          ? (await updateEngagementMeta(engId, { type, lead, starts_on: startsOn, ends_on: endsOn }), { id: engId })
          : await createEngagement(org, cid, name.trim(), { type, lead, starts_on: startsOn, ends_on: endsOn });
        setEngId(eng.id);
      } else if (from === 2) {
        // targets are persisted as they're added; nothing to do here
      } else if (from === 3) {
        if (approver.trim() && email.trim()) {
          await signAuthorization(org, engId!, null, {
            approver_name: approver.trim(),
            approver_email: email.trim(),
            evidence_url: evidence.trim(),
            valid_from: vFrom,
            valid_to: vTo,
          });
        } else if (legalAck) {
          // No signed RoE — record the operator's explicit legal acknowledgment as the
          // authorization basis (audited server-side).
          await signAuthorization(org, engId!, null, {
            approver_name: 'Operator self-acknowledgment',
            approver_email: 'self-acknowledged',
            evidence_url: '',
            valid_from: vFrom,
            valid_to: vTo,
          });
        } else {
          throw new Error('Provide a signed authorization, or acknowledge that testing is authorized by the system owner.');
        }
      } else if (from === 4) {
        if (profileId) await assignProfile(org, engId!, profileId);
      } else if (from === 5) {
        await updateEngagementMeta(engId!, { cadence });
      }
    },
    onSuccess: () => {
      setErr(null);
      // Reflect the new/updated engagement + any new client in cached lists.
      qc.invalidateQueries({ queryKey: ['engagements', activeOrgId] });
      qc.invalidateQueries({ queryKey: ['clients', activeOrgId] });
      qc.invalidateQueries({ queryKey: ['counts', activeOrgId] });
      setStep((s) => Math.min(6, s + 1));
    },
    onError: (e) => setErr((e as Error).message),
  });

  const addTarget = useMutation({
    mutationFn: async () => {
      await addScopeTarget(activeOrgId!, engId!, { kind: tKind, value: tValue.trim(), in_scope: true });
    },
    onSuccess: () => {
      setTargets((t) => [...t, { kind: tKind, value: tValue.trim() }]);
      setTValue('');
    },
    onError: (e) => setErr((e as Error).message),
  });

  const discover = useMutation({
    mutationFn: () => discoverHosts(activeOrgId!, engId!, discCidr.trim()),
    onSuccess: (r) => {
      setDiscovered(r.hosts);
      setDiscSel(new Set());
    },
    onError: (e) => setErr((e as Error).message),
  });
  const toggleDisc = (ip: string) =>
    setDiscSel((s) => {
      const n = new Set(s);
      n.has(ip) ? n.delete(ip) : n.add(ip);
      return n;
    });
  const addDiscovered = useMutation({
    mutationFn: async () => {
      for (const ip of discSel) await addScopeTarget(activeOrgId!, engId!, { kind: 'host', value: ip, in_scope: true });
    },
    onSuccess: () => {
      setTargets((t) => [...t, ...[...discSel].map((ip) => ({ kind: 'host' as const, value: ip }))]);
      setDiscSel(new Set());
      setDiscovered(null);
    },
    onError: (e) => setErr((e as Error).message),
  });

  const back = () => {
    setErr(null);
    setStep((s) => Math.max(1, s - 1));
  };

  return (
    <div className="page">
      <div className="page-h" style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div>
          <h1>New engagement</h1>
          <p>Everything an engagement needs before a run can start — scope, authorization, compliance, engine.</p>
        </div>
        <span className="sp" style={{ flex: 1 }} />
        <Button size="sm" onClick={() => nav({ to: '/engagements' })}>Cancel</Button>
      </div>

      <div className="rc-stat">
        {/* Step rail */}
        <div className="rc-wizsteps">
          {STEPS.map((label, i) => {
            const n = i + 1;
            const cls = n === step ? 'rc-wizstep rc-wizstep--active' : n < step ? 'rc-wizstep rc-wizstep--done' : 'rc-wizstep';
            return (
              <div key={label} className={cls}>
                <span className="rc-wizstep__n">{n < step ? '✓' : n}</span>
                {label}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 18 }}>
          {step === 1 && (
            <Grid>
              <Field label="Client">
                <select className="orgswitch" value={clientId} onChange={(e) => { setClientId(e.target.value); setNewClient(''); }}>
                  <option value="">Select a client…</option>
                  {(clients.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {!clientId && (
                  <input className="orgswitch" style={{ marginTop: 6 }} placeholder="…or type a new client name" value={newClient} onChange={(e) => setNewClient(e.target.value)} />
                )}
              </Field>
              <Field label="Engagement name">
                <input className="orgswitch" value={name} onChange={(e) => setName(e.target.value)} placeholder="External Web App Pentest — Q4" />
              </Field>
              <Field label="Lead">
                <input className="orgswitch" value={lead} onChange={(e) => setLead(e.target.value)} placeholder="Engagement lead name" />
              </Field>
              <Field label="Start date">
                <input className="orgswitch" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
              </Field>
              <Field label="Target end">
                <input className="orgswitch" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
              </Field>
            </Grid>
          )}

          {step === 2 && (
            <div style={{ display: 'grid', gap: 14 }}>
              {/* Assessment type — drives engine routing and whether exploitation is offered. */}
              <Field label="Assessment type">
                <div className="chips" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {ASSESSMENT_TYPES.map((t) => (
                    <button key={t} type="button" className={t === type ? 'rc-chip rc-chip--sel' : 'rc-chip'} onClick={() => setType(t)}>
                      {t}
                    </button>
                  ))}
                </div>
                {type === 'Vulnerability Assessment' && (
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
                    Detection-only — the engine scans and reports vulnerabilities but performs no exploitation.
                  </div>
                )}
              </Field>

              {/* Auto-discover: scan a CIDR → pick live hosts. */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <label style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>Targets</label>
                  <span style={{ flex: 1 }} />
                  <input className="orgswitch" style={{ fontFamily: 'var(--mono)', maxWidth: 190 }} placeholder="10.88.12.224/29" value={discCidr} onChange={(e) => setDiscCidr(e.target.value)} aria-label="discovery CIDR" />
                  <Button size="sm" onClick={() => discCidr.trim() && discover.mutate()} disabled={discover.isPending}>
                    {discover.isPending ? 'Discovering…' : 'Auto-discover'}
                  </Button>
                </div>
                {discover.isError && <div className="auth-err">{(discover.error as Error).message}</div>}
                {discovered && (
                  <div style={{ display: 'grid', gap: 5, marginBottom: 10 }}>
                    {discovered.length === 0 ? (
                      <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>No live hosts found in range.</div>
                    ) : (
                      <>
                        {discovered.map((h) => (
                          <label key={h.ip} className="rc-mono" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, padding: '6px 8px', border: '1px solid var(--border-soft)', borderRadius: 6 }}>
                            <input type="checkbox" checked={discSel.has(h.ip)} onChange={() => toggleDisc(h.ip)} aria-label={`include ${h.ip}`} />
                            <span style={{ fontWeight: 600, minWidth: 110 }}>{h.ip}</span>
                            <span style={{ color: 'var(--muted)', flex: 1 }}>{h.services.map((s) => `${s.port}/${s.service ?? '?'}`).join('  ') || '(no common ports)'}</span>
                          </label>
                        ))}
                        <Button size="sm" onClick={() => addDiscovered.mutate()} disabled={discSel.size === 0 || addDiscovered.isPending}>
                          {addDiscovered.isPending ? 'Adding…' : `Add ${discSel.size} selected`}
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Manual target entry. */}
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <select className="orgswitch" value={tKind} onChange={(e) => setTKind(e.target.value as ScopeTarget['kind'])}>
                  {KINDS.map((k) => <option key={k} value={k}>{k.toUpperCase()}</option>)}
                </select>
                <input className="orgswitch" style={{ flex: 1, minWidth: 200, fontFamily: 'var(--mono)' }} placeholder="…or add manually: 10.88.12.226 / https://app.example.com" value={tValue} onChange={(e) => setTValue(e.target.value)} />
                <Button size="sm" onClick={() => tValue.trim() && addTarget.mutate()} disabled={addTarget.isPending || !tValue.trim()}>Add</Button>
              </div>
              <div style={{ display: 'grid', gap: 6 }}>
                {targets.length === 0 ? (
                  <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>No targets yet — auto-discover or add manually.</div>
                ) : targets.map((t, i) => (
                  <div key={i} className="rc-mono" style={{ fontSize: 12.5, display: 'flex', gap: 10, padding: '6px 0', borderTop: '1px solid var(--border-soft)' }}>
                    <span style={{ color: 'var(--success)' }}>IN</span>
                    <span style={{ color: 'var(--muted)' }}>{t.kind}</span>
                    <span>{t.value}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && (
            <Grid>
              <Field label="Approver name"><input className="orgswitch" value={approver} onChange={(e) => setApprover(e.target.value)} /></Field>
              <Field label="Approver email"><input className="orgswitch" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label="Evidence URL (signed RoE)"><input className="orgswitch" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="https://…" /></Field>
              <div />
              <Field label="Valid from"><input className="orgswitch" type="date" value={vFrom} onChange={(e) => setVFrom(e.target.value)} /></Field>
              <Field label="Valid through"><input className="orgswitch" type="date" value={vTo} onChange={(e) => setVTo(e.target.value)} /></Field>
              {/* Legal acknowledgment fallback when no signed RoE is provided. */}
              {!evidence.trim() && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <div
                    style={{
                      border: '1px solid color-mix(in srgb, var(--warning) 45%, transparent)',
                      background: 'color-mix(in srgb, var(--warning) 9%, transparent)',
                      borderRadius: 8,
                      padding: 12,
                    }}
                  >
                    <div style={{ fontSize: 12.5, color: 'var(--text-2)', marginBottom: 8 }}>
                      ⚠ <b>No signed authorization document provided.</b> Performing security testing
                      without written authorization from the system owner may be illegal. Provide a
                      signed Rules-of-Engagement above, or explicitly acknowledge authorization below.
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text)' }}>
                      <input type="checkbox" checked={legalAck} onChange={(e) => setLegalAck(e.target.checked)} />
                      I confirm these testing activities are authorized by the system owner and I accept
                      responsibility for conducting them lawfully.
                    </label>
                  </div>
                </div>
              )}
              <div style={{ gridColumn: '1 / -1', fontSize: 12, color: 'var(--muted)' }}>
                A run cannot start until a valid authorization is on file — enforced by the Authorization &amp; Scope Engine, not just this form.
              </div>
            </Grid>
          )}

          {step === 4 && (
            <div style={{ display: 'grid', gap: 12, maxWidth: 520 }}>
              <Field label="Compliance standard">
                <select className="orgswitch" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                  <option value="">None — default to NIST SP 800-115</option>
                  {(profiles.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
                The standard sets the agents' objectives, tool/HITL constraints, and the mandated report
                format. The library ships <b>PCI DSS 4.0 · HIPAA · SOC 2 Type II · ISO 27001 · NIST SP
                800-115 · PTES</b>; if none is selected the assessment and report default to
                <b> NIST SP 800-115</b>. Add or upload a <b>custom standard</b> in Settings → Compliance
                (it then appears here and instructs the agents).
              </p>
            </div>
          )}

          {step === 5 && (
            <div style={{ display: 'grid', gap: 12, maxWidth: 480 }}>
              <Field label="Testing cadence">
                <select className="orgswitch" value={cadence} onChange={(e) => setCadence(e.target.value)}>
                  <option value="one_off">One-off — a single scoped engagement</option>
                  <option value="scheduled">Scheduled — recurring runs + retest of fixes</option>
                  <option value="continuous">Continuous — always-on, auto-triggers on change</option>
                </select>
              </Field>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
                Model routing uses the firm default (per-agent router) unless overridden in the
                engagement's settings. Configure providers in Settings → Providers &amp; Router.
              </p>
            </div>
          )}

          {step === 6 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <Rev k="Client · engagement" v={`${clients.data?.find((c) => c.id === clientId)?.name || newClient || '—'} · ${name || '—'}`} />
              <Rev k="Type" v={type} />
              <Rev k="Scope" v={`${targets.length} target${targets.length === 1 ? '' : 's'}`} />
              <Rev k="Authorization" v={approver ? `Signed by ${approver}${vTo ? ` · valid to ${vTo}` : ''}` : 'Not signed yet'} />
              <Rev k="Compliance" v={profiles.data?.find((p) => p.id === profileId)?.name ?? 'None'} />
              <Rev k="Cadence" v={cadence} />
              <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--muted)' }}>
                The engagement is already saved as a draft. Opening it takes you to its overview, where
                you can dispatch the first run once authorization is signed and scope is defined.
              </div>
            </div>
          )}

          {err && <div className="auth-err" style={{ marginTop: 12 }}>{err}</div>}

          {/* Footer */}
          <div style={{ display: 'flex', gap: 8, marginTop: 20, borderTop: '1px solid var(--border-soft)', paddingTop: 16 }}>
            {step > 1 && <Button size="sm" onClick={back} disabled={advancing.isPending}>Back</Button>}
            <span style={{ flex: 1 }} />
            {step < 6 ? (
              <Button variant="primary" size="sm" onClick={() => advancing.mutate(step)} disabled={advancing.isPending}>
                {advancing.isPending ? 'Saving…' : 'Next'}
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => nav({ to: '/engagements/$engagementId', params: { engagementId: engId! } })}>
                Create &amp; open engagement
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>{children}</div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
      {label}
      {children}
    </label>
  );
}
function Rev({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 13, padding: '7px 0', borderTop: '1px solid var(--border-soft)' }}>
      <span style={{ color: 'var(--muted)' }}>{k}</span>
      <span style={{ color: 'var(--text-2)', fontWeight: 600, textAlign: 'right' }}>{v}</span>
    </div>
  );
}
