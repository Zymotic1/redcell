import { gateway } from './gateway.ts';

export interface SessionModule {
  verb: string;
  module: string;
  label: string;
  actionClass: string;
  isPersistence: boolean;
  gated: boolean;
  broker: string;
  requiresLiveSession: boolean;
  help: string;
}

export interface OperatorSession {
  id: string;
  broker: string;
  target: string;
  status: string;
  control_mode: string;
  created_at: string;
}

export interface SessionCommand {
  id: string;
  command: string;
  module: string | null;
  action_class: string | null;
  decision: string | null;
  status: string;
  reason: string | null;
  output: string | null;
  created_at: string;
}

export interface ExploitCandidate {
  id: string;
  target: string;
  label: string;
  rationale: string | null;
  approach: string | null;
  severity: string;
  status: string;
  finding_id: string | null;
  created_at: string;
}

export const getCatalog = () => gateway.get<{ modules: SessionModule[] }>('/api/sessions/catalog');

export const listSessions = (orgId: string, engagementId: string) =>
  gateway.get<{ sessions: OperatorSession[] }>(`/api/engagements/${engagementId}/sessions?orgId=${orgId}`);

export const listExploitCandidates = (orgId: string, engagementId: string) =>
  gateway.get<{ candidates: ExploitCandidate[] }>(
    `/api/engagements/${engagementId}/exploit-candidates?orgId=${orgId}`,
  );

export const openSession = (
  orgId: string,
  engagementId: string,
  target: string,
  broker: string,
  candidateId?: string | null,
) =>
  gateway.post<{ sessionId: string }>(`/api/engagements/${engagementId}/sessions`, {
    orgId,
    target,
    broker,
    candidateId,
  });

export const getSession = (orgId: string, sessionId: string) =>
  gateway.get<{ session: OperatorSession; commands: SessionCommand[] }>(
    `/api/sessions/${sessionId}?orgId=${orgId}`,
  );

export const submitCommand = (orgId: string, sessionId: string, command: string) =>
  gateway.post<{ id: string; status: string; decision: string; reason: string; output: string | null }>(
    `/api/sessions/${sessionId}/commands`,
    { orgId, command },
  );

export const gateCommand = (orgId: string, commandId: string, decision: 'approve' | 'deny') =>
  gateway.post<{ ok: boolean }>(`/api/session-commands/${commandId}/gate`, { orgId, decision });

export const closeSession = (orgId: string, sessionId: string) =>
  gateway.post<{ ok: boolean }>(`/api/sessions/${sessionId}/close`, { orgId });
