import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../config/Settings.ts';
import type { AuthStore } from '../auth/AuthStore.ts';

const state = vi.hoisted(() => ({
  settings: null as Settings | null,
  authStore: null as AuthStore | null,
  bridgeEvent: null as ((event: unknown) => Promise<void>) | null,
  startCount: 0,
  stopCount: 0,
  transcribe: vi.fn(async () => 'private captured speech'),
  send: vi.fn(),
  approve: vi.fn(async (..._args: unknown[]) => true),
  promptCard: vi.fn(async () => undefined),
  reset: vi.fn(async () => undefined),
  ttsStop: vi.fn(),
  hud: vi.fn(async (_message: string) => undefined),
  shutdown: vi.fn(async () => undefined),
  eventMode: 'text' as 'text' | 'prompt' | 'status',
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

vi.mock('../audio/MicCapture.ts', () => ({
  MicCapture: class {
    async startCapture() { state.startCount++; }
    async stopCapture() { state.stopCount++; return new ArrayBuffer(1); }
  },
}));

vi.mock('../stt/WhisperSTT.ts', () => ({
  WhisperSTT: class {
    async transcribe() { return state.transcribe(); }
  },
}));

vi.mock('../glasses/GlassesRenderer.ts', () => ({
  GlassesRenderer: class {
    async init() { return true; }
    async showStatus(message: string) { return state.hud(message); }
    async displayText() { return undefined; }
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
    async cancelSession() { /* no-op */ }
    async approvePrompt(...args: unknown[]) { return state.approve(...args); }
    async *sendMessageEvents(...args: unknown[]) {
      state.send(...args);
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

async function boot() {
  document.body.innerHTML = '<div id="app"></div>';
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
  await import('../Main.ts');
  await vi.waitFor(() => expect(state.bridgeEvent).not.toBeNull());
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
    localStorage.clear();
    state.settings = null;
    state.authStore = null;
    state.bridgeEvent = null;
    state.startCount = 0;
    state.stopCount = 0;
    state.eventMode = 'text';
    state.transcribe.mockClear();
    state.send.mockClear();
    state.approve.mockClear();
    state.promptCard.mockClear();
    state.reset.mockClear();
    state.ttsStop.mockClear();
    state.hud.mockReset().mockResolvedValue(undefined);
    state.shutdown.mockClear();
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
      if (message === '🤔 Thinking...') await thinking;
    });
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('🤔 Thinking...'));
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
      if (message === '⏳ private old task') await pendingStatus;
    });
    state.eventMode = 'status';
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.hud).toHaveBeenCalledWith('⏳ private old task'));
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    releaseStatus();
    await vi.waitFor(() => expect(document.querySelector('.status-bar__text')?.textContent).toBe('Even app ready'));
    expect(document.querySelector('.glasses-preview__content')?.textContent).not.toContain('private old task');
  });

  it('clears visible chat and queued audio when an expired session fails to refresh', async () => {
    await boot();
    const store = currentAuthStore();
    await store.signIn({
      accessToken: 'expired', tokenType: 'Bearer', expiresAt: Date.now() - 1,
      refreshToken: 'old-refresh',
      binding: { issuer: 'https://hub.ci.computer/api/auth', clientId: 'ci-even' },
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
