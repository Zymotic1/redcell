import { gateway } from './gateway.ts';

export interface DiscoveredHost {
  ip: string;
  up: boolean;
  hostname?: string;
  services: Array<{ port: number; service?: string; product?: string }>;
}

/** Backend runs the network scan (nmap) and returns live hosts to choose from. */
export function discoverHosts(orgId: string, engagementId: string, cidr: string) {
  return gateway.post<{ hosts: DiscoveredHost[] }>(`/api/engagements/${engagementId}/discover`, {
    orgId,
    cidr,
  });
}
