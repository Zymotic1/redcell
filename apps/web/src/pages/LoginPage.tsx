import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@redcell/design-system';
import { supabase } from '../lib/supabase.ts';
import { deployment } from '../lib/config.ts';
import { BrandMark } from '../components/BrandMark.tsx';

export function LoginPage() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    nav({ to: '/' });
  }

  return (
    <div className="auth-wrap rc-root">
      <form className="auth-card" onSubmit={onSubmit}>
        <div style={{ marginBottom: 20 }}>
          <BrandMark />
        </div>
        <h1>Log in</h1>
        <p className="sub">Access your engagements and runs.</p>
        {error && <div className="auth-err">{error}</div>}
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button variant="primary" className="w-full" type="submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Log in'}
        </Button>
        {deployment.features.publicSignup && (
          <p className="auth-alt">
            No account? <Link to="/signup">Create your firm</Link>
          </p>
        )}
      </form>
    </div>
  );
}
