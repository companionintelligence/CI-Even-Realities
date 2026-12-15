import { describe, expect, it, vi } from 'vitest';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { MicCapture } from '../MicCapture.ts';

function fixture() {
  const unsubscribe = vi.fn();
  const audioControl = vi.fn(async () => true);
  const onEvenHubEvent = vi.fn(() => unsubscribe);
  const mic = new MicCapture({ audioControl, onEvenHubEvent } as unknown as EvenAppBridge);
  return { mic, audioControl, unsubscribe };
}

describe('MicCapture cleanup', () => {
  it('clears state and listener when stopping the microphone rejects', async () => {
    const { mic, audioControl, unsubscribe } = fixture();
    await mic.startCapture();
    audioControl.mockRejectedValueOnce(new Error('bridge disconnected'));
    await expect(mic.stopCapture()).rejects.toThrow('bridge disconnected');
    expect(mic.getState()).toBe('idle');
    expect(unsubscribe).toHaveBeenCalledOnce();
    await mic.startCapture();
    expect(mic.getState()).toBe('recording');
  });

  it('clears state and listener when canceling rejects', async () => {
    const { mic, audioControl, unsubscribe } = fixture();
    await mic.startCapture();
    audioControl.mockRejectedValueOnce(new Error('bridge disconnected'));
    await expect(mic.cancelCapture()).rejects.toThrow('bridge disconnected');
    expect(mic.getState()).toBe('idle');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('treats a false stop result as failure and clears local capture state', async () => {
    const { mic, audioControl, unsubscribe } = fixture();
    await mic.startCapture();
    audioControl.mockResolvedValueOnce(false);
    await expect(mic.stopCapture()).rejects.toThrow('Failed to stop microphone');
    expect(mic.getState()).toBe('idle');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('treats a false cancel result as failure and clears local capture state', async () => {
    const { mic, audioControl, unsubscribe } = fixture();
    await mic.startCapture();
    audioControl.mockResolvedValueOnce(false);
    await expect(mic.cancelCapture()).rejects.toThrow('Failed to stop microphone');
    expect(mic.getState()).toBe('idle');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
