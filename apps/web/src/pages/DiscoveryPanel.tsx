import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { discoverHosts, type DiscoveredHost } from '../lib/discovery.ts';
import { addScopeTarget } from '../lib/queries.ts';

/**
 * Network discovery (prototype "discovery" flow): scan a range for active machines,
 * then select which to include in the engagement scope. The backend runs the scan;
 * only the hosts the operator checks are added to scope.
 */
export function DiscoveryPanel({
  orgId,
  engagementId,
  onChange,
}: {
  orgId: string;
  engagementId: string;
  onChange: () => void;
}) {
  const qc = useQueryClient();
  const [cidr, setCidr] = useState('10.88.12.224/29');
  const [hosts, setHosts] = useState<DiscoveredHost[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const scan = useMutation({
    mutationFn: () => discoverHosts(orgId, engagementId, cidr.trim()),
    onSuccess: (r) => {
      setHosts(r.hosts);
      setSelected(new Set());
    },
  });

  const add = useMutation({
    mutationFn: async () => {
      for (const ip of selected) {
        await addScopeTarget(orgId, engagementId, { kind: 'host', value: ip, in_scope: true });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['scope', engagementId] });
      setSelected(new Set());
      onChange();
    },
  });

  const toggle = (ip: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(ip) ? n.delete(ip) : n.add(ip);
      return n;
    });

  return (
    <div className="rc-stat" style={{ marginTop: 18, display: 'grid', gap: 12 }}>
      <div>
        <h3 style={{ margin: '0 0 4px', color: 'var(--head)', fontSize: 15 }}>Network discovery</h3>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5 }}>
          Scan a range for active machines, then select which to include in scope. Only checked hosts
          are added — everything else stays out of scope.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className="orgswitch"
          style={{ fontFamily: 'var(--mono)', maxWidth: 220 }}
          value={cidr}
          onChange={(e) => setCidr(e.target.value)}
          aria-label="discovery range (CIDR)"
          placeholder="10.88.12.224/29"
        />
        <Button size="sm" onClick={() => scan.mutate()} disabled={scan.isPending}>
          {scan.isPending ? 'Scanning…' : 'Discover hosts'}
        </Button>
      </div>
      {scan.isPending && (
        <div style={{ display: 'grid', gap: 6 }} aria-live="polite">
          <div
            className="rc-progressbar rc-progressbar--indeterminate"
            role="progressbar"
            aria-label={`Scanning ${cidr.trim()} for live hosts`}
          >
            <i />
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
            Scanning {cidr.trim()} — probing hosts and common service ports…
          </div>
        </div>
      )}
      {scan.isError && <div className="auth-err">{(scan.error as Error).message}</div>}

      {hosts && (
        <div style={{ display: 'grid', gap: 6 }}>
          {hosts.length === 0 && (
            <div style={{ color: 'var(--muted)', fontSize: 12.5 }}>No live hosts found in range.</div>
          )}
          {hosts.map((h) => (
            <label
              key={h.ip}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 10px',
                border: '1px solid var(--border-soft)',
                borderRadius: 8,
                fontFamily: 'var(--mono)',
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={selected.has(h.ip)}
                onChange={() => toggle(h.ip)}
                aria-label={`include ${h.ip}`}
              />
              <span style={{ fontWeight: 600, minWidth: 110 }}>{h.ip}</span>
              <span style={{ color: 'var(--muted)', flex: 1 }}>
                {h.services.length
                  ? h.services.map((s) => `${s.port}/${s.service ?? '?'}`).join('  ')
                  : '(no common ports)'}
              </span>
            </label>
          ))}
          {hosts.length > 0 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
              <Button
                variant="primary"
                size="sm"
                onClick={() => add.mutate()}
                disabled={selected.size === 0 || add.isPending}
              >
                {add.isPending ? 'Adding…' : `Add ${selected.size} selected to scope`}
              </Button>
              {add.isError && <span className="auth-err">{(add.error as Error).message}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
