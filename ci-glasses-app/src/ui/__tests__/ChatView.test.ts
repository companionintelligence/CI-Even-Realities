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
