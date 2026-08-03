import { gateway } from './gateway.ts';

export interface Run {
  id: string;
  engagement_id: string;
  objective: string;
  status: string;
  created_at: string;
}

export interface Finding {
  id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  status: string;
  target: string | null;
  cve: string | null;
  evidence: Record<string, unknown>;
  created_at: string;
}

export interface ActivityEvent {
  id: string;
  action: string;
  decision: string | null;
  subject: string | null;
  meta: Record<string, unknown>;
  created_at: string;
}

export function listRuns(orgId: string, engagementId: string) {
  return gateway.get<{ runs: Run[] }>(`/api/runs?orgId=${orgId}&engagementId=${engagementId}`);
}

export function dispatchRun(orgId: string, engagementId: string, objective: string) {
  return gateway.post<{ runId: string; status: string }>('/api/runs', {
    orgId,
    engagementId,
    objective,
  });
}

export function getRun(orgId: string, runId: string) {
  return gateway.get<{ run: Run; findings: Finding[]; activity: ActivityEvent[] }>(
    `/api/runs/${runId}?orgId=${orgId}`,
  );
}

export function gateRun(
  orgId: string,
  runId: string,
  decision: 'approve' | 'deny',
  grant?: string | null,
) {
  return gateway.post<{ ok: boolean }>(`/api/runs/${runId}/gate`, { orgId, decision, grant });
}

/** Delete a run and everything it produced (findings + activity). Stops a live flow first. */
export function deleteRun(orgId: string, runId: string) {
  return gateway.del<{ ok: boolean }>(`/api/runs/${runId}?orgId=${orgId}`);
}

/**
 * Pause or stop a running run: stops the engine flow and force-terminates its sandbox
 * containers. Returns the new status + which containers were removed.
 */
export function controlRun(orgId: string, runId: string, action: 'pause' | 'stop') {
  return gateway.post<{
    ok: boolean;
    status: string;
    flowId: string | null;
    containersRemoved: string[];
    teardownError: string | null;
  }>(`/api/runs/${runId}/stop`, { orgId, action });
}

export interface EngineSubtask {
  title: string;
  status: string;
  description: string;
  result: string;
}
export interface EngineTask {
  id: string;
  title: string;
  status: string;
  result: string;
  subtasks: EngineSubtask[];
}

/** The engine's structured task/subtask tree for a run (Run-workspace task panel). */
export function getRunTasks(orgId: string, runId: string) {
  return gateway.get<{ tasks: EngineTask[] }>(`/api/runs/${runId}/tasks?orgId=${orgId}`);
}

/** Send operator input into the run's live engine flow (drive it / interact with a shell). */
export function sendRunInput(orgId: string, runId: string, input: string) {
  return gateway.post<{ ok: boolean; delivery?: 'delivered' | 'queued' }>(
    `/api/runs/${runId}/input`,
    { orgId, input },
  );
}
