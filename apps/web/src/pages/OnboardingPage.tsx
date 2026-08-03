import { useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Button } from '@redcell/design-system';
import { supabase } from '../lib/supabase.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { BrandMark } from '../components/BrandMark.tsx';

/** Tenant provisioning: creates the org + owner membership via the bootstrap_org RPC. */
export function OnboardingPage() {
  const nav = useNavigate();
  const { refreshMemberships, setActiveOrgId } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc('bootstrap_org', { org_name: name });
    if (error) {
      setBusy(false);
      setError(error.message);
      return;
    }
    await refreshMemberships();
    if (typeof data === 'string') setActiveOrgId(data);
    setBusy(false);
    nav({ to: '/' });
  }

  return (
    <div className="auth-wrap rc-root">
      <form className="auth-card" onSubmit={onSubmit}>
        <div style={{ marginBottom: 20 }}>
          <BrandMark />
        </div>
        <h1>Name your firm</h1>
        <p className="sub">This is your tenant — clients and engagements live inside it.</p>
        {error && <div className="auth-err">{error}</div>}
        <div className="field">
          <label htmlFor="org">Firm name</label>
          <input
            id="org"
            type="text"
            required
            placeholder="Acme Security"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <Button variant="primary" className="w-full" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create firm'}
        </Button>
      </form>
    </div>
  );
}
