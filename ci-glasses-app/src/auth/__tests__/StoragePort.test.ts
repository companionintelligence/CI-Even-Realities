import { describe, expect, it, vi } from 'vitest';
import { bridgeStoragePort } from '../StoragePort.ts';

describe('bridgeStoragePort', () => {
  it('reports a rejected bridge clear instead of treating sign-out as complete', async () => {
    const bridge = {
      setLocalStorage: vi.fn(async () => false),
      getLocalStorage: vi.fn(async () => 'saved-token'),
    };
    const port = bridgeStoragePort(bridge);
    await expect(port.remove('ci-oidc-tokens')).rejects.toThrow(/did not clear/);
  });

  it('writes a blank value when the bridge clears a session', async () => {
    const bridge = {
      setLocalStorage: vi.fn(async () => true),
      getLocalStorage: vi.fn(async () => ''),
    };
    const port = bridgeStoragePort(bridge);
    await port.remove('ci-oidc-tokens');
    expect(bridge.setLocalStorage).toHaveBeenCalledWith('ci-oidc-tokens', '');
    expect(await port.get('ci-oidc-tokens')).toBeNull();
  });
});
