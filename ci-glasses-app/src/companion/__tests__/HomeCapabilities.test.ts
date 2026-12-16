import { describe, expect, it } from 'vitest';
import {
  fromConnectionResult,
  UNVERIFIED_HOME_CAPABILITIES,
} from '../HomeCapabilities.ts';

describe('source-aware Home capabilities', () => {
  it('starts unverified while retaining the real phone and native-mode boundaries', () => {
    expect(fromConnectionResult(null)).toEqual(UNVERIFIED_HOME_CAPABILITIES);
  });

  it('calls a generic OPTIONS result an endpoint response, not a Companion route', () => {
    expect(fromConnectionResult({
      reachable: true,
      supportsCompletions: true,
      supportsResponses: false,
    })).toMatchObject({ ask: 'backend-reachable', memory: 'unknown' });
  });

  it('advertises only routes returned by the authenticated Companion Bridge', () => {
    expect(fromConnectionResult({
      reachable: true,
      supportsCompletions: true,
      supportsResponses: false,
      hub: {
        service: 'ci-glasses-agent-hub',
        kinds: ['local-llm', 'memory'],
        defaultRoute: 'local-llm',
      },
    })).toMatchObject({ ask: 'route-verified', memory: 'route-advertised' });
  });

  it('does not show Ask ready when the selected Bridge route is blocked', () => {
    expect(fromConnectionResult({
      reachable: false,
      supportsCompletions: true,
      supportsResponses: false,
      error: 'Selected target unavailable',
      hub: {
        service: 'ci-glasses-agent-hub',
        kinds: ['memory'],
        defaultRoute: 'memory',
      },
    })).toMatchObject({ ask: 'unverified', memory: 'route-advertised' });
  });

  it('does not invent a Memory route when the Bridge omits it', () => {
    expect(fromConnectionResult({
      reachable: true,
      supportsCompletions: true,
      supportsResponses: false,
      hub: {
        service: 'ci-glasses-agent-hub',
        kinds: ['local-llm'],
        defaultRoute: 'local-llm',
      },
    })).toMatchObject({ memory: 'not-advertised' });
  });
});
