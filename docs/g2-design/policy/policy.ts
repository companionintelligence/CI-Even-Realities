/** Reference policy. The caller authenticates and freezes each snapshot. See README.md. */
type Leg = 'chat' | 'speech' | 'recall' | 'save';
type Source = 'glasses' | 'phone';
type Action = 'recall' | 'share' | 'save';
export type Snapshot = Readonly<{
  binding: string; // Fresh per owner, pairing, session, destination or policy change.
  approvedHubs: readonly string[];
  proof?: Readonly<{
    binding: string;
    expiresAt: number; // Local monotonic deadline converted from a verified lease.
    pinned: boolean;
    noAutoSave: boolean;
    processors: Partial<Record<Leg, readonly string[]>>;
  }>;
}>;
type Current = () => Snapshot | null;
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);

function allowed(route: Snapshot | null, leg: Leg, now: number): route is Required<Snapshot> {
  const proof = route?.proof;
  const processors = proof?.processors?.[leg];
  if (!route || !proof || !id(route.binding) || proof.binding !== route.binding ||
      proof.pinned !== true || proof.noAutoSave !== true ||
      !Number.isFinite(proof.expiresAt) || !(now < proof.expiresAt) ||
      !Array.isArray(route.approvedHubs) || !Array.isArray(processors) || !processors.length) return false;
  for (const hub of processors) if (!id(hub) || !route.approvedHubs.includes(hub)) return false;
  return true;
}

/** Only for plain text entered by the user. Never forward ambient context. */
export function canAsk(route: Snapshot | null): boolean {
  return allowed(route, 'chat', performance.now());
}

/** Call from the unlocked phone's confirmation handler. Bind approval to a single preview. */
export function confirmMemory(current: Current, action: Action, previewSha256: string) {
  const route = current();
  const now = performance.now();
  if ((action !== 'recall' && action !== 'share' && action !== 'save') ||
      typeof previewSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(previewSha256)) return null;
  const leg = action === 'share' ? 'chat' : action;
  if (!allowed(route, leg, now)) return null;
  let used = false;
  return (operation: Action, requestSha256: string) => {
    if (used) return null;
    used = true;
    const at = performance.now();
    if (operation !== action || previewSha256 !== requestSha256 || current() !== route ||
        at < now || at - now >= 30_000 || !allowed(route, leg, at)) return null;
    if (action === 'recall') return 'phone-only';
    if (action === 'share') return 'selected-destination';
    return 'memory-write';
  };
}

/** 16 kHz mono PCM16. Count frames before copying. Never retain audio in this guard. */
const MAX_MS = 15_000;
const PCM_BYTES_PER_MS = 32;
export function beginVoice(current: Current, source: Source, stopAndDiscard: () => void) {
  const route = current();
  const start = performance.now();
  if (typeof stopAndDiscard !== 'function' || (source !== 'phone' && source !== 'glasses') ||
      !allowed(route, 'chat', start) ||
      !allowed(route, 'speech', start)) return null;
  const deadline = Math.min(start + MAX_MS, route.proof.expiresAt);
  let active = true;
  let bytes = 0;
  const timer = setTimeout(cancel, deadline - start);
  function cancel(): false {
    if (active) {
      active = false;
      clearTimeout(timer);
      stopAndDiscard();
    }
    return false;
  }
  function valid(from: Source) {
    const at = performance.now();
    return active && from === source && current() === route && at >= start && at < deadline &&
      allowed(route, 'chat', at) && allowed(route, 'speech', at);
  }
  return {
    cancel,
    frame(from: Source, size: number) {
      if (!valid(from) || !Number.isSafeInteger(size) || size <= 0 || size % 2 ||
          bytes + size > MAX_MS * PCM_BYTES_PER_MS) return cancel();
      bytes += size;
      return true;
    },
    /** Recheck at upload after explicit release, stop acknowledgement and frame drain. */
    release(from: Source, stopped: boolean, pcmBytes: number) {
      if (!valid(from) || stopped !== true || pcmBytes !== bytes ||
          bytes < 250 * PCM_BYTES_PER_MS) return cancel();
      active = false;
      clearTimeout(timer);
      return true;
    },
  };
}
