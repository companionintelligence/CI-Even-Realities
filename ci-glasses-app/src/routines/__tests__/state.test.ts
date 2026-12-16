import { describe, expect, it } from 'vitest';
import { customize, decode, encode, initial, MAX_ITEMS, MAX_LABEL, move, rollDay, toggle } from '../state.ts';

const tonight = new Date(2026, 11, 31, 23, 59, 59);
const midnight = new Date(2027, 0, 1);
const fresh = initial(tonight);

describe('daily departure checklist', () => {
  it('starts ready to use without a profile', () => {
    expect(fresh.day).toBe('2026-12-31');
    expect(fresh.items.map(i => i.label)).toEqual(['Keys', 'Wallet', 'Work badge']);
    expect(fresh.items.every(i => !i.done)).toBe(true);
    expect(fresh.selected).toBe(0);
  });

  it('wraps swipes and ignores invalid gestures and stale indices', () => {
    expect(move(fresh, -1).selected).toBe(2);
    expect(move(move(fresh, -7), 1).selected).toBe(0);
    expect(move(fresh, 10).selected).toBe(1);
    expect(move(fresh, NaN)).toBe(fresh);
    for (const index of [-1, 3, 1.5, NaN]) expect(toggle(fresh, index)).toBe(fresh);
  });

  it('checks a specific phone item or the current lens item and skips completed ones', () => {
    const wallet = toggle(fresh, 1);
    expect(wallet.selected).toBe(2);
    const badge = toggle(wallet);
    expect(badge.selected).toBe(0);
    const complete = toggle(badge);
    expect(complete.items.every(i => i.done)).toBe(true);
    expect(complete.selected).toBe(0);
    expect(toggle(complete)).toEqual(badge);
    expect(toggle(wallet, 0).selected).toBe(2);
    expect(fresh.items.every(i => !i.done)).toBe(true);
  });

  it('can check and undo a one-item list', () => {
    const one = customize(fresh, ['Glasses']);
    expect(move(one, -1)).toBe(one);
    expect(toggle(one).items[0].done).toBe(true);
    expect(toggle(toggle(one))).toEqual(one);
  });

  it('preserves checks and focus by label across reordering and clears new items', () => {
    const checked = toggle(fresh);
    const reordered = customize(checked, ['Wallet', 'Sunglasses', ' KEYS ']);
    expect(reordered.items[0]).toEqual(checked.items[1]);
    expect(reordered.selected).toBe(0);
    expect(reordered.items[2]).toEqual({ ...checked.items[0], label: 'KEYS' });
    expect(reordered.items[1].done).toBe(false);
    expect(customize(reordered, ['Keys', 'Sunglasses']).selected).toBe(1);
    expect(customize(reordered, ['Keys']).selected).toBe(0);
  });

  it('ignores invalid or blank edits and deduplicates normalized single-line labels', () => {
    expect(customize(fresh, [])).toBe(fresh);
    expect(customize(fresh, ['  ', '\u0000', '\u200b', '\u200d', '\ud800'])).toBe(fresh);
    const r = customize(fresh, ['\tWork\n badge ', 'work BADGE', 'Café', 'Cafe\u0301', '\u202eKeys']);
    expect(r.items.map(i => i.label)).toEqual(['Work badge', 'Café', 'Keys']);
  });

  it('bounds labels by code point, deduplicates after clipping and limits the number of items', () => {
    const full = '🚲'.repeat(MAX_LABEL);
    const labels = [full + '1', full + '2', ...Array.from({ length: 20 }, (_, i) => 'Bag ' + i)];
    const r = customize(fresh, labels);
    expect(r.items).toHaveLength(MAX_ITEMS);
    expect(r.items[0].label).toBe(full);
    expect(r.items[1].label).toBe('Bag 0');
    expect(new Set(r.items.map(i => i.id)).size).toBe(MAX_ITEMS);
  });

  it('resets progress at local midnight even between sessions, keeping personalized items', () => {
    const saved = toggle(customize(fresh, ['Water', 'Wallet', 'Keys']));
    expect(rollDay(saved, tonight)).toBe(saved);
    expect(decode(encode(saved), tonight)).toEqual(saved);
    const tomorrow = rollDay(saved, midnight);
    expect(tomorrow.day).toBe('2027-01-01');
    expect(tomorrow.items).toEqual(saved.items.map(i => ({ ...i, done: false })));
    expect(tomorrow.selected).toBe(0);
    expect(decode(encode(saved), midnight)).toEqual(tomorrow);
  });

  it('saves only checklist data', () => {
    const extra = { ...fresh, debug: 'unused', items: fresh.items.map(i => ({ ...i, extra: 'unused' })) };
    expect(JSON.parse(encode(extra))).toEqual(fresh);
  });

  it('falls back to defaults for missing, malformed or unusable data', () => {
    for (const raw of [null, undefined, '', '{', 'null', '[]', '{"items":[null,4,{}]}', 'x'.repeat(9000)]) {
      expect(decode(raw, tonight)).toEqual(fresh);
    }
  });

  it('salvages valid entries and restores focus safely around invalid rows', () => {
    const [keys, wallet, badge] = fresh.items;
    const items = [null, { ...keys, done: 'false' }, { ...wallet, label: 'keys' },
      { ...wallet, id: keys.id }, badge];
    const recovered = decode(JSON.stringify({ ...fresh, items, selected: 4 }), tonight);
    expect(recovered.items).toEqual([keys, badge]);
    expect(recovered.selected).toBe(1);
    expect(decode(JSON.stringify({ ...fresh, selected: 10 }), tonight).selected).toBe(0);
  });
});
