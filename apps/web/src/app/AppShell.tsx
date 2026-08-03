import { Link, Outlet, useLocation } from '@tanstack/react-router';
import { Button } from '@redcell/design-system';
import { useAuth } from '../auth/AuthProvider.tsx';
import { BrandMark } from '../components/BrandMark.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';

const NAV = [
  { to: '/', label: 'Portfolio', exact: true },
  { to: '/clients', label: 'Clients' },
  { to: '/engagements', label: 'Engagements' },
  { to: '/findings', label: 'Findings Library' },
];

const ADMIN_NAV = [{ to: '/settings', label: 'Settings' }];

export function AppShell() {
  const { user, memberships, activeOrgId, setActiveOrgId, signOut } = useAuth();
  const loc = useLocation();

  const isActive = (to: string, exact?: boolean) =>
    exact ? loc.pathname === to : loc.pathname === to || loc.pathname.startsWith(to + '/');

  const initials = (user?.email ?? '?').slice(0, 2).toUpperCase();

  return (
    <div className="app rc-root">
      <aside className="side">
        <div className="brand">
          <BrandMark />
        </div>
        <div className="navsec">Workspace</div>
        <nav className="nav">
          {NAV.map((n) => {
            const active = isActive(n.to, n.exact);
            return (
              <Link
                key={n.to}
                to={n.to}
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="navsec">Firm</div>
        <nav className="nav">
          {ADMIN_NAV.map((n) => (
            <Link key={n.to} to={n.to} className={isActive(n.to) ? 'active' : ''}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="foot">
          <div className="avatar">{initials}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {user?.email}
            </div>
            <button
              onClick={() => signOut()}
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--muted)',
                fontSize: 11,
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <div className="topbar">
          {memberships.length > 1 ? (
            <select
              className="orgswitch"
              value={activeOrgId ?? ''}
              onChange={(e) => setActiveOrgId(e.target.value)}
              aria-label="Switch organization"
            >
              {memberships.map((m) => (
                <option key={m.org_id} value={m.org_id}>
                  {m.org_name}
                </option>
              ))}
            </select>
          ) : (
            <span style={{ fontWeight: 600, fontSize: 14 }}>
              {memberships[0]?.org_name ?? 'Organization'}
            </span>
          )}
          <span style={{ flex: 1 }} />
          <ThemeToggle />
          <Link to="/engagements">
            <Button variant="primary" size="sm">
              New engagement
            </Button>
          </Link>
        </div>
        <div className="content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
