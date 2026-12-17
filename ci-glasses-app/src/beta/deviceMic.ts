import { AudioInputSource, type EvenAppBridge } from '@evenrealities/even_hub_sdk';
import { CaptureError, MicCapture } from '../audio/MicCapture.ts';

interface Hold {
  mic: MicCapture;
  opening: boolean;
  ready: Promise<void>;
  cancelled: boolean;
  closing?: Promise<Blob | null>;
  timer?: ReturnType<typeof setTimeout>;
}

/** A single native mic is shared by the phone and the glasses. */
export function deviceMic(bridge: EvenAppBridge) {
  let current: Hold | undefined;

  async function startMic(source: 'glasses' | 'phone', onFirst: () => void): Promise<void> {
    if (current) throw new Error('Microphone is busy');
    const hold: Hold = {
      mic: new MicCapture(bridge, source === 'phone' ? AudioInputSource.Phone : AudioInputSource.Glasses),
      opening: true, ready: Promise.resolve(), cancelled: false,
    };
    current = hold;
    // A lost release must discard audio, never submit it as a turn.
    hold.timer = setTimeout(interrupt, 15_000);
    hold.ready = hold.mic.startCapture(() => {
      if (current === hold && !hold.cancelled && !hold.closing) onFirst();
    });
    try {
      await hold.ready;
    } catch {
      clearTimeout(hold.timer);
      if (!hold.closing) current = undefined;
      throw new Error('Check microphone access in Even');
    } finally {
      hold.opening = false;
    }
  }

  async function close(hold: Hold): Promise<Blob | null> {
    try {
      if (hold.opening) {
        // Stop immediately even if the OS permission prompt is still up.
        // Fence a late open before allowing the next hold.
        hold.cancelled = true;
        const stopped = hold.mic.cancelCapture().catch(() => undefined);
        const opened = await hold.ready.then(() => true, () => false);
        await stopped;
        if (opened && !await bridge.audioControl(false)) throw new CaptureError('stop');
        return null;
      }
      if (hold.cancelled) {
        await hold.mic.cancelCapture();
        return null;
      }
      const wav = await hold.mic.stopCapture(250);
      return hold.cancelled ? null : new Blob([wav], { type: 'audio/wav' });
    } catch (error) {
      if (error instanceof CaptureError && error.reason !== 'stop') return null;
      // A failed close has no usable result. Make one final best-effort close.
      await bridge.audioControl(false).catch(() => false);
      throw new Error('Mic stop failed. Reopen Even');
    } finally {
      clearTimeout(hold.timer);
      current = undefined;
    }
  }

  async function stopMic(): Promise<Blob | null> {
    if (!current || current.closing) return null;
    return current.closing = close(current);
  }

  async function cancelMic(): Promise<void> {
    if (!current) return;
    current.cancelled = true;
    await (current.closing ??= close(current));
  }

  function interrupt() {
    void cancelMic().catch(() => undefined);
  }

  return { startMic, stopMic, cancelMic, interrupt };
}
