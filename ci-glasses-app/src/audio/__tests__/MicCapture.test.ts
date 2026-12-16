import { describe, expect, it, vi } from 'vitest';
import { AudioInputSource } from '@evenrealities/even_hub_sdk';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { MicCapture } from '../MicCapture.ts';

type HubEvent = Parameters<Parameters<EvenAppBridge['onEvenHubEvent']>[0]>[0];

function fixture(source: AudioInputSource = AudioInputSource.Glasses) {
  const unsubscribe = vi.fn();
  const audioControl = vi.fn(async () => true);
  let listener: ((event: HubEvent) => void) | undefined;
  const onEvenHubEvent = vi.fn((cb: (event: HubEvent) => void) => {
    listener = cb;
    return unsubscribe;
  });
  const mic = new MicCapture(
    { audioControl, onEvenHubEvent } as unknown as EvenAppBridge,
    source
  );
  const emitAudio = (eventSource: AudioInputSource, bytes: number[]) =>
    listener?.({ audioEvent: {
      source: eventSource,
      audioPcm: new Uint8Array(bytes),
    } } as HubEvent);
  return { mic, audioControl, unsubscribe, emitAudio };
}

describe('MicCapture source routing', () => {
  it('indicates listening only on the first nonempty frame from the selected mic', async () => {
    const { mic, emitAudio } = fixture();
    const listening = vi.fn();
    await mic.startCapture(listening);
    emitAudio(AudioInputSource.Glasses, []);
    emitAudio(AudioInputSource.Phone, [1, 2]);
    expect(listening).not.toHaveBeenCalled();
    emitAudio(AudioInputSource.Glasses, [3, 4]);
    emitAudio(AudioInputSource.Glasses, [5, 6]);
    expect(listening).toHaveBeenCalledOnce();
    expect(Array.from(new Uint8Array(await mic.stopCapture()).slice(44))).toEqual([3, 4, 5, 6]);
  });

  it('closes immediately, then accepts already queued frames during the stop acknowledgement', async () => {
    const { mic, emitAudio, audioControl } = fixture();
    await mic.startCapture();
    const wav = mic.stopCapture(250);
    expect(audioControl).toHaveBeenLastCalledWith(false);
    await Promise.resolve();
    emitAudio(AudioInputSource.Glasses, Array(8000).fill(1));
    expect((await wav).byteLength).toBe(8044);
    expect(mic.getState()).toBe('idle');
  });

  it.each([
    ['empty', AudioInputSource.Glasses, []],
    ['short', AudioInputSource.Glasses, [1, 2]],
    ['invalid', AudioInputSource.Glasses, [1, 2, 3]],
    ['source', AudioInputSource.Phone, [3, 4]],
  ] as const)('does not upload a %s capture and can immediately retry', async (reason, source, frame) => {
    const { mic, emitAudio } = fixture();
    await mic.startCapture();
    emitAudio(source, [...frame]);
    await expect(mic.stopCapture(250)).rejects.toMatchObject({ reason });
    expect(mic.getState()).toBe('idle');
    await mic.startCapture();
    emitAudio(AudioInputSource.Glasses, Array(9600).fill(1));
    expect((await mic.stopCapture(250)).byteLength).toBe(9644);
  });

  it('records phone PCM only when the phone source is selected', async () => {
    const { mic, audioControl, emitAudio } = fixture(AudioInputSource.Phone);
    await mic.startCapture();
    expect(audioControl).toHaveBeenCalledWith(true, AudioInputSource.Phone);
    emitAudio(AudioInputSource.Glasses, [9, 9]);
    emitAudio(AudioInputSource.Phone, [1, 2, 3, 4]);
    const wav = new Uint8Array(await mic.stopCapture());
    expect(Array.from(wav.slice(44))).toEqual([1, 2, 3, 4]);
    expect(audioControl).toHaveBeenLastCalledWith(false);
  });

  it('keeps the G2 source as the default', async () => {
    const { mic, audioControl, emitAudio } = fixture();
    await mic.startCapture();
    expect(audioControl).toHaveBeenCalledWith(true, AudioInputSource.Glasses);
    emitAudio(AudioInputSource.Phone, [9, 9]);
    emitAudio(AudioInputSource.Glasses, [5, 6]);
    const wav = new Uint8Array(await mic.stopCapture());
    expect(Array.from(wav.slice(44))).toEqual([5, 6]);
  });
});

describe('MicCapture cleanup', () => {
  it('removes its listener if microphone opening fails', async () => {
    const { mic, audioControl, unsubscribe } = fixture(AudioInputSource.Phone);
    audioControl.mockRejectedValueOnce(new Error('phone permission denied'));
    await expect(mic.startCapture()).rejects.toThrow('phone permission denied');
    expect(mic.getState()).toBe('idle');
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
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
