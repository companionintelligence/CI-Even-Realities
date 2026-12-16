/**
 * ChatView.ts
 *
 * Renders the conversation history in the phone WebView and provides
 * a microphone button for voice input.
 */

import orbitUrl from '../glasses/orbit.png?inline';
import type { StatusBar } from './StatusBar.ts';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
}

type OnMicStartCallback = () => void;
type OnMicStopCallback = () => void;
type OnQuickActionCallback = (prompt: string) => void;

/** Starter questions that need only the configured AI service, not live tools. */
const QUICK_ACTIONS = [
  { label: 'Pack for a day trip', icon: 'M9 6V3h6v3M5 6h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 6v14m8-14v14',
    prompt: 'Make a short five-item checklist for a day trip.' },
  { label: 'Help me decide', icon: 'M12 21v-5c0-6-7-5-7-11m-3 3 3-4 4 3M12 16c0-6 7-5 7-11m-4 2 4-3 3 4',
    prompt: 'Help me decide between two options. Ask me what they are and what matters most.' },
  { label: 'Explain a term', icon: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
    prompt: 'Explain the word "ephemeral" in one simple sentence.' },
  { label: 'Draft a message', icon: 'M14 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2v3l4-3h7a2 2 0 0 0 2-2v-6M10 14l1-4 8-8 3 3-8 8Z',
    prompt: 'Help me draft a brief message. Ask who it is for and what I want to say.' },
];

export class ChatView {
  private el: HTMLElement;
  private messagesEl: HTMLElement;
  private emptyEl: HTMLElement;
  private micBtn: HTMLButtonElement;
  private composer: HTMLTextAreaElement;
  private sendBtn: HTMLButtonElement;
  private previewWrapper: HTMLElement;
  private glassesOrbit: HTMLElement;
  private glassesPreview: HTMLElement;
  private glassesContext: HTMLElement;
  private hint = document.createElement('div');
  private messages: ChatMessage[] = [];
  private onMicStart?: OnMicStartCallback;
  private onMicStop?: OnMicStopCallback;
  private onQuickAction?: OnQuickActionCallback;
  private recording = false;
  private processing = false;

  constructor(
    private container: HTMLElement,
    private statusBar: StatusBar
  ) {
    this.el = document.createElement('div');
    this.el.className = 'chat-view';

    this.messagesEl = document.createElement('div');
    this.messagesEl.className = 'chat-view__messages';

    this.emptyEl = this.buildEmptyState();
    this.messagesEl.appendChild(this.emptyEl);

    this.previewWrapper = document.createElement('div');
    this.previewWrapper.className = 'glasses-preview-wrapper';

    const previewLabel = document.createElement('div');
    previewLabel.className = 'glasses-preview__label';
    previewLabel.textContent = 'G2 preview';

    const glassesFrame = document.createElement('div');
    glassesFrame.className = 'glasses-preview';
    this.glassesOrbit = document.createElement('div');
    this.glassesOrbit.className = 'glasses-preview__orbit';
    this.glassesOrbit.style.backgroundImage = `url("${orbitUrl}")`;
    this.glassesOrbit.setAttribute('aria-hidden', 'true');
    this.glassesOrbit.hidden = true;
    this.glassesContext = document.createElement('div');
    this.glassesContext.className = 'glasses-preview__context';
    this.glassesContext.hidden = true;
    this.glassesPreview = document.createElement('div');
    this.glassesPreview.className = 'glasses-preview__content';
    glassesFrame.append(this.glassesOrbit, this.glassesContext, this.glassesPreview);

    this.previewWrapper.append(previewLabel, glassesFrame);
    this.emptyEl.prepend(this.previewWrapper);

    const controls = document.createElement('div');
    controls.className = 'chat-view__controls';

    const compose = document.createElement('form');
    compose.className = 'chat-view__compose';
    this.composer = document.createElement('textarea');
    this.composer.className = 'chat-view__input';
    this.composer.rows = 1;
    this.composer.maxLength = 2000;
    this.composer.placeholder = 'Type a question…';
    this.composer.setAttribute('aria-label', 'Type a question for Companion');
    this.sendBtn = document.createElement('button');
    this.sendBtn.className = 'chat-view__send';
    this.sendBtn.type = 'submit';
    this.sendBtn.setAttribute('aria-label', 'Send question');
    this.sendBtn.innerHTML = lineIcon('M12 20V4m-7 7 7-7 7 7');
    this.sendBtn.disabled = true;
    compose.append(this.composer, this.sendBtn);
    compose.addEventListener('submit', (event) => {
      event.preventDefault();
      const question = this.composer.value.trim();
      if (!question || this.sendBtn.disabled || !this.onQuickAction) return;
      this.composer.value = '';
      this.updateSendState();
      this.onQuickAction(question);
    });
    this.composer.addEventListener('input', () => this.updateSendState());
    this.composer.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        compose.requestSubmit();
      }
    });

    this.micBtn = document.createElement('button');
    this.micBtn.className = 'mic-btn';
    this.micBtn.type = 'button';
    this.micBtn.title = 'Tap to record from the phone microphone';
    this.micBtn.setAttribute('aria-label', 'Start phone recording');
    this.micBtn.innerHTML = micSvg('idle');

    const hint = this.hint;
    hint.className = 'chat-hint';
    hint.setAttribute('role', 'status');
    this.voiceFeedback();
    compose.insertBefore(this.micBtn, this.sendBtn);
    controls.append(compose, hint);

    this.el.appendChild(this.messagesEl);
    this.el.appendChild(controls);
    this.container.appendChild(this.el);

    this.bindMicButton();
  }

  onMicStarted(cb: OnMicStartCallback): void { this.onMicStart = cb; }
  onMicStopped(cb: OnMicStopCallback): void { this.onMicStop = cb; }
  onQuickActionPicked(cb: OnQuickActionCallback): void { this.onQuickAction = cb; }

  showConversation(messages: ReadonlyArray<ChatMessage>): void {
    this.clearConversation();
    for (const message of messages) this.addMessage(message);
    this.setStreaming(false);
    this.updateGlassesPreview('Hold to ask', '');
  }

  addMessage(msg: ChatMessage): void {
    this.messages.push(msg);
    // System pills (status, errors, welcomes) don't count as "real" content;
    // keep the empty-state visible until the user actually asks something.
    if (msg.role !== 'system' && !this.emptyEl.hidden) {
      // Dock the same preview above the composer once the thread starts.
      this.messagesEl.after(this.previewWrapper);
      this.emptyEl.hidden = true;
    }
    this.renderMessage(msg);
    if (msg.role === 'assistant' && msg.content === '…') {
      this.setStreaming(true);
    }
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  /** Remove prior-account chat and HUD preview when the recipient changes. */
  clearConversation(): void {
    this.voiceFeedback();
    this.messages = [];
    this.messagesEl.replaceChildren(this.emptyEl);
    this.emptyEl.prepend(this.previewWrapper);
    this.emptyEl.hidden = false;
    this.updateGlassesPreview('Session changed', '');
    this.composer.value = '';
    this.updateSendState();
    this.setStreaming(false);
  }

  /** Update the last assistant message content (for streaming). */
  updateLastAssistantMessage(content: string): void {
    const last = this.messages[this.messages.length - 1];
    if (last?.role === 'assistant') {
      last.content = content;
      const els = this.messagesEl.querySelectorAll<HTMLElement>(
        '.message--assistant'
      );
      const lastEl = els[els.length - 1];
      if (lastEl) {
        const body = lastEl.querySelector<HTMLElement>('.message__body');
        if (body) body.textContent = content;
        if (content && content !== '…') {
          lastEl.classList.remove('message--skeleton');
        }
      }
      this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    }
  }

  /** Mark the most-recent assistant message as actively streaming (caret). */
  setStreaming(on: boolean): void {
    const els = this.messagesEl.querySelectorAll<HTMLElement>(
      '.message--assistant'
    );
    const last = els[els.length - 1];
    if (!last) return;
    last.classList.toggle('message--streaming', on);
    if (on && last.querySelector('.message__body')?.textContent === '…') {
      // Replace the lone "…" placeholder with a skeleton until real text arrives.
      this.injectSkeleton(last);
    }
  }

  /** Update the glasses preview panel. */
  updateGlassesPreview(text: string, context = 'ANSWER', showOrbit = true): void {
    this.glassesOrbit.hidden = !showOrbit || text !== 'Hold to ask' || context !== '';
    this.glassesContext.hidden = !context;
    this.glassesContext.textContent = context;
    this.glassesPreview.textContent = text;
  }

  setMicState(state: 'idle' | 'recording'): void {
    this.recording = state === 'recording';
    this.updateSendState();
    this.micBtn.classList.toggle('mic-btn--recording', state === 'recording');
    this.micBtn.innerHTML = micSvg(state);
    const label = state === 'recording' ? 'Stop recording' : 'Start phone recording';
    this.micBtn.setAttribute('aria-label', label);
    this.micBtn.title = label;
  }

  /** Only stage labels belong here. Never retain a recording or transcript. */
  voiceFeedback(stage?: string): void {
    this.hint.textContent = stage ?? 'Tap the phone mic or hold the G2 touchbar.';
  }

  setProcessingState(processing: boolean): void {
    this.micBtn.classList.toggle('mic-btn--processing', processing);
    this.micBtn.disabled = processing;
    this.processing = processing;
    this.updateSendState();
    if (!processing) this.setStreaming(false);
  }

  show(): void {
    this.el.style.display = 'flex';
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }
  hide(): void { this.el.style.display = 'none'; }

  private bindMicButton(): void {
    this.micBtn.addEventListener('click', () => {
      if (!this.recording) {
        this.setMicState('recording');
        this.statusBar.setStatus('recording');
        this.onMicStart?.();
      } else {
        this.setMicState('idle');
        this.onMicStop?.();
      }
    });
  }

  private updateSendState(): void {
    this.sendBtn.disabled = this.processing || this.recording || !this.composer.value.trim();
  }

  private renderMessage(msg: ChatMessage): void {
    const el = document.createElement('div');
    el.className = `message message--${msg.role}`;

    const body = document.createElement('div');
    body.className = 'message__body';
    body.textContent = msg.content;
    el.appendChild(body);

    if (msg.role !== 'system') {
      const ts = document.createElement('div');
      ts.className = 'message__timestamp';
      ts.textContent = msg.timestamp.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });
      el.appendChild(ts);
    }

    this.messagesEl.appendChild(el);
  }

  private injectSkeleton(messageEl: HTMLElement): void {
    const body = messageEl.querySelector<HTMLElement>('.message__body');
    if (!body) return;
    body.textContent = '';
    for (let i = 0; i < 3; i++) {
      const line = document.createElement('div');
      line.className = 'skeleton-line';
      body.appendChild(line);
    }
  }

  private buildEmptyState(): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'empty-state';

    const chips = document.createElement('div');
    chips.className = 'empty-state__chips';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Starter questions');
    for (const q of QUICK_ACTIONS) {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.type = 'button';
      chip.innerHTML = lineIcon(q.icon);
      chip.append(q.label);
      chip.addEventListener('click', () => this.onQuickAction?.(q.prompt));
      chips.appendChild(chip);
    }
    wrap.appendChild(chips);

    return wrap;
  }
}

function lineIcon(path: string): string {
  return `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
}

/**
 * Inline SVG for the mic button so we don't depend on a font emoji that
 * renders inconsistently across the simulator and real Even Hub WebView.
 */
function micSvg(state: 'idle' | 'recording'): string {
  if (state === 'recording') {
    // Solid square = "stop"
    return `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>
    </svg>`;
  }
  // Microphone glyph
  return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3"/>
    <path d="M5 11a7 7 0 0 0 14 0"/>
    <line x1="12" y1="18" x2="12" y2="21"/>
    <line x1="9" y1="21" x2="15" y2="21"/>
  </svg>`;
}
