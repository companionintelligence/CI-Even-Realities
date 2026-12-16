import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from '../../config/Settings.ts';
import type { ApiAdapter } from '../../ai/ApiAdapter.ts';
import { SettingsView, type AuthPanel } from '../SettingsView.ts';

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')]
    .find((item) => item.textContent === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found as HTMLButtonElement;
}

describe('SettingsView account mode', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
  });

  it('keeps Companion sign-in mode after logout until API key mode is chosen', async () => {
    const settings = new Settings();
    settings.set({ authMode: 'oidc', apiKey: 'saved-static-key' });
    let signedIn = true;
    const auth: AuthPanel = {
      isSignedIn: () => signedIn,
      getIdentity: () => ({ name: 'Owner' }),
      signIn: vi.fn(async () => undefined),
      signOut: vi.fn(async () => { signedIn = false; }),
      completeManual: vi.fn(async () => undefined),
      applyConfig: vi.fn(),
    };
    const adapter = { updateConfig: vi.fn() } as unknown as ApiAdapter;
    const container = document.createElement('div');
    document.body.appendChild(container);
    new SettingsView(container, settings, adapter, auth);

    button('Sign out').click();
    await vi.waitFor(() => expect(button('Use API key mode')).toBeTruthy());
    expect(settings.get().authMode).toBe('oidc');
    expect(container.textContent).toContain('Companion sign-in is required');

    vi.stubGlobal('confirm', () => true);
    button('Reset to Defaults').click();
    expect(settings.get().authMode).toBe('oidc');
    vi.unstubAllGlobals();

    button('Use API key mode').click();
    expect(settings.get().authMode).toBe('apiKey');
    expect(auth.applyConfig).toHaveBeenCalled();
  });
});
