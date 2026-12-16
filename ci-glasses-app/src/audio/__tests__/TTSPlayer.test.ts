import { afterEach, describe, expect, it, vi } from 'vitest';
import { TTSPlayer } from '../TTSPlayer.ts';

describe('TTSPlayer', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('cancels queued speech when nothing is currently speaking', () => {
    const synth = { speaking: false, pending: true, cancel: vi.fn(), speak: vi.fn() };
    vi.stubGlobal('speechSynthesis', synth);
    const player = new TTSPlayer();
    player.stop();
    expect(synth.cancel).toHaveBeenCalledOnce();
  });
});
