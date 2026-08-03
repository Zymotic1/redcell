import { Link, useNavigate } from '@tanstack/react-router';
import { Button } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { deployment } from '../lib/config.ts';
import { BrandMark } from '../components/BrandMark.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

/**
 * Public marketing landing (SaaS). Self-hosted installs with marketingLanding
 * off never render this — they redirect straight to /login (see router).
 */
export function LandingPage() {
  const { session } = useAuth();
  const nav = useNavigate();

  return (
    <div className="landing rc-root">
      <nav className="landing-nav">
        <BrandMark />
        <span className="sp" />
        <ThemeToggle />
        {session ? (
          <Button variant="primary" onClick={() => nav({ to: '/' })}>
            Open console
          </Button>
        ) : (
          <>
            <Link to="/login">
              <Button>Log in</Button>
            </Link>
            {deployment.features.publicSignup && (
              <Link to="/signup">
                <Button variant="primary">Start free</Button>
              </Link>
            )}
          </>
        )}
      </nav>

      <header className="hero">
        <div className="eyebrow">Agentic offensive security</div>
        <h1>Autonomous pentest agents, governed like a regulated engagement.</h1>
        <p>
          RedCell runs AI agents against your <strong>authorized</strong> targets inside a hardened
          sandbox — every action checked against a signed scope, every finding evidence-backed, every
          report compliance-shaped. Multi-tenant SaaS or self-hosted in your own environment.
        </p>
        <div className="cta">
          {deployment.features.publicSignup && (
            <Link to="/signup">
              <Button variant="primary">Start free</Button>
            </Link>
          )}
          <Link to="/login">
            <Button>Log in</Button>
          </Link>
        </div>
      </header>

      <section className="features">
        <div className="feature">
          <h3>Scope is physics, not policy</h3>
          <p>
            Runs are gated by a valid, signed authorization and a defined scope — enforced in the API
            and at the sandbox network layer, so out-of-scope traffic can't leave.
          </p>
        </div>
        <div className="feature">
          <h3>Engagement-first workspace</h3>
          <p>
            Organize around clients and engagements — not chats. Runs, findings, and branded reports
            live inside the engagement that authorized them.
          </p>
        </div>
        <div className="feature">
          <h3>Yours to host</h3>
          <p>
            Run it as our managed SaaS or deploy the whole stack in your own VPC or air-gapped
            network with private models. Same product, your boundary.
          </p>
        </div>
      </section>

      <footer className="landing-foot">
        <BrandMark small />
        <span className="sp" style={{ flex: 1 }} />
        <span>Authorized testing only · {new Date().getFullYear()}</span>
      </footer>
    </div>
  );
}
