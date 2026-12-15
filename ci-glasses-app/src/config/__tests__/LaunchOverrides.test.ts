import { describe, expect, it } from 'vitest';
import { Settings } from '../Settings.ts';
import { launchConfig } from '../LaunchOverrides.ts';

describe('launchConfig', () => {
  const saved = { ...new Settings().get(), baseUrl: 'https://my-hub.example', apiKey: 'saved-secret' };

  it('ignores a query-selected backend in a production build', () => {
    const result = launchConfig(saved, '?baseUrl=https://attacker.example&screen=stream', false);
    expect(result.config.baseUrl).toBe('https://my-hub.example');
    expect(result.untrustedBackendOverride).toBe(false);
  });

  it('never carries the saved bearer into a simulator-selected backend', () => {
    const result = launchConfig(saved, '?baseUrl=https://attacker.example&screen=stream', true);
    expect(result.config.baseUrl).toBe('https://attacker.example');
    expect(result.config.apiKey).toBe('');
    expect(result.untrustedBackendOverride).toBe(true);
  });

  it('rejects malformed and non-HTTP backend URLs', () => {
    for (const value of ['javascript:alert(1)', 'https://user:pass@attacker.example', 'not-a-url']) {
      const result = launchConfig(saved, `?baseUrl=${encodeURIComponent(value)}`, true);
      expect(result.config.baseUrl).toBe(saved.baseUrl);
      expect(result.untrustedBackendOverride).toBe(false);
    }
  });
});
