import { useState } from 'react';
import { deployment } from '../lib/config.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { LlmSettingsPanel } from './LlmSettingsPanel.tsx';
import { ComplianceSettingsPanel } from './ComplianceSettingsPanel.tsx';
import { AgentEnginesPanel } from './settings/AgentEnginesPanel.tsx';
import { AutonomyPanel } from './settings/AutonomyPanel.tsx';
import { MembersPanel } from './settings/MembersPanel.tsx';
import { BrandingPanel } from './settings/BrandingPanel.tsx';
import { ReportTemplatesPanel } from './settings/ReportTemplatesPanel.tsx';

type PanelKey =
  | 'router'
  | 'engines'
  | 'autonomy'
  | 'members'
  | 'compliance'
  | 'templates'
  | 'deployment'
  | 'branding';

const NAV: { key: PanelKey; label: string }[] = [
  { key: 'router', label: 'Providers & Router' },
  { key: 'engines', label: 'Agent Engines' },
  { key: 'autonomy', label: 'Autonomy & HITL' },
  { key: 'members', label: 'Members & Roles' },
  { key: 'compliance', label: 'Compliance Library' },
  { key: 'templates', label: 'Report Templates' },
  { key: 'deployment', label: 'Deployment' },
  { key: 'branding', label: 'Branding' },
];

export function SettingsPage() {
  const [panel, setPanel] = useState<PanelKey>('router');
  return (
    <div className="page">
      <div className="page-h">
        <h1>Global Settings</h1>
        <p>Firm-wide configuration — applies as the default to every engagement.</p>
      </div>
      <div className="rc-setwrap">
        <nav className="rc-setnav">
          {NAV.map((n) => (
            <button
              key={n.key}
              type="button"
              className={panel === n.key ? 'rc-setnav__item rc-setnav__item--sel' : 'rc-setnav__item'}
              onClick={() => setPanel(n.key)}
            >
              {n.label}
            </button>
          ))}
        </nav>
        <div className="rc-stat" style={{ minHeight: 300 }}>
          {panel === 'router' && <LlmSettingsPanel />}
          {panel === 'engines' && <AgentEnginesPanel />}
          {panel === 'autonomy' && <AutonomyPanel />}
          {panel === 'members' && <MembersPanel />}
          {panel === 'compliance' && <ComplianceSettingsPanel />}
          {panel === 'templates' && <ReportTemplatesPanel />}
          {panel === 'deployment' && <DeploymentPanel />}
          {panel === 'branding' && <BrandingPanel />}
        </div>
      </div>
    </div>
  );
}

function DeploymentPanel() {
  const { memberships, activeOrgId } = useAuth();
  const org = memberships.find((m) => m.org_id === activeOrgId);
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: 17, color: 'var(--head)' }}>Deployment</h2>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
          The same app runs as managed multi-tenant SaaS or fully self-hosted / air-gapped.
        </p>
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        <Row k="Organization" v={org?.org_name ?? '—'} />
        <Row k="Your role" v={org?.role ?? '—'} />
        <Row k="Deployment mode" v={deployment.mode} />
        <Row k="Billing" v={deployment.features.billing ? 'enabled' : 'disabled'} />
        <Row k="Air-gapped" v={deployment.features.airGapped ? 'yes' : 'no'} />
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderTop: '1px solid var(--border-soft)' }}>
      <span style={{ color: 'var(--muted)' }}>{k}</span>
      <span style={{ fontWeight: 600, fontFamily: 'var(--mono)' }}>{v}</span>
    </div>
  );
}
