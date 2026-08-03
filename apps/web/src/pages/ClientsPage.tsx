import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { createClient, listClients } from '../lib/queries.ts';
import { EmptyState } from '../components/EmptyState.tsx';

export function ClientsPage() {
  const { activeOrgId } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [adding, setAdding] = useState(false);

  const { data: clients, isLoading } = useQuery({
    queryKey: ['clients', activeOrgId],
    queryFn: () => listClients(activeOrgId!),
    enabled: !!activeOrgId,
  });

  const create = useMutation({
    mutationFn: () => createClient(activeOrgId!, name.trim(), industry.trim() || undefined),
    onSuccess: () => {
      setName('');
      setIndustry('');
      setAdding(false);
      qc.invalidateQueries({ queryKey: ['clients', activeOrgId] });
      qc.invalidateQueries({ queryKey: ['counts', activeOrgId] });
    },
  });

  return (
    <div className="page">
      <div className="page-h" style={{ display: 'flex', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <h1>Clients</h1>
          <p>Companies your firm tests for.</p>
        </div>
        {!adding && <Button variant="primary" onClick={() => setAdding(true)}>Add client</Button>}
      </div>

      {adding && (
        <form
          className="rc-stat"
          style={{ marginBottom: 18, display: 'grid', gap: 12 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create.mutate();
          }}
        >
          <div className="field">
            <label htmlFor="client-name">Client name</label>
            <input
              id="client-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="client-industry">Industry (optional)</label>
            <input
              id="client-industry"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            />
          </div>
          {create.isError && (
            <div className="auth-err">{(create.error as Error).message}</div>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" type="submit" disabled={create.isPending}>
              {create.isPending ? 'Saving…' : 'Save client'}
            </Button>
            <Button type="button" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="empty">Loading…</div>
      ) : (clients?.length ?? 0) === 0 ? (
        <EmptyState
          title="No clients yet"
          action={
            !adding && (
              <Button variant="primary" onClick={() => setAdding(true)}>
                Add your first client
              </Button>
            )
          }
        >
          Add the company you're engaged to test. Engagements are created under a client.
        </EmptyState>
      ) : (
        <div className="rc-stat" style={{ padding: 0 }}>
          {clients!.map((c) => (
            <div
              key={c.id}
              style={{
                display: 'flex',
                gap: 12,
                padding: '13px 16px',
                borderTop: '1px solid var(--border-soft)',
              }}
            >
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{c.name}</div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {c.industry ?? 'Industry not set'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
