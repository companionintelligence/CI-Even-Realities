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
    history.replaceState(null, '', '/');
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

  it('starts PKCE in the app for Safari and keeps failed callbacks out of the UI', async () => {
    const settings = new Settings();
    const auth: AuthPanel = {
      isSignedIn: () => false,
      getIdentity: () => ({}),
      signIn: vi.fn(),
      redirectFailed: () => true,
      createSignInLink: vi.fn(async () => 'https://hub.companionintel.com/?state=one'),
      signOut: vi.fn(),
      completeManual: vi.fn(async () => { throw new Error('private-code'); }),
      applyConfig: vi.fn(),
    };
    new SettingsView(document.body, settings, {} as ApiAdapter, auth);
    expect(document.body.textContent).toContain('Sign-in didn’t finish');
    expect(auth.createSignInLink).not.toHaveBeenCalled();
    button('Create sign-in link').click();
    const link = document.querySelector<HTMLInputElement>('[aria-label="Private sign-in link"]');
    if (!link) throw new Error('Missing sign-in link');
    await vi.waitFor(() => expect(link.value).toContain('state=one'));
    expect(link.readOnly).toBe(true);
    expect(auth.signIn).not.toHaveBeenCalled();
    const input = document.querySelector<HTMLInputElement>('[placeholder="Paste return address"]');
    if (!input) throw new Error('Missing redirect input');
    expect(input.type).toBe('password');
    input.value = '?code=private-code&state=one';
    button('Complete sign-in').click();
    await vi.waitFor(() => expect(input.value).toBe(''));
    expect(auth.completeManual).toHaveBeenCalledWith('?code=private-code&state=one');
    expect(document.body.textContent).not.toContain('private-code');
  });

  it('shows a collapsed staging origin check without exposing callback values or credentials', async () => {
    history.replaceState(null, '', '/?code=private-code&state=private-state#private-fragment');
    const settings = new Settings();
    const auth: AuthPanel = {
      isSignedIn: () => false,
      getIdentity: () => ({}),
      signIn: vi.fn(),
      signOut: vi.fn(),
      completeManual: vi.fn(),
      applyConfig: vi.fn(),
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        authorization_endpoint: 'https://hub.companionintel.com/api/auth/oauth2/authorize',
        token_endpoint: 'https://hub.companionintel.com/api/auth/oauth2/token',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const view = new SettingsView(container, settings, {} as ApiAdapter, auth);

    const diagnostics = [...container.querySelectorAll('details')]
      .find((item) => item.querySelector('summary')?.textContent === 'Staging sign-in diagnostics');
    expect(diagnostics).toBeDefined();
    expect(diagnostics?.open).toBe(false);
    expect(diagnostics?.textContent).toContain(`WebView origin: ${location.origin}`);
    expect(diagnostics?.textContent).not.toMatch(/private-code|private-state|private-fragment/);
    expect(fetchMock).not.toHaveBeenCalled();

    (diagnostics?.querySelector('button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(diagnostics?.textContent).toContain('OIDC discovery reachable.'));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://hub.companionintel.com/api/auth/.well-known/openid-configuration',
      expect.objectContaining({
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
    );
    expect(fetchMock.mock.calls[0]?.[0]).not.toMatch(/[?#]/);

    settings.set({ oidcIssuer: 'https://other.example/api/auth' });
    (diagnostics?.querySelector('button') as HTMLButtonElement).click();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(diagnostics?.textContent).toContain('Staging issuer is no longer selected.');
    view.refresh();
    expect(container.textContent).not.toContain('Staging sign-in diagnostics');
    vi.unstubAllGlobals();
  });
});
