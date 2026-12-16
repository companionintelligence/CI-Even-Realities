/**
 * Small, source-aware view of the Companion surfaces available to this phone.
 * This describes observed routes, not a successful agent turn or paired G2.
 */
export interface HomeCapabilities {
  ask: 'unverified' | 'route-verified' | 'backend-reachable';
  memory: 'unknown' | 'route-advertised' | 'not-advertised';
  scan: 'phone-handoff';
  compass: 'phone-handoff';
  terminal: 'native-mode';
}

/** The fields we need from ApiAdapter.testConnection(), kept structural. */
export interface ConnectionProbe {
  reachable: boolean;
  supportsCompletions: boolean;
  supportsResponses: boolean;
  error?: string;
  hub?: {
    service: string;
    kinds: readonly string[];
    defaultRoute: string | null;
  };
}

export const UNVERIFIED_HOME_CAPABILITIES: HomeCapabilities = {
  ask: 'unverified',
  memory: 'unknown',
  scan: 'phone-handoff',
  compass: 'phone-handoff',
  terminal: 'native-mode',
};

/**
 * A Bridge result comes from an authenticated GET /v1/capabilities. A generic
 * backend result comes from OPTIONS probes and only proves its endpoint
 * responded. Neither result proves inference, STT, Memory delivery, or G2 IO.
 */
export function fromConnectionResult(
  result: ConnectionProbe | null | undefined
): HomeCapabilities {
  if (!result) return { ...UNVERIFIED_HOME_CAPABILITIES };

  const hub = result.hub?.service === 'ci-glasses-agent-hub'
    ? result.hub
    : undefined;
  const ask = result.reachable && hub
    ? 'route-verified'
    : result.reachable && (result.supportsCompletions || result.supportsResponses)
      ? 'backend-reachable'
      : 'unverified';
  const memory = hub
    ? hub.kinds.includes('memory') ? 'route-advertised' : 'not-advertised'
    : 'unknown';

  return {
    ask,
    memory,
    scan: 'phone-handoff',
    compass: 'phone-handoff',
    terminal: 'native-mode',
  };
}
