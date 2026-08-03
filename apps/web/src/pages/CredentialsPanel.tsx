import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import {
  listCredentials,
  addCredential,
  deleteCredential,
  CRED_METHODS,
  type Credential,
} from '../lib/credentials.ts';

/**
 * Credentials for authenticated scans (Phase C2). Stored in the vault — the secret is
 * AES-encrypted server-side, never returned to the browser, and masked in logs. The agents
 * use these for authenticated testing; they are never shown a plaintext secret.
 */
export function CredentialsPanel({
  orgId,
  engagementId,
  canEdit,
}: {
  orgId: string;
  engagementId: string;
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  const creds = useQuery({
    queryKey: ['credentials', orgId, engagementId],
    queryFn: () => listCredentials(orgId, engagementId),
    enabled: !!orgId,
    select: (r) => r.credentials,
  });

  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [method, setMethod] = useState('form');
  const [appliesTo, setAppliesTo] = useState('');
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [scope, setScope] = useState<'engagement' | 'shared'>('engagement');

  const add = useMutation({
    mutationFn: () =>
      addCredential(orgId, engagementId, { name: name.trim(), method, applies_to: appliesTo.trim(), scope, username: username.trim(), secret }),
    onSuccess: () => {
      setName(''); setAppliesTo(''); setUsername(''); setSecret(''); setAdding(false);
      qc.invalidateQueries({ queryKey: ['credentials', orgId, engagementId] });
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => deleteCredential(orgId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['credentials', orgId, engagementId] }),
  });

  return (
    <div className="rc-stat" style={{ marginTop: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
        <div>
          <h3 style={{ margin: 0, color: 'var(--head)', fontSize: 15 }}>Credentials for authenticated scans</h3>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 12.5 }}>
            Stored in the vault · encrypted at rest · never shown to agents in plaintext · masked in logs.
          </p>
        </div>
        <span style={{ flex: 1 }} />
        {canEdit && !adding && (
          <Button size="sm" onClick={() => setAdding(true)}>Add credential</Button>
        )}
      </div>

      {(creds.data ?? []).length > 0 && (
        <div className="rc-table-wrap" style={{ marginBottom: adding ? 14 : 0 }}>
          <table className="rc-table">
            <thead>
              <tr><th>Name</th><th>Method</th><th>Applies to</th><th>Scope</th><th>Identity</th><th>Secret</th><th></th></tr>
            </thead>
            <tbody>
              {(creds.data ?? []).map((c: Credential) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600, color: 'var(--head)' }}>{c.name}</td>
                  <td className="rc-mono">{c.method}</td>
                  <td className="rc-mono">{c.applies_to ?? '—'}</td>
                  <td>{c.scope === 'shared' ? 'Shared (firm)' : 'Engagement'}</td>
                  <td className="rc-mono">{c.username ?? '—'}</td>
                  <td className="rc-mono" style={{ color: 'var(--muted)' }}>{c.secret}</td>
                  <td style={{ textAlign: 'right' }}>
                    {canEdit && (
                      <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => del.mutate(c.id)} aria-label={`delete ${c.name}`}>×</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(creds.data ?? []).length === 0 && !adding && (
        <div style={{ color: 'var(--muted)', fontSize: 12.5, padding: '6px 0' }}>No stored credentials.</div>
      )}

      {adding && (
        <form
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, borderTop: '1px solid var(--border-soft)', paddingTop: 14 }}
          onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}
        >
          <Field label="Name"><input className="orgswitch" value={name} onChange={(e) => setName(e.target.value)} placeholder="App — standard user" /></Field>
          <Field label="Auth method">
            <select className="orgswitch" value={method} onChange={(e) => setMethod(e.target.value)}>
              {CRED_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Applies to (target)"><input className="orgswitch" style={{ fontFamily: 'var(--mono)' }} value={appliesTo} onChange={(e) => setAppliesTo(e.target.value)} placeholder="app.example.com" /></Field>
          <Field label="Scope">
            <select className="orgswitch" value={scope} onChange={(e) => setScope(e.target.value as 'engagement' | 'shared')}>
              <option value="engagement">Engagement only</option>
              <option value="shared">Shared (firm)</option>
            </select>
          </Field>
          <Field label="Username / identity"><input className="orgswitch" value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field label="Secret (stored encrypted)"><input className="orgswitch" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>
          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8 }}>
            <Button variant="primary" size="sm" type="submit" disabled={add.isPending}>{add.isPending ? 'Saving…' : 'Save to vault'}</Button>
            <Button size="sm" type="button" onClick={() => setAdding(false)}>Cancel</Button>
            {add.isError && <span className="auth-err">{(add.error as Error).message}</span>}
          </div>
        </form>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 5, fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
      {label}
      {children}
    </label>
  );
}
