import type { BackendConfig } from './Settings.ts';

/** URL overrides exist for local simulator screenshots only. */
export function launchConfig(
  persisted: BackendConfig,
  search: string,
  allowSimulatorOverrides: boolean
): { config: BackendConfig; untrustedBackendOverride: boolean } {
  if (!allowSimulatorOverrides) {
    return { config: persisted, untrustedBackendOverride: false };
  }
  const params = new URLSearchParams(search);
  const candidate = params.get('baseUrl');
  const model = params.get('model');
  let baseUrl: string | undefined;
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        !parsed.username && !parsed.password) baseUrl = parsed.toString().replace(/\/$/, '');
    } catch {
      // Ignore malformed simulator URLs.
    }
  }
  return {
    config: {
      ...persisted,
      ...(baseUrl ? { baseUrl, apiKey: '' } : {}),
      ...(model ? { model } : {}),
    },
    // Even a local simulator link may have come from another page. Never
    // send a saved OIDC token or static key to its query-selected endpoint.
    untrustedBackendOverride: !!baseUrl,
  };
}
