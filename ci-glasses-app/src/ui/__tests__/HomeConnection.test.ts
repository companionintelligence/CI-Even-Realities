import { describe, expect, it, vi } from 'vitest';
import type { ApiAdapter } from '../../ai/ApiAdapter.ts';
import { fromConnectionResult } from '../../companion/HomeCapabilities.ts';
import { Settings } from '../../config/Settings.ts';
import { HomeView } from '../HomeView.ts';
import { SettingsView, type AuthPanel } from '../SettingsView.ts';

describe('home connection evidence', () => {
  it('updates the front door only after the Settings connection probe returns', async () => {
    const homeContainer = document.createElement('div');
    const settingsContainer = document.createElement('div');
    const home = new HomeView(homeContainer, vi.fn(), vi.fn());
    const probe = {
      reachable: true,
      supportsCompletions: true,
      supportsResponses: false,
    };
    const adapter = {
      testConnection: vi.fn().mockResolvedValue(probe),
      updateConfig: vi.fn(),
    } as unknown as ApiAdapter;
    const settings = new SettingsView(settingsContainer, new Settings(), adapter);
    settings.onConnectionTested((result) => {
      home.updateCapabilities(fromConnectionResult(result));
    });

    expect(homeContainer.textContent).toContain('ROUTE UNVERIFIED');
    const testButton = [...settingsContainer.querySelectorAll('button')]
      .find((button) => button.textContent === 'Test Connection');
    expect(testButton).toBeDefined();
    testButton?.click();

    await vi.waitFor(() => expect(adapter.testConnection).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(homeContainer.textContent).toContain('ENDPOINT RESPONDED'));
    expect(homeContainer.textContent).not.toContain('HUB ROUTE VERIFIED');
  });

  it('invalidates a verified route when the target or account changes', async () => {
    const homeContainer = document.createElement('div');
    const settingsContainer = document.createElement('div');
    const home = new HomeView(homeContainer, vi.fn(), vi.fn());
    const adapter = {
      testConnection: vi.fn().mockResolvedValue({
        reachable: true,
        supportsCompletions: true,
        supportsResponses: true,
        hub: {
          service: 'ci-glasses-agent-hub',
          kinds: ['hermes', 'memory'],
          defaultRoute: 'hermes',
        },
      }),
      updateConfig: vi.fn(),
    } as unknown as ApiAdapter;
    const auth: AuthPanel = {
      isSignedIn: () => true,
      getIdentity: () => ({ name: 'Tester' }),
      signIn: vi.fn(),
      signOut: vi.fn().mockResolvedValue(undefined),
      completeManual: vi.fn(),
      applyConfig: vi.fn(),
    };
    const settings = new SettingsView(settingsContainer, new Settings(), adapter, auth);
    settings.onConnectionTested((result) => home.updateCapabilities(fromConnectionResult(result)));
    settings.onConnectionInvalidated(() => home.updateCapabilities(fromConnectionResult(null)));

    const testConnection = async () => {
      const button = [...settingsContainer.querySelectorAll('button')]
        .find((candidate) => candidate.textContent === 'Test Connection');
      button?.click();
      await vi.waitFor(() => expect(homeContainer.textContent).toContain('HUB ROUTE VERIFIED'));
    };

    await testConnection();
    const hermes = [...settingsContainer.querySelectorAll<HTMLButtonElement>('.kind-card')]
      .find((candidate) => candidate.textContent?.includes('Hermes'));
    hermes?.click();
    await vi.waitFor(() => expect(homeContainer.textContent).toContain('ROUTE UNVERIFIED'));
    expect(homeContainer.textContent).toContain('MEMORY ROUTE UNVERIFIED');

    await testConnection();
    const issuer = [...settingsContainer.querySelectorAll<HTMLInputElement>('input')]
      .find((candidate) => candidate.parentElement?.textContent?.includes('OIDC Issuer'));
    expect(issuer).toBeDefined();
    if (issuer) {
      issuer.value = 'https://another.example/api/auth';
      issuer.dispatchEvent(new Event('change'));
    }
    expect(homeContainer.textContent).toContain('ROUTE UNVERIFIED');

    await testConnection();
    const signOut = [...settingsContainer.querySelectorAll('button')]
      .find((candidate) => candidate.textContent === 'Sign out');
    signOut?.click();
    await vi.waitFor(() => expect(auth.signOut).toHaveBeenCalledOnce());
    expect(homeContainer.textContent).toContain('ROUTE UNVERIFIED');
  });
});
