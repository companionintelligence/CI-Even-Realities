/**
 * Main.ts
 *
 * App bootstrap for the CI Companion Even Hub app.
 *
 * Interaction flow:
 *  1. User long-presses G2 left touchbar or taps phone mic button → record from that source
 *  2. Release → STT transcribes audio
 *  3. Transcribed text sent to AI backend via ApiAdapter (streaming)
 *  4. Streamed response rendered on G2 display in real-time
 *  5. Ring tap navigates pages; root double-tap opens Even Hub's exit confirmation
 */

// Self-hosted Manrope (variable weight axis, the CI canon sans). Bundled woff2 is emitted as a
// same-origin asset by Vite, so it loads under the app's strict CSP
// (font-src 'self' data:) with NO Google Fonts / CDN request. Imported before
// styles.css so the @font-face rules register ahead of the token layer that
// references the "Manrope Variable" family via --font-sans.
import '@fontsource-variable/manrope';

import './ui/styles.css';
import './ui/conversations.css';

import {
  waitForEvenAppBridge,
  AudioInputSource,
} from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';

import { Settings, isDemoBridge, CES_WHISPER_MODEL, type BackendKind } from './config/Settings.ts';
import { launchConfig } from './config/LaunchOverrides.ts';
import { ApiAdapter } from './ai/ApiAdapter.ts';
import { CaptureError, MicCapture } from './audio/MicCapture.ts';
import { TTSPlayer } from './audio/TTSPlayer.ts';
import { SpeechHttpError, WhisperSTT } from './stt/WhisperSTT.ts';
import { GlassesRenderer, formatPromptCard } from './glasses/GlassesRenderer.ts';
import { companionMenuAction, companionMenuStatus } from './glasses/CompanionMenu.ts';
import { glassesInputAction, glassesMicAction } from './glasses/InputRouting.ts';
import { submitPromptDecision } from './glasses/PromptDecision.ts';
import { handleRootDoubleTap } from './glasses/RootGesture.ts';
import { StatusBar } from './ui/StatusBar.ts';
import { HomeView } from './ui/HomeView.ts';
import { fromConnectionResult, UNVERIFIED_HOME_CAPABILITIES } from './companion/HomeCapabilities.ts';
import { ChatView } from './ui/ChatView.ts';
import { ConversationView } from './ui/ConversationView.ts';
import { Conversations, currentTarget, sameTarget, targetLabel } from './companion/Conversations.ts';
import { HubDirectory, DirectoryUnavailable, type HubTarget, type HubConversation, type ConversationSummary } from './ai/HubDirectory.ts';
import { SettingsView, type AuthPanel } from './ui/SettingsView.ts';
import { OidcClient } from './auth/OidcClient.ts';
import { AuthStore } from './auth/AuthStore.ts';
import { localStoragePort, bridgeStoragePort } from './auth/StoragePort.ts';
import {
  captureTurnBinding,
  isTurnBindingCurrent,
  assertTurnBindingCurrent,
  type TurnBinding,
} from './auth/TurnBinding.ts';
import {
  OidcTokenProvider,
  StaticKeyProvider,
  type TokenProvider,
} from './auth/TokenProvider.ts';

/** This is the configured target, not proof of which model answered. */
function answerContext(kind: BackendKind): string {
  const target: Record<BackendKind, string> = {
    openai: 'API',
    'local-llm': 'LOCAL LLM',
    'claude-cli': 'CLAUDE CLI',
    'codex-cli': 'CODEX CLI',
    openclaw: 'OPENCLAW',
    opencode: 'OPENCODE',
    hermes: 'HERMES',
    memory: 'MEMORY',
    auto: 'AUTO ROUTE',
  };
  return `Target · ${target[kind]}`;
}

async function main(): Promise<void> {
  // ── State ─────────────────────────────────────────────────────────────────
  const settings = new Settings();
  const { config: effectiveCfg, untrustedBackendOverride } = launchConfig(
    settings.get(), window.location.search, import.meta.env.DEV
  );
  const adapter = new ApiAdapter(effectiveCfg);
  const tts = new TTSPlayer();

  // ── Authentication (CI-Portal OIDC) ─────────────────────────────────────────
  // "Sign in with Companion Intelligence": Authorization-Code + PKCE against the
  // CI-Portal Better-Auth IdP. The access token then replaces the static API key
  // as the Bearer sent to the backend. Tokens persist via localStorage in
  // browser mode and are upgraded to device-backed bridge storage once the Even
  // Hub bridge is available.
  const oidcConfigFromSettings = () => {
    const c = settings.get();
    return { issuer: c.oidcIssuer, clientId: c.oidcClientId, scope: c.oidcScope };
  };
  const oidcClient = new OidcClient(oidcConfigFromSettings(), localStoragePort);
  const authStore = new AuthStore(oidcClient, localStoragePort);
  await authStore.load();

  function applyOidcSettings(): void {
    oidcClient.updateConfig(oidcConfigFromSettings());
    void authStore.invalidateForCurrentConfig().catch(() => undefined);
  }

  let tokenProvider: TokenProvider = new StaticKeyProvider(() => '');
  function refreshTokenProvider(): void {
    const c = settings.get();
    if (!untrustedBackendOverride) adapter.updateConfig(c);
    tokenProvider =
      untrustedBackendOverride
        ? new StaticKeyProvider(() => '')
        : c.authMode === 'oidc'
        ? new OidcTokenProvider(authStore)
        : new StaticKeyProvider(() => settings.get().apiKey);
    adapter.setTokenProvider(tokenProvider);
  }

  // Complete an in-flight redirect login before anything sends a request.
  let redirectFailed = false;
  if (OidcClient.isCallback(window.location.search)) {
    try {
      const tokens = await oidcClient.completeLoginFromRedirect(window.location.search);
      await authStore.signIn(tokens);
      settings.set({ authMode: 'oidc' });
    } catch {
      redirectFailed = true;
    } finally {
      // Strip code/state so a reload can't replay the (already consumed) code.
      window.history.replaceState(
        {},
        '',
        window.location.origin + window.location.pathname
      );
    }
  }
  refreshTokenProvider();

  const authPanel: AuthPanel = {
    isSignedIn: () => authStore.isSignedIn(),
    getIdentity: () => authStore.getIdentity(),
    redirectFailed: () => redirectFailed,
    createSignInLink: () => oidcClient.createAuthorizeUrl(),
    signIn: async () => {
      redirectFailed = false;
      applyOidcSettings();
      await oidcClient.redirectToLogin();
    },
    signOut: async () => {
      clearPrivateConversation();
      try {
        await authStore.signOut();
      } finally {
        settings.set({ authMode: 'oidc' });
        refreshTokenProvider();
      }
    },
    completeManual: async (input: string) => {
      clearPrivateConversation();
      applyOidcSettings();
      const tokens = await oidcClient.completeLoginFromRedirect(input);
      await authStore.signIn(tokens);
      redirectFailed = false;
      settings.set({ authMode: 'oidc' });
      refreshTokenProvider();
    },
    applyConfig: () => {
      applyOidcSettings();
      refreshTokenProvider();
    },
  };

  /**
   * Glasses-side session id. Sent in chat-completion metadata so the hub can
   * correlate approve-POSTs with the in-flight agent process.
   */
  const newSessionId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `s-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  let sessionId = newSessionId();
  let sessionBinding: TurnBinding | null = null;
  let currentAbortController: AbortController | null = null;
  let activeTurnMarker: symbol | null = null;

  /** Currently displayed permission prompt, if any. */
  let activePrompt: {
    id: string;
    approveOption: string;
    denyOption: string;
    binding: TurnBinding;
    sessionId: string;
  } | null = null;

  // ── Root layout ───────────────────────────────────────────────────────────
  const root = document.getElementById('app')!;

  // Status bar
  const statusBar = new StatusBar(root);

  // Tab bar
  const tabBar = document.createElement('div');
  tabBar.className = 'tab-bar';

  const homeTab = document.createElement('button');
  homeTab.className = 'tab-bar__tab tab-bar__tab--active';
  homeTab.textContent = 'Chats';

  const chatTab = document.createElement('button');
  chatTab.className = 'tab-bar__tab';
  chatTab.textContent = 'Ask';

  const settingsTab = document.createElement('button');
  settingsTab.className = 'tab-bar__tab';
  settingsTab.textContent = 'Settings';

  tabBar.appendChild(homeTab);
  tabBar.appendChild(chatTab);
  tabBar.appendChild(settingsTab);
  root.appendChild(tabBar);

  // View container
  const viewContainer = document.createElement('div');
  viewContainer.style.flex = '1';
  viewContainer.style.overflow = 'hidden';
  viewContainer.style.display = 'flex';
  viewContainer.style.flexDirection = 'column';
  root.appendChild(viewContainer);

  // Views
  let menuCapabilities = { ...UNVERIFIED_HOME_CAPABILITIES };
  const homeView = new HomeView(viewContainer, showChat, showSettings, showMemory);
  const chatView = new ChatView(viewContainer, statusBar);
  const settingsView = new SettingsView(viewContainer, settings, adapter, authPanel);
  const conversations = new Conversations();
  let targets: HubTarget[] = [];
  let lastRows: ConversationSummary[] = [];
  let directoryVersion = 0;
  let detailVersion = 0;
  let switchingChat = false;
  let archiveEnabled = false;
  let directoryChecked = false;
  let lensPicker: { items: HubTarget[]; index: number; binding: TurnBinding } | undefined;
  const inbox = new ConversationView(viewContainer, currentTarget(settings.get()), {
    start: (target) => selectConversation(target),
    open: row => { void openConversation(row); },
    refresh: () => { void refreshDirectory(); },
    settings: showSettings, guide: showGuide, ask: showChat,
  });
  settingsView.onChooseTarget(showPicker);
  statusBar.onChooseTarget(showPicker);
  homeView.hide();
  function renderInbox(): void {
    const current = currentTarget(settings.get());
    const route = targets.find(t => sameTarget(t, current)) ?? current;
    statusBar.setModel(route.kind === 'local-llm' ? targetLabel(route) : route.label);
    inbox.update(route, sessionId, conversations.rows(), targets);
  }
  function conversationIdentity(): string {
    const c = settings.get();
    return JSON.stringify([
      c.baseUrl, c.backendKind, c.model, c.authMode, c.apiKey, c.apiMode, c.useMemory,
      c.oidcIssuer, c.oidcClientId, c.oidcScope,
      authStore.getSessionEpoch(),
    ]);
  }
  function clearPrivateConversation(): void {
    lensPicker = undefined;
    directoryVersion++;
    detailVersion++;
    if (!switchingChat) {
      conversations.clear();
      lastRows = [];
      inbox.clear(currentTarget(settings.get()));
      targets = [];
      archiveEnabled = directoryChecked = false;
    }
    currentAbortController?.abort();
    currentAbortController = null;
    activeTurnMarker = null;
    sessionBinding = null;
    activePrompt = null;
    settingsView.invalidateConnection();
    adapter.clearHistory();
    tts.stop();
    chatView.clearConversation();
    chatView.setProcessingState(false);
    statusBar.setStatus(bridge ? 'connected' : 'disconnected');
    // Remove an old owner's permission card from the physical display too.
    void renderer?.resetSession().catch(() => undefined);
    renderInbox();
  }
  let displayedIdentity = conversationIdentity();
  settings.subscribe(() => {
    const next = conversationIdentity();
    if (next !== displayedIdentity) {
      displayedIdentity = next;
      clearPrivateConversation();
    } else if (sessionBinding && !activeCapture && !activeTurnMarker && !micProcessing && !activePrompt) {
      sessionBinding = captureTurnBinding(settings, tokenProvider);
    }
  });
  authStore.subscribeSessionChanges(() => {
    const next = conversationIdentity();
    if (next !== displayedIdentity) {
      displayedIdentity = next;
      clearPrivateConversation();
      settingsView.refreshAccount();
      // A failed refresh invalidates the pending directory read. That read
      // can no longer update the inbox, so provide the recovery action here.
      if (!untrustedBackendOverride && settings.get().authMode === 'oidc' && !authStore.isSignedIn()) {
        inbox.announce('Sign in to see your Hub chats.', true);
      }
    }
  });
  settingsView.onConnectionTested((result) => {
    menuCapabilities = fromConnectionResult(result);
    homeView.updateCapabilities(menuCapabilities);
  });
  settingsView.onConnectionInvalidated(() => {
    menuCapabilities = { ...UNVERIFIED_HOME_CAPABILITIES };
    homeView.updateCapabilities(menuCapabilities);
  });

  chatView.hide();
  settingsView.hide();

  function showHome(): Promise<void> {
    lensPicker = undefined;
    homeTab.classList.add('tab-bar__tab--active');
    chatTab.classList.remove('tab-bar__tab--active');
    settingsTab.classList.remove('tab-bar__tab--active');
    homeView.hide();
    inbox.show();
    renderInbox();
    chatView.hide();
    settingsView.hide();
    return refreshDirectory();
  }
  function showPicker(): Promise<void> {
    const loading = showHome();
    inbox.showPicker();
    return loading;
  }
  function showGuide(): void {
    lensPicker = undefined;
    inbox.hide();
    homeView.show();
  }
  function showChat(): void {
    lensPicker = undefined;
    inbox.hide();
    detailVersion++;
    homeTab.classList.remove('tab-bar__tab--active');
    chatTab.classList.add('tab-bar__tab--active');
    settingsTab.classList.remove('tab-bar__tab--active');
    homeView.hide();
    chatView.show();
    settingsView.hide();
  }
  function showSettings(): void {
    lensPicker = undefined;
    inbox.hide();
    detailVersion++;
    homeTab.classList.remove('tab-bar__tab--active');
    settingsTab.classList.add('tab-bar__tab--active');
    chatTab.classList.remove('tab-bar__tab--active');
    homeView.hide();
    settingsView.show();
    chatView.hide();
  }

  // A stale network reply cannot repopulate a different owner's inbox.
  function directoryFor(binding: TurnBinding): HubDirectory {
    return new HubDirectory(settings.get(), binding.provider,
      () => isTurnBindingCurrent(binding, settings, tokenProvider));
  }
  function isListed(target: HubTarget): boolean {
    return targets.some(row => sameTarget(row, target) ||
      (isDemoBridge(settings.get().baseUrl) && row.kind === 'local-llm' &&
        target.kind === row.kind && target.model === 'ci-companion' && row.model === 'ci-companion:latest'));
  }

  async function refreshDirectory(): Promise<void> {
    const cfg = settings.get();
    const version = ++directoryVersion;
    const binding = captureTurnBinding(settings, tokenProvider);
    const current = () => version === directoryVersion && isTurnBindingCurrent(binding, settings, tokenProvider);
    if (untrustedBackendOverride || (cfg.authMode === 'oidc' && !authStore.isSignedIn())) {
      inbox.announce(untrustedBackendOverride ? 'Simulator connection' : 'Sign in to see your Hub chats.', true);
      return;
    }
    if (cfg.authMode !== 'oidc' && cfg.backendKind === 'openai') {
      inbox.announce('Direct API connection. Open Settings to connect a Hub.', true);
      return;
    }
    inbox.announce('Checking your Hub…');
    const directory = directoryFor(binding);
    try {
      const result = await directory.targets();
      if (!current()) return;
      targets = result;
      directoryChecked = true;
      renderInbox();
      if (cfg.authMode === 'oidc') {
        const rows = await directory.conversations().catch(() => null);
        if (!current()) return;
        if (!rows) {
          archiveEnabled = false;
          conversations.sync([]);
          lastRows = [];
          renderInbox();
          inbox.announce('Showing chats from this app session. Hub history unavailable.');
          return;
        }
        archiveEnabled = true;
        lastRows = rows;
        conversations.sync(rows);
        const id = inbox.viewing;
        if (id && rows.some(row => row.id === id)) {
          const navigation = inbox.navigation;
          const thread = await directory.conversation(id).catch(() => null);
          if (!current()) return;
          if (thread && navigation === inbox.navigation) inbox.refreshDetail(thread);
        }
      }
      inbox.announce(!isListed(currentTarget(cfg))
        ? targetLabel(currentTarget(cfg)) + ' isn’t listed. Choose another destination.'
        : cfg.authMode === 'oidc' ? '' : 'Chats from this app session only.');
      renderInbox();
      if (archiveEnabled) scheduleRefresh(version);
    } catch (e) {
      if (!current()) return;
      archiveEnabled = false;
      conversations.sync([]);
      // Bridge 0.1.1 has no directory and may silently substitute a different
      // backend. Permit only the known local route on this specific demo Hub.
      if (e instanceof DirectoryUnavailable && isDemoBridge(cfg.baseUrl)) {
        const result = await adapter.testConnection().catch(() => undefined);
        if (!current()) return;
        targets = result?.hub?.kinds.includes('local-llm')
          ? [{ kind: 'local-llm', model: 'ci-companion', label: 'Companion' }] : [];
        directoryChecked = true;
        inbox.announce(isListed(currentTarget(cfg))
          ? 'This Hub supports local chat. History stays in this app session.'
          : 'Choose Companion. This Hub has no agent directory.');
      } else {
        targets = [];
        directoryChecked = true;
        inbox.announce('Hub directory unavailable. Check the connection and refresh.', true);
      }
      renderInbox();
    }
  }

  function scheduleRefresh(version: number): void {
    window.setTimeout(async () => {
      if (version !== directoryVersion || !inbox.visible || !inbox.el.isConnected ||
          document.hidden || !archiveEnabled) return;
      const binding = captureTurnBinding(settings, tokenProvider);
      const current = () => version === directoryVersion && isTurnBindingCurrent(binding, settings, tokenProvider);
      try {
        const directory = directoryFor(binding);
        const navigation = inbox.navigation;
        const rows = await directory.conversations();
        if (!current()) return;
        const id = inbox.viewing;
        const detail = rows.find(row => row.id === id);
        const prior = lastRows.find(row => row.id === id);
        if (JSON.stringify(rows) !== JSON.stringify(lastRows)) {
          conversations.sync(rows);
          lastRows = rows;
          renderInbox();
        }
        if (detail && (detail.updatedAt !== prior?.updatedAt || detail.status !== prior?.status)
            && inbox.visible && navigation === inbox.navigation) {
          const chat = await directory.conversation(detail.id);
          if (!current()) return;
          if (inbox.visible && navigation === inbox.navigation) inbox.refreshDetail(chat);
        }
        scheduleRefresh(version);
      } catch {
        if (current()) inbox.announce('Live updates paused. Refresh to reconnect.');
      }
    }, 6000);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && inbox.visible && inbox.el.isConnected) void refreshDirectory();
  });

  async function openConversation(row: ConversationSummary): Promise<void> {
    if (row.id === sessionId && activeTurnMarker) { showChat(); return; }
    const request = ++detailVersion;
    const navigation = inbox.navigation;
    const binding = captureTurnBinding(settings, tokenProvider);
    const current = () => request === detailVersion && inbox.visible && navigation === inbox.navigation &&
      isTurnBindingCurrent(binding, settings, tokenProvider);
    let thread = conversations.getLocal(row.id);
    if (conversations.fromHub(row.id)) {
      try {
        thread = await directoryFor(binding).conversation(row.id);
      } catch {
        if (current()) inbox.announce('Couldn’t open this chat. Refresh to check your Hub.');
        return;
      }
    }
    if (!current() || !thread || !sameTarget(row, thread) || row.useMemory !== thread.useMemory) return;
    if (thread.status === 'active' || (activeTurnMarker && !canLeaveStream() && !inbox.viewing)) {
      inbox.showDetail(thread);
      return;
    }
    if (thread.useMemory !== settings.get().useMemory) {
      inbox.showDetail(thread);
      inbox.announce('This chat uses a different Memory setting. Match it in Settings to continue.', true);
      return;
    }
    selectConversation({ kind: thread.kind, model: thread.model, label: targetLabel(thread) }, thread);
  }

  // A Hub-owned SSE turn keeps running when its viewer detaches. Local
  // recording, non-streaming turns and permission prompts cannot be detached.
  function canLeaveStream(): boolean {
    const cfg = settings.get();
    return archiveEnabled && cfg.streaming && conversations.fromHub(sessionId) &&
      ['local-llm', 'openai', 'hermes', 'openclaw', 'opencode'].includes(cfg.backendKind);
  }

  function selectConversation(target: HubTarget, thread?: HubConversation): void {
    if (target.kind === 'opencode' && settings.get().useMemory) {
      inbox.announce('Turn off Memory augmentation before using OpenCode.', true);
      return;
    }
    if (activeCapture || micProcessing || activePrompt || (activeTurnMarker && !canLeaveStream())) {
      inbox.announce('Finish the current turn before changing the G2 destination.');
      return;
    }
    if (!isListed(target) || untrustedBackendOverride) {
      if (thread) inbox.showDetail(thread);
      inbox.announce('This destination isn’t listed. Refresh your Hub before continuing.');
      return;
    }
    switchingChat = true;
    try {
      const cfg = settings.get();
      if (!sameTarget(target, currentTarget(cfg)) || cfg.apiMode !== 'completions') {
        settings.set({ backendKind: target.kind, model: target.model, apiMode: 'completions' });
        adapter.updateConfig(settings.get());
        settingsView.refresh();
      } else {
        // Invalidate pending SDK callbacks even on a same-model switch.
        if (activeTurnMarker) settings.set({});
        clearPrivateConversation();
      }
    } finally { switchingChat = false; }
    sessionId = thread?.id ?? newSessionId();
    sessionBinding = captureTurnBinding(settings, tokenProvider);
    if (thread) {
      conversations.remember(thread);
      adapter.restoreConversation(thread.messages);
    }
    chatView.showConversation((thread?.messages ?? []).map(m => ({...m, timestamp: new Date(m.timestamp)})));
    renderInbox();
    showChat();
    const selectedBinding = sessionBinding;
    void safeHud(() => showHudStatus('Hold to ask', targetLabel(target).slice(0, 30), selectedBinding));
  }

  async function drawLensPicker(): Promise<void> {
    const picker = lensPicker;
    if (!picker || !isTurnBindingCurrent(picker.binding, settings, tokenProvider)) return;
    const target = picker.items[picker.index];
    const name = targetLabel(target).replace(/[\r\n]/g, ' ').slice(0, 38);
    const count = (picker.index + 1) + ' / ' + picker.items.length;
    await safeHud(() => showHudStatus(name + '\nSwipe to browse · Tap for new chat', count, picker.binding));
  }

  /** The Home handoff selects the existing Hub Memory route for the next turn. */
  function showMemory(): void {
    const memory = targets.find(target => target.kind === 'memory');
    if (memory) { selectConversation(memory); return; }
    if (isDemoBridge(settings.get().baseUrl)) { showPicker(); return; }
    if (untrustedBackendOverride || menuCapabilities.ask !== 'route-verified' ||
        menuCapabilities.memory !== 'route-advertised') {
      showSettings();
      return;
    }
    if (settings.get().backendKind !== 'memory') {
      settings.set({ backendKind: 'memory' });
      adapter.updateConfig(settings.get());
      settingsView.refresh();
    }
    showChat();
  }

  homeTab.addEventListener('click', showHome);
  chatTab.addEventListener('click', showChat);
  settingsTab.addEventListener('click', showSettings);

  // Deep-link via ?screen=ask|settings|prompt — used by the simulator's
  // automation API to capture portal screenshots without manual clicks.
  // The `prompt` variant fires after the SDK bridge is ready (below).
  const params = new URLSearchParams(window.location.search);
  const screen = params.get('screen');
  if (redirectFailed || screen === 'settings') showSettings();
  else if (screen === 'ask' || screen === 'prompt' || screen === 'stream') showChat();

  // Even can start the WebView offscreen, where animations are paused.
  document.getElementById('splash')?.remove();

  // Update model display in status bar
  renderInbox();

  // ── SDK Bridge ────────────────────────────────────────────────────────────
  let bridge: EvenAppBridge | null = null;
  let glassesMic: MicCapture | null = null;
  let phoneMic: MicCapture | null = null;
  let renderer: GlassesRenderer | null = null;
  type MicSource = 'glasses' | 'phone';
  let activeCapture: {
    source: MicSource;
    mic: MicCapture;
    ready: Promise<void>;
    binding: TurnBinding;
  } | null = null;
  let micProcessing = false;

  try {
    bridge = await waitForEvenAppBridge();
    homeView.setBridgeReady(true);
    statusBar.connectBridge(bridge);
    statusBar.setStatus('connected');

    // Upgrade token persistence to device-backed bridge storage and pick up a
    // session saved on a previous on-device launch, then re-sync the provider.
    const activeBridge = bridge;
    try {
      await authStore.useStorage(
        bridgeStoragePort({
          setLocalStorage: (k, v) => activeBridge.setLocalStorage(k, v),
          getLocalStorage: (k) => activeBridge.getLocalStorage(k),
        })
      );
      refreshTokenProvider();
      settingsView.refresh();
      renderInbox();
    } catch (e) {
      console.warn('Auth storage upgrade failed:', e);
    }

    glassesMic = new MicCapture(bridge, AudioInputSource.Glasses);
    phoneMic = new MicCapture(bridge, AudioInputSource.Phone);

    const display = new GlassesRenderer(bridge);
    renderer = display;
    const startupBinding = captureTurnBinding(settings, tokenProvider);
    // Subscribe to gestures immediately, including when startup fails and a
    // later text write recovers the display. The renderer queues the artwork.
    void display.init({ ready: true }).catch(() => false).then(ready => {
      if (!isTurnBindingCurrent(startupBinding, settings, tokenProvider)) return;
      if (!ready) {
        statusBar.setHudDegraded(true);
        chatView.updateGlassesPreview('Display unavailable', '');
      } else if (display.readyPageActive) {
        chatView.updateGlassesPreview('Hold to ask', '', display.readyImageShown);
      }
    });

    // `?screen=prompt` — render a synthetic permission_prompt card so the
    // simulator can capture portal screenshots. Development builds only.
    if (import.meta.env.DEV && screen === 'prompt') {
      activePrompt = {
        id: 'demo-prompt',
        approveOption: 'approve',
        denyOption: 'deny',
        binding: captureTurnBinding(settings, tokenProvider),
        sessionId,
      };
      const demoCard = {
        tool: 'Bash',
        summary: 'Run `npm test` in /repo/companion?',
      };
      await safeHud(async () => {
        await display.displayPromptCard(demoCard);
        if (!isTurnBindingCurrent(startupBinding, settings, tokenProvider)) return;
        statusBar.setHudDegraded(false);
        chatView.updateGlassesPreview(formatPromptCard(demoCard), 'ACTION / REVIEW');
      });
    }
    // `?screen=stream&q=<text>` — fire a real query through the configured
    // backend on boot so the simulator can capture a mid-stream HUD frame.
    if (import.meta.env.DEV && untrustedBackendOverride && screen === 'stream') {
      const q = params.get('q') ?? 'What is bluetooth low energy in one short sentence?';
      // Defer slightly so the bridge has settled before we kick off the stream.
      setTimeout(() => { void sendToAI(q); }, 250);
    }

    // ── Ring / touchbar gesture handling ──────────────────────────────────
    bridge.onEvenHubEvent(async (event) => {
      if (event.menuItemClickEvent) {
        const menuAction = companionMenuAction(event);
        // A menu click is not a page tap, approval, or mic event. Keep a
        // pending action or recording visible rather than replacing its card.
        if (menuAction && !activePrompt && !activeCapture && !micProcessing && !activeTurnMarker) {
          lensPicker = undefined;
          const menuBinding = captureTurnBinding(settings, tokenProvider);
          if (menuAction === 'agents') {
            if (!untrustedBackendOverride && settings.get().authMode === 'oidc' && !authStore.isSignedIn()) {
              showSettings();
              await safeHud(() => showHudStatus('Sign in on your phone', 'Agents'));
              return;
            }
            const loading = showPicker();
            const navigation = inbox.navigation;
            const picker = { items: [] as HubTarget[], index: 0, binding: menuBinding };
            lensPicker = picker;
            if (!targets.length) {
              await Promise.all([
                loading,
                safeHud(() => showHudStatus('Finding agents and models…', 'Agents', menuBinding)),
              ]);
              if (lensPicker !== picker) return;
              if (!isTurnBindingCurrent(menuBinding, settings, tokenProvider) ||
                  !inbox.visible || inbox.navigation !== navigation || inbox.el.dataset.mode !== 'picker') {
                lensPicker = undefined;
                return;
              }
            }
            const items = targets.filter(t => t.kind !== 'opencode' || !settings.get().useMemory);
            if (!items.length) {
              lensPicker = undefined;
              await safeHud(() => showHudStatus('Check Hub access on phone', 'Agents', menuBinding));
              return;
            }
            const current = currentTarget(settings.get());
            picker.items = items;
            picker.index = Math.max(0, items.findIndex(t => sameTarget(t, current)));
            await drawLensPicker();
            return;
          }
          const selectedBackend = untrustedBackendOverride
            ? effectiveCfg.backendKind
            : settings.get().backendKind;
          const status = companionMenuStatus(menuAction, menuCapabilities, selectedBackend);
          await safeHud(async () => {
            if (!isTurnBindingCurrent(menuBinding, settings, tokenProvider)) return;
            if (!renderer) return;
            await renderer.displayText(status.message, status.context);
            if (!isTurnBindingCurrent(menuBinding, settings, tokenProvider)) return;
            statusBar.setHudDegraded(false);
            chatView.updateGlassesPreview(status.message, status.context);
          });
        }
        return;
      }
      const inputAction = glassesInputAction(event);
      const micAction = glassesMicAction(event);

      // The Agents menu selects a new destination. Never record, submit a
      // question or approve a tool from the selection gesture.
      if (lensPicker && !activePrompt) {
        const picker = lensPicker;
        if (!isTurnBindingCurrent(picker.binding, settings, tokenProvider) ||
            !inbox.visible || inbox.el.dataset.mode !== 'picker') {
          lensPicker = undefined;
        } else if (!picker.items.length && inputAction !== 'doubleClick') {
          // Consume early holds and taps until there is a destination on the lenses.
          return;
        } else if (inputAction === 'scrollUp' || inputAction === 'scrollDown') {
          picker.index = (picker.index + (inputAction === 'scrollDown' ? 1 : -1) + picker.items.length) % picker.items.length;
          await drawLensPicker();
          return;
        } else if (inputAction === 'click') {
          lensPicker = undefined;
          const selected = picker.items[picker.index];
          if (isListed(selected)) selectConversation(selected);
          else await safeHud(() => showHudStatus('Refresh on your phone', 'Agents', picker.binding));
          return;
        } else if (micAction) return;
        else if (inputAction === 'doubleClick') lensPicker = undefined;
      }

      // Tap (click) — DENY active prompt if one is showing, else next page.
      // Deny on single-tap is deliberate: an accidental brush of the touchbar
      // must never approve an agent action (e.g. a Bash command). A denial is
      // recoverable — the agent can simply re-ask.
      if (inputAction === 'click') {
        if (activePrompt && !isTurnBindingCurrent(activePrompt.binding, settings, tokenProvider)) {
          activePrompt = null;
        }
        if (activePrompt) {
          await respondToPrompt(activePrompt.denyOption, '🚫 Denied');
        } else {
          await renderer?.nextPage();
        }
      }

      // Double-click — APPROVE an active prompt with a deliberate gesture;
      // otherwise open the Even Hub system exit confirmation on the root page.
      if (inputAction === 'doubleClick') {
        if (activePrompt && !isTurnBindingCurrent(activePrompt.binding, settings, tokenProvider)) {
          activePrompt = null;
        }
        await handleRootDoubleTap(activeBridge, activePrompt, (optionId) =>
          respondToPrompt(optionId, '✅ Approved')
        );
      }

      // Scroll up → previous page
      if (inputAction === 'scrollUp') {
        await renderer?.prevPage();
      }

      // Scroll down → next page
      if (inputAction === 'scrollDown') {
        await renderer?.nextPage();
      }

      // Only a native long-press starts G2 capture. Foreground events also
      // fire when the OS menu opens/closes and must not activate the mic.
      if (micAction === 'start') {
        await handleMicStart('glasses');
      }

      // The paired release stops only glasses capture.
      if (micAction === 'stop') {
        await handleMicStop('glasses');
      }
    });
  } catch (err) {
    console.warn('Even Hub bridge not available — running in browser mode', err);
    homeView.setBridgeReady(false);
    statusBar.setStatus('disconnected');
    chatView.updateGlassesPreview('Glasses not connected', 'OFFLINE');
  }

  // Resolve the account before reading private Hub data. Discovery must never
  // delay subscription to physical touchbar events.
  if (inbox.visible) void refreshDirectory();

  // ── Voice pipeline ────────────────────────────────────────────────────────
  /**
   * Fire a HUD update without letting a render failure break the app flow.
   * The phone webview is the source of truth; the glasses display is
   * best-effort (the SDK can hand back a bridge whose container calls fail,
   * e.g. in plain-browser mode).
   */
  async function safeHud(update: () => Promise<unknown> | undefined): Promise<void> {
    try {
      await update();
    } catch (e) {
      console.warn('Glasses HUD update failed — continuing phone-only:', e);
    }
  }

  /** Keep the phone preview aligned only after an SDK status write succeeds. */
  async function showHudStatus(message: string, context: string, binding?: TurnBinding): Promise<void> {
    if (binding && !isTurnBindingCurrent(binding, settings, tokenProvider)) return;
    if (!renderer) return;
    await renderer.showStatus(message, context);
    if (binding && !isTurnBindingCurrent(binding, settings, tokenProvider)) return;
    statusBar.setHudDegraded(false);
    chatView.updateGlassesPreview(message, context);
  }

  function checkDestination(): boolean {
    const cfg = settings.get();
    if (untrustedBackendOverride) return true;
    if (cfg.authMode === 'oidc' && !authStore.isSignedIn()) {
      chatView.setMicState('idle');
      statusBar.setStatus(bridge ? 'connected' : 'disconnected');
      const binding = captureTurnBinding(settings, tokenProvider);
      void safeHud(() => showHudStatus('Sign in on your phone', '', binding));
      settingsView.refresh();
      showSettings();
      return false;
    }
    if (!isDemoBridge(cfg.baseUrl)) return true;
    const target = currentTarget(cfg);
    if (directoryChecked ? isListed(target) && !(cfg.backendKind === 'opencode' && cfg.useMemory)
      : cfg.backendKind === 'local-llm' && ['ci-companion', 'ci-companion:latest'].includes(cfg.model)) return true;
    const message = target.label.slice(0, 28) + ' unavailable. Choose on phone.';
    chatView.setMicState('idle');
    statusBar.setStatus(bridge ? 'connected' : 'disconnected');
    const binding = captureTurnBinding(settings, tokenProvider);
    void safeHud(() => showHudStatus(message, '', binding));
    showPicker();
    inbox.announce(message);
    return false;
  }

  async function handleMicStart(source: MicSource): Promise<void> {
    if (activeCapture || micProcessing) return;
    if (activePrompt || activeTurnMarker || !checkDestination()) {
      chatView.setMicState('idle');
      return;
    }
    const mic = source === 'glasses' ? glassesMic : phoneMic;
    if (!mic) {
      chatView.setMicState('idle');
      statusBar.setStatus('disconnected');
      chatView.addMessage({
        role: 'system',
        content: 'Voice capture requires the Even Hub app on a phone.',
        timestamp: new Date(),
      });
      return;
    }
    const binding = captureTurnBinding(settings, tokenProvider);
    if (source === 'glasses') showChat();
    chatView.voiceFeedback(source === 'glasses' ? 'G2 hold detected · Waiting for audio' : 'Starting phone microphone…');
    let opened = false;
    let received = false;
    const indicateAudio = () => {
      received = true;
      if (!opened || activeCapture?.binding !== binding) return;
      chatView.voiceFeedback(source === 'glasses' ? 'Listening on G2 · Release to send' : 'Listening on phone · Tap to send');
      void safeHud(() => showHudStatus(
        source === 'phone' ? 'Listening on phone…' : 'Listening on G2…', '', binding
      ));
    };
    const capture = { source, mic, binding, ready: mic.startCapture(indicateAudio) };
    activeCapture = capture;
    try {
      await capture.ready;
      if (activeCapture !== capture) return;
      if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) {
        await capture.mic.stopCapture().catch(() => undefined);
        activeCapture = null;
        chatView.setMicState('idle');
        return;
      }
      statusBar.setStatus('recording');
      chatView.setMicState('recording');
      opened = true;
      if (received) indicateAudio();
      else void safeHud(() => showHudStatus('Waiting for mic…', '', binding));
    } catch {
      if (activeCapture !== capture) return;
      activeCapture = null;
      statusBar.setStatus('connected');
      chatView.setMicState('idle');
      if (isTurnBindingCurrent(binding, settings, tokenProvider)) chatView.voiceFeedback('Check mic access in Even');
      await safeHud(() => showHudStatus('Check mic access in Even', '', binding));
    }
  }

  async function handleMicStop(source?: MicSource): Promise<void> {
    const capture = activeCapture;
    if (!capture || (source && capture.source !== source)) return;
    activeCapture = null;
    micProcessing = true;

    statusBar.setStatus('processing');
    chatView.setMicState('idle');
    chatView.setProcessingState(true);
    let userText = '';
    let stage: 'start' | 'stop' | 'speech' = 'start';
    try {
      await capture.ready;
      stage = 'stop';
      // Always stop an already-started microphone, even after an account or
      // backend switch. Discard its audio before any STT request in that case.
      // Release the microphone before waiting for another BLE display write.
      const audioBuffer = await capture.mic.stopCapture(250);
      assertTurnBindingCurrent(capture.binding, settings, tokenProvider);
      stage = 'speech';
      chatView.voiceFeedback('Audio received · Transcribing…');
      void safeHud(() => showHudStatus('Transcribing…', '', capture.binding));
      const cfg = settings.get();
      const model = isDemoBridge(cfg.baseUrl) ? CES_WHISPER_MODEL : undefined;
      const whisper = new WhisperSTT(cfg.baseUrl, cfg.apiKey, model, capture.binding.provider, cfg.authMode,
        () => isTurnBindingCurrent(capture.binding, settings, tokenProvider));
      userText = await whisper.transcribe(audioBuffer, 'wav');
      assertTurnBindingCurrent(capture.binding, settings, tokenProvider);
    } catch (e) {
      if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) return;
      const label = capture.source === 'glasses' ? 'G2' : 'phone';
      let message = 'Voice upload failed. Check Hub';
      if (stage === 'start') message = 'Check mic access in Even';
      if (stage === 'stop') message = 'Mic stop failed. Reopen Even';
      if (e instanceof CaptureError) {
        message = {
          empty: `No ${label} audio. Check mic access`,
          short: capture.source === 'glasses' ? 'Hold until you finish speaking' : 'Record a longer question',
          invalid: 'Incomplete audio. Try again',
          source: `Wrong mic. Reopen ${label} audio`,
          stop: 'Mic stop failed. Reopen Even',
        }[e.reason];
      } else if (e instanceof SpeechHttpError) {
        message = e.status === 401 || e.status === 403 ? 'Sign in again on your phone' : `Speech service error ${e.status}`;
      } else if (stage === 'speech' && e instanceof SyntaxError) {
        message = 'Invalid speech response';
      }
      chatView.voiceFeedback(message);
      await safeHud(() => showHudStatus(message, '', capture.binding));
      if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) return;
      statusBar.setStatus('connected');
      chatView.setProcessingState(false);
      return;
    } finally {
      micProcessing = false;
    }

    if (!userText.trim()) {
      chatView.voiceFeedback('No speech detected');
      await safeHud(() => showHudStatus('No speech detected', '', capture.binding));
      if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) return;
      statusBar.setStatus('connected');
      chatView.setProcessingState(false);
      return;
    }

    if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) {
      chatView.setProcessingState(false);
      return;
    }
    chatView.voiceFeedback('Transcribed · Waiting for a reply');
    await sendToAI(userText, capture.binding);
  }

  async function sendToAI(userText: string, inheritedBinding?: TurnBinding): Promise<void> {
    if (activePrompt || activeCapture || micProcessing || activeTurnMarker || !checkDestination()) {
      if (inheritedBinding) chatView.setProcessingState(false);
      return;
    }
    const binding = inheritedBinding ?? captureTurnBinding(settings, tokenProvider);
    if (!isTurnBindingCurrent(binding, settings, tokenProvider)) return;
    const turnMarker = Symbol('g2-turn');
    activeTurnMarker = turnMarker;
    const turnConfig = untrustedBackendOverride ? effectiveCfg : settings.get();
    // Keep the selected target label tied to this turn even if Settings
    // changes while its stream is still in flight.
    const selectedKind = turnConfig.backendKind;
    // Agent Hub's startTurn replaces the previous turn atomically. A separate
    // session-wide cancel can overtake this POST and kill the NEW response.
    currentAbortController?.abort();
    if (!sessionBinding || !isTurnBindingCurrent(sessionBinding, settings, tokenProvider)) {
      sessionId = newSessionId();
      sessionBinding = binding;
      adapter.clearHistory();
      activePrompt = null;
    }
    const turnSessionId = sessionId;
    if (!inheritedBinding) chatView.voiceFeedback();
    chatView.setProcessingState(true);
    currentAbortController = new AbortController();
    const { signal } = currentAbortController;
    statusBar.setStatus('thinking');
    activePrompt = null;
    try {
      await showHudStatus('Thinking…', '', binding);
    } catch (e) {
      console.error('Failed to update glasses thinking status:', e);
    }
    if (signal.aborted || !isTurnBindingCurrent(binding, settings, tokenProvider)) {
      if (activeTurnMarker === turnMarker) {
        activeTurnMarker = null;
        currentAbortController = null;
        statusBar.setStatus(bridge ? 'connected' : 'disconnected');
        chatView.setProcessingState(false);
      }
      return;
    }

    conversations.begin(turnSessionId, turnConfig, userText);
    renderInbox();
    chatView.addMessage({
      role: 'user',
      content: userText,
      timestamp: new Date(),
    });

    chatView.addMessage({
      role: 'assistant',
      content: '…',
      timestamp: new Date(),
    });

    let fullResponse = '';
    let lastDisplayFlush = 0;
    const DISPLAY_THROTTLE_MS = 150;

    // Tracks whether the *most recent* flush in THIS turn failed, purely to
    // avoid spamming the console on every throttled tick — the status bar
    // itself is always synced to the actual outcome below (it's a persistent
    // indicator that must reflect reality across turn boundaries, not just
    // within this turn's local state). Unlike the old permanent-for-the-turn
    // latch, each tick still retries — a BLE hiccup can clear mid-turn
    // (GlassesRenderer itself now also retries internally before a call here
    // ever fails) and the HUD should resume updating on its own.
    let hudDegradedThisTurn = false;
    async function flushGlasses(force = false): Promise<void> {
      assertTurnBindingCurrent(binding, settings, tokenProvider);
      if (!renderer || activePrompt) return;
      const now = Date.now();
      if (!force && now - lastDisplayFlush < DISPLAY_THROTTLE_MS) return;
      lastDisplayFlush = now;
      try {
        const context = isListed(currentTarget(turnConfig))
          ? targetLabel({kind: selectedKind, model: turnConfig.model}).slice(0, 30)
          : answerContext(selectedKind);
        await renderer.displayText(fullResponse, context);
        assertTurnBindingCurrent(binding, settings, tokenProvider);
        chatView.updateGlassesPreview(fullResponse, context);
        hudDegradedThisTurn = false;
        statusBar.setHudDegraded(false);
      } catch (e) {
        if (!isTurnBindingCurrent(binding, settings, tokenProvider)) throw e;
        // A HUD render failure must never kill the conversation: the phone
        // webview still shows the streamed answer. Seen live when the SDK
        // resolves a bridge in a plain browser whose container calls then
        // fail ("both textContainerUpgrade and rebuildPageContainer failed").
        if (!hudDegradedThisTurn) {
          console.warn('Glasses HUD render failed — continuing phone-only:', e);
        }
        hudDegradedThisTurn = true;
        statusBar.setHudDegraded(true);
      }
    }

    try {
      // Read settings at call time so a mid-session toggle takes effect on
      // the very next message. `use_memory` asks the hub to recall from
      // Companion Memory before replying and save the exchange back after.
      const stream = adapter.sendMessageEvents(userText, signal, {
        session_id: turnSessionId,
        use_memory: turnConfig.useMemory,
      }, () => assertTurnBindingCurrent(binding, settings, tokenProvider));

      for await (const evt of stream) {
        if (signal.aborted) return;
        assertTurnBindingCurrent(binding, settings, tokenProvider);
        if (evt.type === 'text') {
          fullResponse += evt.delta;
          chatView.updateLastAssistantMessage(fullResponse);
          await flushGlasses();
        } else if (evt.type === 'agent_status') {
          const label = evt.label ?? evt.kind;
          await safeHud(() => showHudStatus(label, evt.kind.toUpperCase(), binding));
          assertTurnBindingCurrent(binding, settings, tokenProvider);
          statusBar.setStatus(
            evt.kind === 'thinking' || evt.kind === 'awaiting_input'
              ? 'thinking'
              : evt.kind === 'executing'
                ? 'processing'
                : bridge ? 'connected' : 'disconnected'
          );
        } else if (evt.type === 'permission_prompt') {
          const approveOpt =
            evt.options.find((o) => o.id === 'approve') ?? evt.options[0];
          const denyOpt =
            evt.options.find((o) => o.id === 'deny') ??
            evt.options[1] ??
            evt.options[0];
          activePrompt = {
            id: evt.id,
            approveOption: approveOpt?.id ?? 'approve',
            denyOption: denyOpt?.id ?? 'deny',
            binding,
            sessionId: turnSessionId,
          };
          chatView.addMessage({
            role: 'system',
            content: `🔐 ${evt.tool}: ${evt.summary}`,
            timestamp: new Date(),
          });
          const promptCard = {
              tool: evt.tool,
              summary: evt.summary,
              approveLabel: approveOpt?.label,
              denyLabel: denyOpt?.label,
          };
          await safeHud(async () => {
            if (!isTurnBindingCurrent(binding, settings, tokenProvider)) return;
            if (!renderer) return;
            await renderer.displayPromptCard(promptCard);
            if (!isTurnBindingCurrent(binding, settings, tokenProvider)) return;
            statusBar.setHudDegraded(false);
            chatView.updateGlassesPreview(formatPromptCard(promptCard), 'ACTION / REVIEW');
          });
          assertTurnBindingCurrent(binding, settings, tokenProvider);
          statusBar.setStatus('thinking');
        } else if (evt.type === 'error') {
          throw new Error(evt.message);
        }
      }

      if (signal.aborted) return;
      assertTurnBindingCurrent(binding, settings, tokenProvider);
      if (!fullResponse.trim()) {
        // A completed empty stream otherwise leaves a permanent loading
        // skeleton and replaces a permission prompt or status with a blank.
        if (!activePrompt) {
          const retry = 'No reply. Please ask again.';
          chatView.voiceFeedback(retry);
          chatView.updateLastAssistantMessage(retry);
          await safeHud(() => showHudStatus(retry, '', binding));
        }
        return;
      }
      await flushGlasses(true);
      assertTurnBindingCurrent(binding, settings, tokenProvider);
      conversations.finish(turnSessionId, fullResponse, true);
      chatView.voiceFeedback();

      if (turnConfig.ttsEnabled && fullResponse) {
        tts.setEnabled(true);
        tts.speak(fullResponse);
      }
    } catch (e) {
      if (signal.aborted) return;
      if (!isTurnBindingCurrent(binding, settings, tokenProvider)) {
        if (activePrompt?.binding === binding) activePrompt = null;
        return;
      }
      if (e instanceof DOMException && e.name === 'AbortError') {
        chatView.updateLastAssistantMessage('(cancelled)');
        return;
      }
      // Downstream errors can contain provider secrets or raw payloads.
      const status = e instanceof Error ? /^Chat Completions error (\d+)/.exec(e.message)?.[1] : undefined;
      const errMsg = status === '401' ? 'Sign in again on your phone.'
        : status === '400' || status === '403' || status === '404'
        ? 'Destination unavailable. Choose another in Chats.'
        : 'No reply. Check your Hub and try again.';
      chatView.voiceFeedback(errMsg);
      chatView.updateLastAssistantMessage(errMsg);
      await safeHud(() => showHudStatus(errMsg, 'ERROR', binding));
    } finally {
      if (activeTurnMarker === turnMarker) {
        conversations.finish(turnSessionId, '', false);
        renderInbox();
        activeTurnMarker = null;
        currentAbortController = null;
        statusBar.setStatus(bridge ? 'connected' : 'disconnected');
        chatView.setProcessingState(false);
      }
    }
  }

  async function respondToPrompt(optionId: string, hudMsg: string): Promise<void> {
    if (!activePrompt) return;
    const prompt = activePrompt;
    if (!isTurnBindingCurrent(prompt.binding, settings, tokenProvider)) {
      activePrompt = null;
      return;
    }
    // Clear optimistically; we restore it on failure so the user can retry
    // (the prompt card is still on-screen unless something else over-wrote
    // the HUD, but the gesture state machine needs activePrompt to route
    // taps back to respondToPrompt instead of nextPage).
    activePrompt = null;
    const result = await submitPromptDecision(
      () => {
        assertTurnBindingCurrent(prompt.binding, settings, tokenProvider);
        return adapter.approvePrompt(prompt.sessionId, prompt.id, optionId);
      },
      (message) => isTurnBindingCurrent(prompt.binding, settings, tokenProvider)
        ? showHudStatus(message, 'ACTION / RESULT', prompt.binding) : undefined,
      hudMsg,
      'Failed - 2x tap: approve / tap: deny'
    );
    if (!isTurnBindingCurrent(prompt.binding, settings, tokenProvider)) return;
    if (result.kind === 'delivered') {
      chatView.addMessage({
        role: 'system',
        content: `${hudMsg} (${prompt.id})`,
        timestamp: new Date(),
      });
      return;
    }

    // Hub rejected or threw — retain the prompt so the user can retry.
    activePrompt = prompt;
    if (result.kind === 'error') {
      console.error('approve failed:', result.error);
      const msg = result.error instanceof Error ? result.error.message : String(result.error);
      chatView.addMessage({
        role: 'system',
        content: `❌ Approve threw: ${msg}`,
        timestamp: new Date(),
      });
    } else {
      chatView.addMessage({
        role: 'system',
        content: `❌ Failed to deliver "${optionId}" for ${prompt.id} — retry (2×tap: approve · tap: deny)`,
        timestamp: new Date(),
      });
    }
  }

  // ── Mic button callbacks from ChatView ────────────────────────────────────
  chatView.onMicStarted(() => { void handleMicStart('phone'); });
  chatView.onMicStopped(() => { void handleMicStop(); });
  chatView.onQuickActionPicked((prompt) => { void sendToAI(prompt); });

  // Ask shows the next gesture in its preview. Only browser mode needs a
  // system message explaining how to use the G2 microphone and display.
  if (!bridge) {
    chatView.addMessage({
      role: 'system',
      content: 'Open in Even to use the G2 microphone and display. You can still type a question after setup.',
      timestamp: new Date(),
    });
  }

  // Keep status bar model in sync when settings change
  window.addEventListener('storage', () => {
    renderInbox();
  });
}

main().catch(console.error);
