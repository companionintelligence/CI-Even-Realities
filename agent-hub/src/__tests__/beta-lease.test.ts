import { describe, expect, it, vi } from 'vitest';
import { hasOwnerLease } from '../beta/pairing.ts';

const file = vi.hoisted(() => ({ stat: vi.fn(), read: vi.fn() }));
vi.mock('node:fs', async importOriginal => ({
  ...(await importOriginal<typeof import('node:fs')>()), lstatSync: file.stat, readFileSync: file.read,
}));

describe('private device owner lease', () => {
  it('accepts only a fresh root-owned owner match and rejects stale grants', () => {
    const ownerId = 'c'.repeat(64);
    const meta = { size: 128, uid: 0, mode: 0o644, isFile: () => true };
    file.stat.mockReturnValue(meta);
    const fresh = { ownerId, expiresAt: Date.now() + 60_000 };
    file.read.mockReturnValue(JSON.stringify(fresh));
    expect(hasOwnerLease(ownerId)).toBe(true);
    expect(hasOwnerLease('d'.repeat(64))).toBe(false);
    for (const change of [{ uid: 1000 }, { mode: 0o666 }, { size: 4096 }, { isFile: () => false }]) {
      file.stat.mockReturnValueOnce({ ...meta, ...change });
      expect(hasOwnerLease(ownerId)).toBe(false);
    }
    for (const bad of ['', '{', '{}', JSON.stringify({ ...fresh, expiresAt: Date.now() - 1 }),
      JSON.stringify({ ...fresh, expiresAt: Date.now() + 300_000 })]) {
      file.read.mockReturnValueOnce(bad);
      expect(hasOwnerLease(ownerId)).toBe(false);
    }
    file.stat.mockImplementationOnce(() => { throw Error('missing'); });
    expect(hasOwnerLease(ownerId)).toBe(false);
  });
});
