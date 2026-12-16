import { describe, expect, it, vi } from 'vitest';
import { ChatView } from '../ChatView.ts';
import type { StatusBar } from '../StatusBar.ts';

describe('ChatView microphone control', () => {
  it('retries a start after the capture handler resets a failed start', () => {
    const start = vi.fn();
    const stop = vi.fn();
    const container = document.createElement('div');
    const statusBar = { setStatus: vi.fn() } as unknown as StatusBar;
    const chat = new ChatView(container, statusBar);
    chat.onMicStarted(start);
    chat.onMicStopped(stop);
    const button = container.querySelector<HTMLButtonElement>('.mic-btn');
    expect(button).not.toBeNull();

    button?.click();
    chat.setMicState('idle');
    button?.click();

    expect(start).toHaveBeenCalledTimes(2);
    expect(stop).not.toHaveBeenCalled();
  });
});

describe('ChatView starter questions', () => {
  it('offers general tasks and forwards the selected prompt', () => {
    const container = document.createElement('div');
    const statusBar = { setStatus: vi.fn() } as unknown as StatusBar;
    const chat = new ChatView(container, statusBar);
    const onPick = vi.fn();
    chat.onQuickActionPicked(onPick);

    const chips = [...container.querySelectorAll<HTMLButtonElement>('.chip')];
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'Pack for a day trip', 'Help me decide', 'Explain a term', 'Draft a message',
    ]);
    expect(container.textContent).not.toMatch(/weather|calendar|timer|recent notes/i);
    chips[0]?.click();
    expect(onPick).toHaveBeenCalledWith('Make a short five-item checklist for a day trip.');
  });
});

describe('ChatView typed fallback', () => {
  it('sends a trimmed question once and keeps blank input disabled', () => {
    const container = document.createElement('div');
    const chat = new ChatView(container, { setStatus: vi.fn() } as unknown as StatusBar);
    const send = vi.fn();
    chat.onQuickActionPicked(send);
    const input = container.querySelector<HTMLTextAreaElement>('.chat-view__input');
    const button = container.querySelector<HTMLButtonElement>('.chat-view__send');
    if (!input || !button) throw new Error('typed composer missing');

    expect(button.disabled).toBe(true);
    input.value = '  What did I save about the museum?  ';
    input.dispatchEvent(new Event('input'));
    expect(button.disabled).toBe(false);
    container.querySelector<HTMLFormElement>('.chat-view__compose')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(send).toHaveBeenCalledExactlyOnceWith('What did I save about the museum?');
    expect(input.value).toBe('');
    expect(button.disabled).toBe(true);

    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    expect(button.disabled).toBe(true);
  });

  it('keeps drafts private across account switches and pauses send while recording', () => {
    const container = document.createElement('div');
    const chat = new ChatView(container, { setStatus: vi.fn() } as unknown as StatusBar);
    const input = container.querySelector<HTMLTextAreaElement>('.chat-view__input');
    const button = container.querySelector<HTMLButtonElement>('.chat-view__send');
    if (!input || !button) throw new Error('typed composer missing');
    input.value = 'private draft';
    input.dispatchEvent(new Event('input'));
    chat.setMicState('recording');
    expect(button.disabled).toBe(true);
    chat.setMicState('idle');
    expect(button.disabled).toBe(false);
    chat.clearConversation();
    expect(input.value).toBe('');
    expect(button.disabled).toBe(true);
  });
});

describe('ChatView glasses preview', () => {
  it('removes prior-account chat and prompt text when the recipient changes', () => {
    const container = document.createElement('div');
    const chat = new ChatView(container, { setStatus: vi.fn() } as unknown as StatusBar);
    chat.addMessage({ role: 'user', content: 'private old account text', timestamp: new Date() });
    chat.addMessage({ role: 'system', content: 'ACTION REQUEST: old account', timestamp: new Date() });
    chat.updateGlassesPreview('old account preview', 'ACTION / REVIEW');
    chat.clearConversation();
    expect(container.textContent).not.toContain('private old account text');
    expect(container.textContent).not.toContain('ACTION REQUEST: old account');
    expect(container.textContent).not.toContain('old account preview');
    expect(container.querySelector('.glasses-preview__context')?.textContent).toBe('SESSION / RESET');
  });
  it('keeps the brand and answer in separate native-style slots', () => {
    const container = document.createElement('div');
    const statusBar = { setStatus: vi.fn() } as unknown as StatusBar;
    const chat = new ChatView(container, statusBar);

    chat.updateGlassesPreview('CI Companion ready', 'READY / ASK');

    expect(container.querySelector('.glasses-preview__brand')?.textContent)
      .toBe('C O M P A N I O N');
    expect(container.querySelector('.glasses-preview__content')?.textContent)
      .toBe('CI Companion ready');
    expect(container.querySelector('.glasses-preview__context')?.textContent)
      .toBe('READY / ASK');

    chat.updateGlassesPreview('Memory found one note.', 'ANSWER / TARGET MEMORY');
    expect(container.querySelector('.glasses-preview__content')?.textContent)
      .toBe('Memory found one note.');
    expect(container.querySelector('.glasses-preview__context')?.textContent)
      .toBe('ANSWER / TARGET MEMORY');
  });
});
