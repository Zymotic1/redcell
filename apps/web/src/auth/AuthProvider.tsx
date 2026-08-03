import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.ts';

export interface Membership {
  org_id: string;
  role: string;
  org_name: string;
  org_slug: string;
}

interface AuthState {
  loading: boolean;
  /** True once memberships have finished loading for the current session (guards the
   * onboarding redirect — an empty list mid-load must NOT be treated as "no org"). */
  membershipsReady: boolean;
  session: Session | null;
  user: User | null;
  /** Orgs the user belongs to (tenant context). Empty ⇒ needs onboarding. */
  memberships: Membership[];
  activeOrgId: string | null;
  setActiveOrgId: (id: string) => void;
  refreshMemberships: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [membershipsReady, setMembershipsReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);

  async function loadMemberships(userId: string | undefined) {
    if (!userId) {
      setMemberships([]);
      return;
    }
    // RLS scopes this to the caller; join org for display.
    const { data, error } = await supabase
      .from('memberships')
      .select('org_id, role, organizations(name, slug)')
      .order('created_at', { ascending: true });
    if (error) {
      setMemberships([]);
      return;
    }
    const rows: Membership[] = (data ?? []).map((m: Record<string, unknown>) => {
      const org = (m.organizations ?? {}) as { name?: string; slug?: string };
      return {
        org_id: m.org_id as string,
        role: m.role as string,
        org_name: org.name ?? 'Organization',
        org_slug: org.slug ?? '',
      };
    });
    setMemberships(rows);
    setActiveOrgId((cur) => cur ?? rows[0]?.org_id ?? null);
  }

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setMembershipsReady(false);
      await loadMemberships(data.session?.user?.id);
      setMembershipsReady(true);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, next) => {
      setSession(next);
      // Memberships are stale until reloaded for this user — gate the onboarding redirect.
      setMembershipsReady(false);
      await loadMemberships(next?.user?.id);
      setMembershipsReady(true);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      loading,
      membershipsReady,
      session,
      user: session?.user ?? null,
      memberships,
      activeOrgId,
      setActiveOrgId,
      refreshMemberships: () => loadMemberships(session?.user?.id),
      signOut: async () => {
        await supabase.auth.signOut();
        setMemberships([]);
        setActiveOrgId(null);
      },
    }),
    [loading, membershipsReady, session, memberships, activeOrgId],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}
