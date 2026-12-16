import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '../config/Settings.ts';

const state = vi.hoisted(() => ({
  settings: null as Settings | null,
  bridgeEvent: null as ((event: unknown) => Promise<void>) | null,
  startCount: 0,
  stopCount: 0,
  transcribe: vi.fn(async () => 'private captured speech'),
  send: vi.fn(),
  approve: vi.fn(async (..._args: unknown[]) => true),
  promptCard: vi.fn(async () => undefined),
  hud: vi.fn(async (_message: string) => undefined),
  shutdown: vi.fn(async () => undefined),
  promptMode: false,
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
      if (state.promptMode) {
        yield { type: 'permission_prompt', id: 'old-prompt', tool: 'Bash', summary: 'private action', options: [
          { id: 'approve', label: 'Approve' }, { id: 'deny', label: 'Deny' },
        ] };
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

function bridgeEvent(): (event: unknown) => Promise<void> {
  if (!state.bridgeEvent) throw new Error('Main did not register bridge events');
  return state.bridgeEvent;
}

describe('Main turn binding', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    state.settings = null;
    state.bridgeEvent = null;
    state.startCount = 0;
    state.stopCount = 0;
    state.promptMode = false;
    state.transcribe.mockClear();
    state.send.mockClear();
    state.approve.mockClear();
    state.promptCard.mockClear();
    state.hud.mockReset().mockResolvedValue(undefined);
    state.shutdown.mockClear();
  });

  it('stops and discards audio captured for a previous backend before STT', async () => {
    const mic = await boot();
    mic.click();
    await vi.waitFor(() => expect(state.startCount).toBe(1));
    currentSettings().set({ baseUrl: 'https://new.example.test' });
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
    await vi.waitFor(() => expect(document.querySelector('.status-bar__text')?.textContent).toBe('Connected'));
    expect(state.send).not.toHaveBeenCalled();
  });

  it('clears an old permission card and blocks its approval after a recipient switch', async () => {
    await boot();
    state.promptMode = true;
    requiredElement('.chip').click();
    await vi.waitFor(() => expect(state.promptCard).toHaveBeenCalledOnce());
    currentSettings().set({ baseUrl: 'https://new.example.test' });
    expect(document.body.textContent).not.toContain('private action');
    const { OsEventTypeList } = await import('@evenrealities/even_hub_sdk');
    await bridgeEvent()({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } });
    expect(state.approve).not.toHaveBeenCalled();
  });
});
