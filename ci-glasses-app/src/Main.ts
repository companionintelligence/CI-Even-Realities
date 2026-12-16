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

import {
  waitForEvenAppBridge,
  AudioInputSource,
} from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';

import { Settings, CES_BRIDGE, CES_WHISPER_MODEL, type BackendKind } from './config/Settings.ts';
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
  homeTab.textContent = '◈ Home';

  const chatTab = document.createElement('button');
  chatTab.className = 'tab-bar__tab';
  chatTab.textContent = '↗ Ask';

  const settingsTab = document.createElement('button');
  settingsTab.className = 'tab-bar__tab';
  settingsTab.textContent = '⚙️ Settings';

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
  function conversationIdentity(): string {
    const c = settings.get();
    return JSON.stringify([
      c.baseUrl, c.backendKind, c.model, c.authMode, c.apiKey,
      c.oidcIssuer, c.oidcClientId, c.oidcScope,
      authStore.getSessionEpoch(),
    ]);
  }
  function clearPrivateConversation(): void {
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
  }
  let displayedIdentity = conversationIdentity();
  settings.subscribe(() => {
    const next = conversationIdentity();
    if (next !== displayedIdentity) {
      displayedIdentity = next;
      clearPrivateConversation();
    }
  });
  authStore.subscribeSessionChanges(() => {
    const next = conversationIdentity();
    if (next !== displayedIdentity) {
      displayedIdentity = next;
      clearPrivateConversation();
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

  function showHome(): void {
    homeTab.classList.add('tab-bar__tab--active');
    chatTab.classList.remove('tab-bar__tab--active');
    settingsTab.classList.remove('tab-bar__tab--active');
    homeView.show();
    chatView.hide();
    settingsView.hide();
  }
  function showChat(): void {
    homeTab.classList.remove('tab-bar__tab--active');
    chatTab.classList.add('tab-bar__tab--active');
    settingsTab.classList.remove('tab-bar__tab--active');
    homeView.hide();
    chatView.show();
    settingsView.hide();
  }
  function showSettings(): void {
    homeTab.classList.remove('tab-bar__tab--active');
    settingsTab.classList.add('tab-bar__tab--active');
    chatTab.classList.remove('tab-bar__tab--active');
    homeView.hide();
    settingsView.show();
    chatView.hide();
  }

  /** The Home handoff selects the existing Hub Memory route for the next turn. */
  function showMemory(): void {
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
  statusBar.setModel(settings.get().model);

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
      statusBar.setModel(settings.get().model);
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
    // simulator can capture portal screenshots. Disabled in production by
    // the absence of the query param. The fake prompt cannot be approved
    // (there's no live agent backing it).
    if (screen === 'prompt') {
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
    if (screen === 'stream') {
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
          const menuBinding = captureTurnBinding(settings, tokenProvider);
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

  async function handleMicStart(source: MicSource): Promise<void> {
    if (activeCapture || micProcessing) return;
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
    let opened = false;
    let received = false;
    const indicateAudio = () => {
      received = true;
      if (!opened || activeCapture?.binding !== binding) return;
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
      void safeHud(() => showHudStatus('Transcribing…', '', capture.binding));
      const cfg = settings.get();
      const model = cfg.baseUrl.replace(/\/+$/, '') === CES_BRIDGE ? CES_WHISPER_MODEL : undefined;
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
      await safeHud(() => showHudStatus(message, '', capture.binding));
      if (!isTurnBindingCurrent(capture.binding, settings, tokenProvider)) return;
      statusBar.setStatus('connected');
      chatView.setProcessingState(false);
      return;
    } finally {
      micProcessing = false;
    }

    if (!userText.trim()) {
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
    await sendToAI(userText, capture.binding);
  }

  async function sendToAI(userText: string, inheritedBinding?: TurnBinding): Promise<void> {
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
        const context = answerContext(selectedKind);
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
          chatView.updateLastAssistantMessage(retry);
          await safeHud(() => showHudStatus(retry, '', binding));
        }
        return;
      }
      await flushGlasses(true);
      assertTurnBindingCurrent(binding, settings, tokenProvider);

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
      const errMsg = e instanceof Error ? e.message : String(e);
      console.error('AI request failed:', e);
      chatView.updateLastAssistantMessage(`❌ Error: ${errMsg}`);
      await safeHud(() => showHudStatus(errMsg.slice(0, 60), 'ERROR', binding));
    } finally {
      if (activeTurnMarker === turnMarker) {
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
    statusBar.setModel(settings.get().model);
  });
}

main().catch(console.error);
