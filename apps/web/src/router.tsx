import { useEffect } from 'react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  useNavigate,
  useLocation,
} from '@tanstack/react-router';
import { useAuth } from './auth/AuthProvider.tsx';
import { deployment } from './lib/config.ts';
import { AppShell } from './app/AppShell.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { SignupPage } from './pages/SignupPage.tsx';
import { OnboardingPage } from './pages/OnboardingPage.tsx';
import { PortfolioDashboard } from './pages/PortfolioDashboard.tsx';
import { ClientsPage } from './pages/ClientsPage.tsx';
import { EngagementsPage } from './pages/EngagementsPage.tsx';
import { EngagementOverview } from './pages/EngagementOverview.tsx';
import { ScopeAuthPage } from './pages/ScopeAuthPage.tsx';
import { RunsPage } from './pages/RunsPage.tsx';
import { RunWorkspacePage } from './pages/RunWorkspacePage.tsx';
import { ReportPage } from './pages/ReportPage.tsx';
import { SessionsPage } from './pages/SessionsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { FindingsLibraryPage } from './pages/FindingsLibraryPage.tsx';
import { FindingsBoardPage } from './pages/FindingsBoardPage.tsx';
import { ActivityPage } from './pages/ActivityPage.tsx';
import { TeamPage } from './pages/TeamPage.tsx';
import { NewEngagementPage } from './pages/NewEngagementPage.tsx';
import { EngagementSettingsPage } from './pages/EngagementSettingsPage.tsx';

function Loading() {
  return <div className="center-load rc-root">Loading…</div>;
}

const rootRoute = createRootRoute({ component: () => <Outlet /> });

/**
 * Auth middleware (client side). Decides, per navigation, what a visitor may see:
 *   - unauth at `/`  → marketing landing (SaaS) or redirect to /login (self-host)
 *   - unauth deeper  → redirect to /login
 *   - authed, no org → redirect to /onboarding (tenant provisioning)
 *   - authed + org   → the AppShell (which renders the matched child route)
 * The server enforces the same boundary via RLS — this is UX, not the security line.
 */
function AppLayout() {
  const { loading, membershipsReady, session, memberships } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const atRoot = loc.pathname === '/';

  useEffect(() => {
    if (loading) return;
    if (!session) {
      if (!(atRoot && deployment.features.marketingLanding)) nav({ to: '/login' });
      return;
    }
    // Only redirect to onboarding once we KNOW the user has no org (not mid-load).
    if (membershipsReady && memberships.length === 0) nav({ to: '/onboarding' });
  }, [loading, membershipsReady, session, memberships, atRoot, nav]);

  if (loading) return <Loading />;
  if (!session) {
    return atRoot && deployment.features.marketingLanding ? <LandingPage /> : <Loading />;
  }
  // Session present but memberships still loading — wait, don't flash onboarding.
  if (!membershipsReady || memberships.length === 0) return <Loading />;
  return <AppShell />;
}

const appLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/',
  component: PortfolioDashboard,
});
const clientsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/clients',
  component: ClientsPage,
});
const engagementsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements',
  component: EngagementsPage,
});
const newEngagementRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/new',
  component: NewEngagementPage,
});
const engagementDetailRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId',
  component: EngagementOverview,
});
const engagementScopeRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/scope',
  component: ScopeAuthPage,
});
const engagementRunsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/runs',
  component: RunsPage,
});
const engagementRunWorkspaceRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/runs/$runId',
  component: RunWorkspacePage,
});
const engagementReportRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/report',
  component: ReportPage,
});
const engagementSessionsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/sessions',
  component: SessionsPage,
});
const engagementFindingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/findings',
  component: FindingsBoardPage,
});
const engagementTeamRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/team',
  component: TeamPage,
});
const engagementActivityRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/activity',
  component: ActivityPage,
});
const engagementSettingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/engagements/$engagementId/settings',
  component: EngagementSettingsPage,
});
const findingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/findings',
  component: FindingsLibraryPage,
});
const settingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: '/settings',
  component: SettingsPage,
});

// Standalone (outside the shell) auth/onboarding routes.
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  component: LoginPage,
});
const signupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/signup',
  component: SignupPage,
});

function GuardedOnboarding() {
  const { loading, session } = useAuth();
  const nav = useNavigate();
  useEffect(() => {
    if (!loading && !session) nav({ to: '/login' });
  }, [loading, session, nav]);
  if (loading || !session) return <Loading />;
  return <OnboardingPage />;
}
const onboardingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/onboarding',
  component: GuardedOnboarding,
});

const routeTree = rootRoute.addChildren([
  appLayoutRoute.addChildren([
    indexRoute,
    clientsRoute,
    engagementsRoute,
    newEngagementRoute,
    engagementDetailRoute,
    engagementScopeRoute,
    engagementRunsRoute,
    engagementRunWorkspaceRoute,
    engagementReportRoute,
    engagementSessionsRoute,
    engagementFindingsRoute,
    engagementTeamRoute,
    engagementActivityRoute,
    engagementSettingsRoute,
    findingsRoute,
    settingsRoute,
  ]),
  loginRoute,
  signupRoute,
  onboardingRoute,
]);

export const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
