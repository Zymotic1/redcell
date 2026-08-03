import { supabase } from './supabase.ts';

export interface AuditEvent {
  id: string;
  action: string;
  decision: string | null;
  actor: string | null;
  subject: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

/**
 * Engagement audit trail (Activity tab). `audit_events` is tenant-readable under RLS,
 * so the browser reads it directly, scoped to the engagement, newest first.
 */
export async function listEngagementActivity(engagementId: string): Promise<AuditEvent[]> {
  const { data, error } = await supabase
    .from('audit_events')
    .select('id, action, decision, actor, subject, meta, created_at')
    .eq('engagement_id', engagementId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw error;
  return (data ?? []) as AuditEvent[];
}
