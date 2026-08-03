import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Button, StatusPill, ENGAGEMENT_STATUS_TONE, type PillTone } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { createEngagement, listClients, listEngagements } from '../lib/queries.ts';
import { EmptyState } from '../components/EmptyState.tsx';

export function EngagementsPage() {
  const { activeOrgId } = useAuth();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState('');

  const { data: engagements, isLoading } = useQuery({
    queryKey: ['engagements', activeOrgId],
    queryFn: () => listEngagements(activeOrgId!),
    enabled: !!activeOrgId,
  });
  const { data: clients } = useQuery({
    queryKey: ['clients', activeOrgId],
    queryFn: () => listClients(activeOrgId!),
    enabled: !!activeOrgId,
  });

  const create = useMutation({
    mutationFn: () => createEngagement(activeOrgId!, clientId, name.trim()),
    onSuccess: () => {
      setName('');
      setClientId('');
      setAdding(false);
      qc.invalidateQueries({ queryKey: ['engagements', activeOrgId] });
      qc.invalidateQueries({ queryKey: ['counts', activeOrgId] });
    },
  });

  const noClients = (clients?.length ?? 0) === 0;

  return (
    <div className="page">
      <div className="page-h" style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <h1>Engagements</h1>
          <p>Scoped, authorized pentest projects.</p>
        </div>
        <Link to="/engagements/new">
          <Button variant="primary">New engagement</Button>
        </Link>
      </div>

      {adding && (
        <form
          className="rc-stat"
          style={{ marginBottom: 18, display: 'grid', gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && clientId) create.mutate();
          }}
        >
          <div className="field">
            <label htmlFor="eng-name">Engagement name</label>
            <input
              id="eng-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="eng-client">Client</label>
            <select
              id="eng-client"
              className="orgswitch"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              required
            >
              <option value="">Select a client…</option>
              {clients?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {create.isError && <div className="auth-err">{(create.error as Error).message}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" type="submit" disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create engagement'}
            </Button>
            <Button type="button" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="empty">Loading…</div>
      ) : (engagements?.length ?? 0) === 0 ? (
        <EmptyState
          title="No engagements yet"
          action={
            noClients ? (
              <Link to="/clients">
                <Button variant="primary">Add a client first</Button>
              </Link>
            ) : (
              !adding && (
                <Button variant="primary" onClick={() => setAdding(true)}>
                  Create engagement
                </Button>
              )
            )
          }
        >
          {noClients
            ? 'You need a client before creating an engagement. Add one, then scope and authorize the test.'
            : 'Create an engagement, define its scope and signed authorization, then dispatch governed agent runs.'}
        </EmptyState>
      ) : (
        <div className="rc-stat" style={{ padding: 0 }}>
          {engagements!.map((e) => (
            <Link
              key={e.id}
              to="/engagements/$engagementId"
              params={{ engagementId: e.id }}
              style={{
                display: 'flex',
                gap: 12,
                alignItems: 'center',
                padding: '13px 16px',
                borderTop: '1px solid var(--border-soft)',
                textDecoration: 'none',
                color: 'inherit',
              }}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{e.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
                  {e.code ?? e.id.slice(0, 8)}
                </div>
              </div>
              <StatusPill tone={(ENGAGEMENT_STATUS_TONE[e.status] ?? 'muted') as PillTone}>
                {e.status}
              </StatusPill>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
