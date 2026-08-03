import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@redcell/design-system';
import { supabase } from '../lib/supabase.ts';
import { BrandMark } from '../components/BrandMark.tsx';

export function SignupPage() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (error) {
      setError(error.message);
      return;
    }
    // If email confirmation is required, there's no session yet.
    if (!data.session) {
      setNotice('Check your email to confirm your account, then log in.');
      return;
    }
    // Otherwise proceed to firm onboarding (tenant provisioning).
    nav({ to: '/onboarding' });
  }

  return (
    <div className="auth-wrap rc-root">
      <form className="auth-card" onSubmit={onSubmit}>
        <div style={{ marginBottom: 20 }}>
          <BrandMark />
        </div>
        <h1>Create your firm</h1>
        <p className="sub">Start a new RedCell organization. You'll be its owner.</p>
        {error && <div className="auth-err">{error}</div>}
        {notice && (
          <div className="auth-err" style={{ color: 'var(--success)', borderColor: 'var(--success)' }}>
            {notice}
          </div>
        )}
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
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button variant="primary" className="w-full" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </Button>
        <p className="auth-alt">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}
