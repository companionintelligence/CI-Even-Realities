import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../config/Settings.ts';
import type { AuthStore } from '../auth/AuthStore.ts';

const state = vi.hoisted(() => ({
  settings: null as Settings | null,
  authStore: null as AuthStore | null,
  bridgeEvent: null as ((event: unknown) => Promise<void>) | null,
  startCount: 0,
  stopCount: 0,
  init: vi.fn(async () => true),
  transcribe: vi.fn(async () => 'private captured speech'),
  send: vi.fn(),
  cancel: vi.fn(),
  approve: vi.fn(async (..._args: unknown[]) => true),
  promptCard: vi.fn(async () => undefined),
  menuDisplay: vi.fn(async (_message: string, _context: string) => undefined),
  reset: vi.fn(async () => undefined),
  ttsStop: vi.fn(),
  hud: vi.fn(async (_message: string) => undefined),
  shutdown: vi.fn(async () => undefined),
  testConnection: vi.fn(async () => ({
    reachable: true,
    supportsCompletions: true,
    supportsResponses: true,
    hub: {
      service: 'ci-glasses-agent-hub' as const,
      version: 1 as const,
      auth: 'portal' as const,
      kinds: ['memory' as const],
      defaultRoute: 'memory' as const,
      features: { transcription: true, memoryAugmentation: true },
    },
  })),
  eventMode: 'text' as 'text' | 'prompt' | 'status' | 'empty',
}));

vi.mock('@evenrealities/even_hub_sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@evenrealities/even_hub_sdk')>();
  return {
    ...actual,
    waitForEvenAppBridge: async () => ({
      onDeviceStatusChanged: () => undefined,
      onEvenHubEvent: (callback: (event: unknown) => Promise<void>) => {
        state.bridgeEvent = callback;
        return () => undefined;
      },
      getLocalStorage: async () => '',
      setLocalStorage: async () => true,
      shutDownPageContainer: state.shutdown,
    }),
  };
});

vi.mock('../config/Settings.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config/Settings.ts')>();
  return {
    ...actual,
    Settings: class extends actual.Settings {
      constructor() {
        super();
        state.settings = this;
      }
    },
  };
});

vi.mock('../auth/AuthStore.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../auth/AuthStore.ts')>();
  return {
    ...actual,
    AuthStore: class extends actual.AuthStore {
      constructor(...args: ConstructorParameters<typeof actual.AuthStore>) {
        super(...args);
        state.authStore = this;
      }
    },
  };
});

vi.mock('../audio/TTSPlayer.ts', () => ({
  TTSPlayer: class {
    stop() { state.ttsStop(); }
    setEnabled() { /* no-op */ }
    speak() { /* no-op */ }
  },
}));

vi.mock('../audio/MicCapture.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../audio/MicCapture.ts')>(),
  MicCapture: class {
    async startCapture(indicate?: () => void) { state.startCount++; indicate?.(); }
    async stopCapture() { state.stopCount++; return new ArrayBuffer(1); }
  },
}));

vi.mock('../stt/WhisperSTT.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../stt/WhisperSTT.ts')>(),
  WhisperSTT: class {
    async transcribe() { return state.transcribe(); }
  },
}));

vi.mock('../glasses/GlassesRenderer.ts', () => ({
  GlassesRenderer: class {
    readyPageActive = true;
    readyImageShown = false;
    async init() { return state.init(); }
    async showStatus(message: string) { return state.hud(message); }
    async displayText(message: string, context: string) { return state.menuDisplay(message, context); }
    async displayPromptCard() { return state.promptCard(); }
    async resetSession() { return state.reset(); }
    async nextPage() { return undefined; }
    async prevPage() { return undefined; }
  },
  formatPromptCard: () => 'ACTION REQUEST',
}));

vi.mock('../ai/ApiAdapter.ts', () => ({
  ApiAdapter: class {
    updateConfig() { /* no-op */ }
    setTokenProvider() { /* no-op */ }
    clearHistory() { /* no-op */ }
    restoreConversation() { /* no-op */ }
    async cancelSession() { state.cancel(); }
    async testConnection() { return state.testConnection(); }
    async approvePrompt(...args: unknown[]) { return state.approve(...args); }
    async *sendMessageEvents(...args: unknown[]) {
      state.send(...args);
      if (state.eventMode === 'empty') return;
      if (state.eventMode === 'prompt') {
        yield { type: 'permission_prompt', id: 'old-prompt', tool: 'Bash', summary: 'private action', options: [
          { id: 'approve', label: 'Approve' }, { id: 'deny', label: 'Deny' },
        ] };
      } else if (state.eventMode === 'status') {
        yield { type: 'agent_status', kind: 'executing', label: 'private old task' };
      } else {
        yield { type: 'text', delta: 'ok' };
      }
    }
  },
}));

async function boot(signedIn = true) {
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  await import('../Main.ts');
  await vi.waitFor(() => expect(state.bridgeEvent).not.toBeNull());
  if (signedIn) {
    await currentAuthStore().signIn({
      accessToken: 'test-user', tokenType: 'Bearer', expiresAt: Date.now() + 3600_000,
      binding: { issuer: 'https://hub.companionintel.com/api/auth', clientId: 'ci-even' },
    });
    state.reset.mockClear();
    state.ttsStop.mockClear();
  }
  return requiredElement('.mic-btn');
}

function requiredElement(selector: string): HTMLButtonElement {
  const node = document.querySelector<HTMLButtonElement>(selector);
  if (!node) throw new Error(`Missing test control ${selector}`);
  return node;
}

function currentSettings(): Settings {
  if (!state.settings) throw new Error('Main did not initialize Settings');
  return state.settings;
}

function currentAuthStore(): AuthStore {
  if (!state.authStore) throw new Error('Main did not initialize AuthStore');
  return state.authStore;
}

function bridgeEvent(): (event: unknown) => Promise<void> {
  if (!state.bridgeEvent) throw new Error('Main did not register bridge events');
  return state.bridgeEvent;
}

describe('Main turn binding', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.resetModules();
    // Opening the picker can start discovery even in a gesture-only test.
    // Keep these tests off the real Hub unless a local fixture is supplied.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Offline test'); }));
    localStorage.clear();
    state.settings = null;
    state.authStore = null;
    state.bridgeEvent = null;
    state.startCount = 0;
    state.stopCount = 0;
    state.init.mockReset().mockResolvedValue(true);
    state.eventMode = 'text';
    state.transcribe.mockClear();
    state.send.mockClear();
    state.cancel.mockClear();
    state.approve.mockClear();
    state.promptCard.mockClear();
    state.menuDisplay.mockReset().mockResolvedValue(undefined);
    state.reset.mockClear();
    state.ttsStop.mockClear();
    state.hud.mockReset().mockResolvedValue(undefined);
    state.shutdown.mockClear();
    state.testConnection.mockClear();
  });

  it('keeps gesture handling live after a failed display startup and recovers on a menu write', async () => {
    state.init.mockResolvedValue(false);
    await boot(false);
    const warning = requiredElement('.status-bar__hud-warning');
    await vi.waitFor(() => expect(warning.style.display).toBe(''));
    expect(document.querySelector('.glasses-preview__content')?.textContent).toBe('Display unavailable');
    await bridgeEvent()({ menuItemClickEvent: { itemID: 101 } });
    expect(state.menuDisplay).toHaveBeenCalledOnce();
    expect(warning.style.display).toBe('none');
  });

  it('does not restore the ready hint when launch completes after a recipient change', async () => {
    let finish!: (ready: boolean) => void;
    const startup = new Promise<boolean>(resolve => { finish = resolve; });
    state.init.mockReturnValue(startup);
    await boot(false);
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    finish(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.querySelector('.glasses-preview__content')?.textContent).toBe('Session changed');
  });

  async function signedInDirectory() {
    const targets = [
      { kind: 'local-llm', model: 'ci-companion:latest', label: 'Companion' },
      { kind: 'hermes', model: 'hermes-agent', label: 'Hermes' },
    ];
    const row = {
      id: 'hub-23', kind: 'hermes', model: 'hermes-agent', title: 'Afternoon plans',
      useMemory: false, updatedAt: 101, status: 'complete',
    };
    const messages = [
      { role: 'user', content: 'Afternoon plans', timestamp: 100 },
      { role: 'assistant', content: 'An afternoon walk', timestamp: 101 },
    ];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/v1/targets')) return Response.json({ targets });
      if (url.endsWith('/v1/conversations')) return Response.json({ conversations: [row] });
      if (url.endsWith('/v1/conversations/hub-23')) return Response.json({ conversation: { ...row, messages } });
      throw new Error('unexpected URL');
    }));
    await currentAuthStore().signIn({
      accessToken: 'fixture', tokenType: 'Bearer', expiresAt: Date.now() + 3600_000,
      binding: { issuer: 'https://hub.companionintel.com/api/auth', clientId: 'ci-even' },
    });
    requiredElement('.tab-bar__tab').click();
    await vi.waitFor(() => expect(document.querySelector('.inbox__row')?.textContent).toContain('Afternoon plans'));
  }

  async function openColdPicker() {
    await boot();
    let release!: (reply: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    const fetchDirectory = vi.fn(async (url: string) => {
      if (url.endsWith('/v1/targets')) return pending;
      if (url.endsWith('/v1/conversations')) return Response.json({ conversations: [] });
      throw new Error('unexpected URL');
    });
    vi.stubGlobal('fetch', fetchDirectory);
    const opening = bridgeEvent()({ menuItemClickEvent: { itemID: 105 } });
    await vi.waitFor(() => expect(fetchDirectory).toHaveBeenCalledOnce());
    expect(state.hud).toHaveBeenCalledWith('Finding agents and models…');
    return async () => {
      release(Response.json({ targets: [{ kind: 'hermes', model: 'hermes-agent', label: 'Hermes' }] }));
      await opening;
    };
  }

  it('waits for cold G2 discovery and ignores gestures before the first destination appears', async () => {
    const finish = await openColdPicker();
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } });
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } });
    await bridgeEvent()({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } });
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } });
    expect(currentSettings().get().backendKind).toBe('local-llm');
    expect(state.startCount).toBe(0);
    expect(state.transcribe).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();

    await finish();
    expect(state.hud).toHaveBeenLastCalledWith(expect.stringContaining('Hermes'));
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } });
    expect(currentSettings().get().backendKind).toBe('hermes');
  });

  it('discards the pending G2 selection when the phone leaves and reopens the picker', async () => {
    const finish = await openColdPicker();
    requiredElement('.inbox [aria-label="All conversations"]').click();
    requiredElement('.inbox [aria-label="New conversation"]').click();
    await finish();
    expect(state.hud).not.toHaveBeenCalledWith(expect.stringContaining('Swipe to browse'));
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } });
    expect(currentSettings().get().backendKind).toBe('local-llm');
    expect(state.send).not.toHaveBeenCalled();
  });

  it('browses Hub agents on G2 without recording, submitting or approving when selecting', async () => {
    await boot();
    await signedInDirectory();
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ menuItemClickEvent: { itemID: 105 } });
    expect(state.hud).toHaveBeenCalledWith(expect.stringContaining('Swipe to browse'));
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } });
    await bridgeEvent()({ textEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } });
    expect(state.hud).toHaveBeenCalledWith(expect.stringContaining('Hermes'));
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.CLICK_EVENT } });
    expect(currentSettings().get()).toMatchObject({ backendKind: 'hermes', model: 'hermes-agent' });
    expect(state.send).not.toHaveBeenCalled();
    expect(state.startCount).toBe(0);
    expect(state.approve).not.toHaveBeenCalled();
  });

  it('restores only the selected Hub chat and retains its session on a playback edit', async () => {
    await boot();
    await signedInDirectory();
    requiredElement('.inbox__row').click();
    await vi.waitFor(() => expect(document.querySelector('.message--assistant')?.textContent).toContain('An afternoon walk'));
    expect(currentSettings().get().backendKind).toBe('hermes');
    currentSettings().set({ ttsEnabled: false });
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.send).toHaveBeenCalledOnce());
    expect(state.send.mock.calls[0][2].session_id).toBe('hub-23');
    await currentAuthStore().signOut();
    expect(document.body.textContent).not.toContain('Afternoon plans');
    expect(document.body.textContent).not.toContain('An afternoon walk');
  });

  it('sends a signed-out wearer to phone sign-in before opening either microphone', async () => {
    const mic = await boot(false);
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    mic.click();
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } });
    expect(state.startCount).toBe(0);
    expect(state.hud).toHaveBeenCalledWith('Sign in on your phone');
    expect(document.querySelector<HTMLElement>('.settings-view')?.style.display).toBe('flex');
  });

  it('stops unavailable agent holds before capture and does not silently send to the default', async () => {
    await boot();
    currentSettings().set({ backendKind: 'hermes', baseUrl: currentSettings().get().baseUrl + '/' });
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } });
    expect(state.startCount).toBe(0);
    expect(state.send).not.toHaveBeenCalled();
    expect(state.hud).toHaveBeenCalledWith(expect.stringContaining('unavailable'));
  });

  it('keeps a G2 recording through a ring release and sends one question on temple release', async () => {
    await boot();
    const { EventSourceType, OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    const temple = EventSourceType.TOUCH_EVENT_FROM_GLASSES_R;
    const ring = EventSourceType.TOUCH_EVENT_FROM_RING;
    const start = OsEventTypeList.LONG_PRESS_EVENT;
    const stop = OsEventTypeList.LONG_PRESS_RELEASE_EVENT;
    await bridgeEvent()({ sysEvent: { eventSource: ring, eventType: start } });
    expect(state.startCount).toBe(0);
    await bridgeEvent()({ sysEvent: { eventSource: temple, eventType: start } });
    expect(state.hud).toHaveBeenCalledWith('Listening on G2…');
    await bridgeEvent()({ sysEvent: { eventSource: ring, eventType: stop } });
    expect(state.stopCount).toBe(0);
    await bridgeEvent()({ sysEvent: { eventSource: temple, eventType: stop } });
    expect(state.stopCount).toBe(1);
    expect(state.transcribe).toHaveBeenCalledOnce();
    expect(state.send).toHaveBeenCalledOnce();
  });

  it('recovers from a rejected speech request without exposing the response body', async () => {
    const mic = await boot();
    const { SpeechHttpError } = await import('../stt/WhisperSTT.ts');
    state.transcribe.mockRejectedValueOnce(new SpeechHttpError(503));
    mic.click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('Listening on phone…'));
    mic.click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('Speech service error 503'));
    expect(mic.disabled).toBe(false);
    expect(state.send).not.toHaveBeenCalled();
    mic.click();
    await vi.waitFor(() => expect(state.startCount).toBe(2));
    mic.click();
    await vi.waitFor(() => expect(state.send).toHaveBeenCalledOnce());
  });

  it('does not race a later voice turn with a cancel for the completed session', async () => {
    await boot();
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    for (let i = 0; i < 3; i++) {
      await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } });
      await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } });
    }
    expect(state.send).toHaveBeenCalledTimes(3);
    expect(new Set(state.send.mock.calls.map(call => call[2].session_id)).size).toBe(1);
    expect(state.cancel).not.toHaveBeenCalled();
    expect(document.querySelector('.message--skeleton')).toBeNull();
  });

  it('clears the loading indicator on a completed stream with no answer', async () => {
    await boot();
    state.eventMode = 'empty';
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('No reply. Please ask again.'));
    expect(document.querySelector('.message--skeleton')).toBeNull();
    expect(document.querySelector('.message--assistant')?.textContent).toContain('No reply');
  });

  it('stops and discards audio captured for a previous backend before STT', async () => {
    const mic = await boot();
    mic.click();
    await vi.waitFor(() => expect(state.startCount).toBe(1));
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    expect(state.ttsStop).toHaveBeenCalled();
    expect(state.reset).toHaveBeenCalled();
    mic.click();
    await vi.waitFor(() => expect(state.stopCount).toBe(1));
    expect(state.transcribe).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('does not send a quick-action prompt after the backend switches during a HUD await', async () => {
    await boot();
    let releaseThinking!: () => void;
    const thinking = new Promise<void>((resolve) => { releaseThinking = resolve; });
    state.hud.mockImplementation(async (message: string) => {
      if (message === 'Thinking…') await thinking;
    });
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('Thinking…'));
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    releaseThinking();
    await vi.waitFor(() => expect(document.querySelector('.status-bar__text')?.textContent).toBe('Even app ready'));
    expect(state.send).not.toHaveBeenCalled();
  });

  it('clears an old permission card and blocks its approval after a recipient switch', async () => {
    await boot();
    state.eventMode = 'prompt';
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.promptCard).toHaveBeenCalledOnce());
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    expect(document.body.textContent).not.toContain('private action');
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } });
    expect(state.approve).not.toHaveBeenCalled();
  });

  it('does not restore an old permission prompt preview after its HUD write settles', async () => {
    await boot();
    let releasePrompt!: () => void;
    const pendingPrompt = new Promise<void>((resolve) => { releasePrompt = resolve; });
    state.promptCard.mockImplementation(async () => { await pendingPrompt; return undefined; });
    state.eventMode = 'prompt';
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.promptCard).toHaveBeenCalledOnce());
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    releasePrompt();
    await vi.waitFor(() => expect(document.querySelector('.status-bar__text')?.textContent).toBe('Even app ready'));
    expect(document.querySelector('.glasses-preview__content')?.textContent).not.toContain('ACTION REQUEST');
    expect(document.body.textContent).not.toContain('private action');
  });

  it('does not restore an old agent status after its HUD write settles', async () => {
    await boot();
    let releaseStatus!: () => void;
    const pendingStatus = new Promise<void>((resolve) => { releaseStatus = resolve; });
    state.hud.mockImplementation(async (message: string) => {
      if (message === 'private old task') await pendingStatus;
    });
    state.eventMode = 'status';
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('private old task'));
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    releaseStatus();
    await vi.waitFor(() => expect(document.querySelector('.status-bar__text')?.textContent).toBe('Even app ready'));
    expect(document.querySelector('.glasses-preview__content')?.textContent).not.toContain('private old task');
  });

  it('drops an old Memory menu card and its advertised route after a backend switch', async () => {
    await boot();
    currentSettings().set({ backendKind: 'memory' });
    document.querySelectorAll<HTMLButtonElement>('.tab-bar__tab')[2]?.click();
    const testButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Test Connection');
    if (!testButton) throw new Error('Missing Test Connection button');
    testButton.click();
    await vi.waitFor(() => expect(state.testConnection).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(document.body.textContent).toContain('Companion bridge access verified'));

    let releaseMenu!: () => void;
    const pendingMenu = new Promise<void>((resolve) => { releaseMenu = resolve; });
    state.menuDisplay.mockImplementation(async (message: string) => {
      if (message.includes('Hold to ask about your notes')) await pendingMenu;
    });
    const oldSelection = bridgeEvent()({ menuItemClickEvent: { itemID: 103 } });
    await vi.waitFor(() => expect(state.menuDisplay).toHaveBeenCalledWith(
      expect.stringContaining('Hold to ask about your notes'), 'Remember · Memory'
    ));

    currentSettings().set({ baseUrl: 'https://new.example.test' });
    expect(state.reset).toHaveBeenCalled();
    releaseMenu();
    await oldSelection;
    expect(document.querySelector('.glasses-preview__content')?.textContent)
      .not.toContain('Hold to ask about your notes');

    await bridgeEvent()({ menuItemClickEvent: { itemID: 103 } });
    expect(state.menuDisplay).toHaveBeenLastCalledWith(
      expect.stringContaining('Choose Memory in phone Settings'), 'Remember'
    );
  });

  it('discards a capability probe that finishes after an account switch', async () => {
    await boot();
    currentSettings().set({ backendKind: 'memory' });
    let releaseProbe!: () => void;
    const pendingProbe = new Promise<void>((resolve) => { releaseProbe = resolve; });
    state.testConnection.mockImplementationOnce(async () => {
      await pendingProbe;
      return {
        reachable: true,
        supportsCompletions: true,
        supportsResponses: true,
        hub: {
          service: 'ci-glasses-agent-hub' as const,
          version: 1 as const,
          auth: 'portal' as const,
          kinds: ['memory' as const],
          defaultRoute: 'memory' as const,
          features: { transcription: true, memoryAugmentation: true },
        },
      };
    });
    document.querySelectorAll<HTMLButtonElement>('.tab-bar__tab')[2]?.click();
    const testButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Test Connection');
    if (!testButton) throw new Error('Missing Test Connection button');
    testButton.click();
    await vi.waitFor(() => expect(state.testConnection).toHaveBeenCalledOnce());

    await currentAuthStore().signIn({
      accessToken: 'new-account', tokenType: 'Bearer', expiresAt: Date.now() + 60_000,
      binding: { issuer: 'https://hub.companionintel.com/api/auth', clientId: 'ci-even' },
    });
    releaseProbe();
    await vi.waitFor(() => expect(document.body.textContent)
      .toContain('Settings changed. Test the connection again.'));
    await bridgeEvent()({ menuItemClickEvent: { itemID: 103 } });
    expect(state.menuDisplay).toHaveBeenLastCalledWith(
      expect.stringContaining('Choose Memory in phone Settings'), 'Remember'
    );
  });

  it('offers sign-in from Chats when the directory lookup loses its session', async () => {
    await boot();
    await signedInDirectory();
    const store = currentAuthStore();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })));
    await store.signIn({
      accessToken: 'rejected', tokenType: 'Bearer', expiresAt: Date.now() + 3600_000,
      refreshToken: 'old-refresh',
      binding: { issuer: 'https://hub.companionintel.com/api/auth', clientId: 'ci-even' },
    });
    expect(document.querySelector('.account-status')?.textContent).toContain('Signed in');
    requiredElement('.tab-bar__tab').click();
    await vi.waitFor(() => expect(store.isSignedIn()).toBe(false));
    expect(document.querySelector('.inbox__notice')?.textContent).toContain('Sign in');
    expect(document.body.textContent).not.toContain('Afternoon plans');
    requiredElement('.inbox__notice button').click();
    expect(requiredElement('.settings-view').style.display).toBe('flex');
    expect(document.querySelector('.account-status')?.textContent).toContain('Not signed in');
    expect(document.querySelector('.settings-view')?.textContent).toContain('Sign in with Companion Intelligence');
    expect(state.startCount).toBe(0);
    expect(state.send).not.toHaveBeenCalled();
  });

  it('clears visible chat and queued audio when an expired session fails to refresh', async () => {
    await boot();
    const store = currentAuthStore();
    await store.signIn({
      accessToken: 'expired', tokenType: 'Bearer', expiresAt: Date.now() - 1,
      refreshToken: 'old-refresh',
      binding: { issuer: 'https://hub.companionintel.com/api/auth', clientId: 'ci-even' },
    });
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Make a short five-item checklist for a day trip.'));
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await store.forceRefresh()).toBeUndefined();
    expect(document.body.textContent).not.toContain('Make a short five-item checklist for a day trip.');
    expect(state.ttsStop).toHaveBeenCalled();
    expect(state.reset).toHaveBeenCalled();
  });
});
