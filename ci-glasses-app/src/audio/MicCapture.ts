/**
 * MicCapture.ts
 *
 * Wraps the Even Hub SDK Microphone API (audioControl) and listens for PCM
 * audio data delivered via the EvenHub audio event.
 *
 * The SDK delivers audio as PCM (already decoded from LC3 by the native host).
 * Audio chunks are accumulated until stopCapture() is called, then the
 * accumulated PCM data is returned as a single ArrayBuffer.
 */

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { AudioInputSource } from '@evenrealities/even_hub_sdk';
import { LC3Decoder } from './LC3Decoder.ts';

export type MicState = 'idle' | 'recording' | 'processing';

/** Only the category is safe to show. Native errors may contain private data. */
export class CaptureError extends Error {
  constructor(readonly reason: 'empty' | 'source' | 'invalid' | 'short' | 'stop') {
    super(reason === 'stop' ? 'Failed to stop microphone' : `Microphone: ${reason}`);
  }
}

export class MicCapture {
  private pcmChunks: Uint8Array[] = [];
  private wrongSource = false;
  private state: MicState = 'idle';
  private unsubscribeAudio?: () => void;

  constructor(
    private bridge: EvenAppBridge,
    private source: AudioInputSource = AudioInputSource.Glasses
  ) {}

  getState(): MicState {
    return this.state;
  }

  /**
   * Start capturing audio from the selected G2 or phone microphone.
   * Registers a listener for audioEvent PCM data via the SDK event system.
   */
  async startCapture(onFirstFrame?: () => void): Promise<void> {
    if (this.state !== 'idle') return;

    this.pcmChunks = [];
    this.wrongSource = false;
    this.state = 'recording';

    // Subscribe before opening the microphone so the first PCM frame is not
    // lost if the native bridge starts delivering audio immediately.
    let ok: boolean;
    try {
      this.unsubscribeAudio = this.bridge.onEvenHubEvent((event) => {
        const audio = event.audioEvent;
        if (!audio?.audioPcm?.byteLength || this.state === 'idle') return;
        if (audio.source !== this.source) {
          this.wrongSource = true;
          return;
        }
        // Copy while the SDK owns the frame. A native buffer may be reused.
        this.pcmChunks.push(Uint8Array.from(audio.audioPcm));
        if (this.pcmChunks.length === 1 && this.state === 'recording') {
          onFirstFrame?.();
        }
      });
      ok = await this.bridge.audioControl(true, this.source);
    } catch (error) {
      this.clearCapture();
      throw error;
    }
    if (!ok) {
      this.clearCapture();
      throw new Error('Failed to start microphone');
    }
  }

  /**
   * Stop capturing audio and return the accumulated PCM as a WAV ArrayBuffer
   * ready for use with the Whisper transcription API.
   */
  async stopCapture(minDurationMs = 0): Promise<ArrayBuffer> {
    if (this.state !== 'recording') {
      throw new CaptureError('empty');
    }

    this.state = 'processing';

    const chunks = this.pcmChunks;
    try {
      // A bridge failure must not leave the app stuck in "processing" with an
      // active listener and a buffer that keeps growing.
      const stopped = await this.bridge.audioControl(false);
      if (!stopped) throw new CaptureError('stop');
      // The stop acknowledgement and final BLE audio events use separate
      // callbacks. Drain in-flight frames only after closing the microphone.
      if (minDurationMs > 0) await new Promise(resolve => setTimeout(resolve, 120));
    } finally {
      this.clearCapture();
    }

    // Concatenate all PCM chunks
    const totalLength = chunks.reduce(
      (sum, chunk) => sum + chunk.byteLength,
      0
    );
    if (!totalLength) throw new CaptureError(this.wrongSource ? 'source' : 'empty');
    if (totalLength % 2) throw new CaptureError('invalid');
    // 16 kHz, mono, two bytes per sample. Don't send accidental gestures.
    if (totalLength < minDurationMs * 32) throw new CaptureError('short');
    const combined = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    // Wrap PCM in WAV container for Whisper compatibility
    const pcmBuffer = LC3Decoder.fromSDKAudio(combined);
    return LC3Decoder.pcmToWav(pcmBuffer);
  }

  /**
   * Cancel ongoing capture without returning audio data.
   */
  async cancelCapture(): Promise<void> {
    if (this.state === 'idle') return;
    try {
      const stopped = await this.bridge.audioControl(false);
      if (!stopped) throw new Error('Failed to stop microphone');
    } finally {
      this.clearCapture();
    }
  }

  private clearCapture(): void {
    try {
      this.unsubscribeAudio?.();
    } finally {
      this.unsubscribeAudio = undefined;
      this.pcmChunks = [];
      this.state = 'idle';
    }
  }
}
