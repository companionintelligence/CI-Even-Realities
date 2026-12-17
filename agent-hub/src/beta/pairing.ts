import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { BetaError } from './config.ts';

export const APPROVAL_FILE = '/tmp/g2-approve';
const PAIR_TTL = 120_000;
const ACCESS_TTL = 60 * 60_000;
const secret = () => randomBytes(32).toString('base64url');
const digest = (value: string) => createHash('sha256').update(value).digest();
const equal = (value: unknown, hash: Buffer) => typeof value === 'string' &&
  /^[A-Za-z0-9_-]{43}$/.test(value) && timingSafeEqual(digest(value), hash);

function readApproval(): { code: string; time: number } | undefined {
  try {
    const stat = lstatSync(APPROVAL_FILE);
    if (!stat.isFile() || stat.uid !== process.getuid?.() ||
        (stat.mode & 0o077) !== 0 || stat.size !== 8) return;
    const code = readFileSync(APPROVAL_FILE, 'utf8');
    unlinkSync(APPROVAL_FILE);
    return { code, time: stat.mtimeMs };
  } catch { return; }
}

// Device mode is only for an isolated, single-owner private instance.
// An SSH-side helper writes the approval. No network action accepts a code.
export class Pairing {
  private readonly pending = new Map<string, { hash: Buffer; since: number; checks: number; approved?: boolean }>();
  private session?: { hash: Buffer; expiresAt: number; timer: NodeJS.Timeout };
  private calls = 0;
  private window = Date.now();

  constructor(
    readonly onRevoke: () => void,
    private readonly approval: typeof readApproval = readApproval,
  ) {}

  private limit(): void {
    const now = Date.now();
    if (this.window + 60_000 <= now) {
      this.calls = 0;
      this.window = now;
    }
    if (++this.calls > 180) throw new BetaError(429, 'pair_rate_limited');
    for (const [code, item] of this.pending) {
      if (item.since + PAIR_TTL <= now) this.pending.delete(code);
    }
  }

  start() {
    this.limit();
    if (this.pending.size >= 4) throw new BetaError(429, 'pair_rate_limited');
    let code: string;
    do { code = String(randomInt(100_000_000)).padStart(8, '0'); } while (this.pending.has(code));
    const value = secret();
    const item = { hash: digest(value), since: Date.now(), checks: 0 };
    this.pending.set(code, item);
    setTimeout(() => {
      if (this.pending.get(code) === item) this.pending.delete(code);
    }, PAIR_TTL).unref();
    return { secret: value, code };
  }

  check(value: unknown) {
    this.limit();
    const match = [...this.pending].find(([, item]) => equal(value, item.hash));
    if (!match) throw new BetaError(401, 'pair_expired');
    const [, item] = match;
    if (++item.checks > 120) throw new BetaError(429, 'pair_rate_limited');
    const approval = this.approval();
    // Another device can poll first. Keep the decision bound to the exact
    // displayed code and never issue a token to a different secret.
    if (approval) {
      const approved = this.pending.get(approval.code);
      if (approved && approval.time >= approved.since) approved.approved = true;
    }
    return item.approved ? this.authorize() : { pending: true };
  }

  private authorize() {
    this.revoke();
    const accessToken = secret();
    const expiresAt = Date.now() + ACCESS_TTL;
    this.session = {
      hash: digest(accessToken), expiresAt,
      timer: setTimeout(() => this.revoke(), ACCESS_TTL).unref(),
    };
    return { accessToken, expiresAt };
  }

  valid(value: string): boolean {
    if (this.session && this.session.expiresAt <= Date.now()) this.revoke();
    return !!this.session && equal(value, this.session.hash);
  }

  revoke(): void {
    this.pending.clear();
    if (this.session) {
      clearTimeout(this.session.timer);
      this.session = undefined;
      this.onRevoke();
    }
  }
}

// Root-owned read-only bind, maintained outside the container. Reads only
// the pinned owner fingerprint and expiry, never database credentials.
export function hasOwnerLease(owner: string): boolean {
  try {
    const file = '/run/g2-owner/current';
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || stat.size > 1024) return false;
    const lease = JSON.parse(readFileSync(file, 'utf8'));
    const now = Date.now();
    return lease.ownerId === owner && Number.isSafeInteger(lease.expiresAt) &&
      now < lease.expiresAt && lease.expiresAt <= now + 120_000;
  } catch { return false; }
}
