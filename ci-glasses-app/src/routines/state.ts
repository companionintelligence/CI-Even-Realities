export const STORAGE_KEY = 'ci.companion.departure.v1';
export const MAX_ITEMS = 8;
export const MAX_LABEL = 24;

export type Routine = {
  day: string;
  items: { id: string; label: string; done: boolean }[];
  selected: number;
};

// Use the phone's calendar. A rolling 24-hour window would drift after a late start.
function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function initial(now = new Date()): Routine {
  return {
    day: localDay(now),
    items: ['Keys', 'Wallet', 'Work badge'].map((label, i) => ({
      id: `item-${i}`, label, done: false,
    })),
    selected: 0,
  };
}

export function rollDay(r: Routine, now = new Date()): Routine {
  const day = localDay(now);
  if (day === r.day) return r;
  return { day, items: r.items.map(item => ({ ...item, done: false })), selected: 0 };
}

export function move(r: Routine, delta: number): Routine {
  if (!Number.isSafeInteger(delta)) return r;
  const n = r.items.length;
  const selected = (r.selected + delta % n + n) % n;
  return selected === r.selected ? r : { ...r, selected };
}

export function toggle(r: Routine, index = r.selected): Routine {
  if (!Number.isInteger(index) || index < 0 || index >= r.items.length) return r;
  const items = r.items.map((item, i) => i === index ? { ...item, done: !item.done } : item);
  let selected = index;
  if (items[index].done) {
    // Skip completed items, wrapping once. On completion keep the last tap undoable.
    for (let step = 1; step < items.length; step++) {
      const next = (index + step) % items.length;
      if (!items[next].done) {
        selected = next;
        break;
      }
    }
  }
  return { ...r, items, selected };
}

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  const line = value.normalize('NFC').replace(/\s+/gu, ' ')
    .replace(/[\p{Cc}\p{Cs}\u200b\u202a-\u202e\u2066-\u2069]/gu, '').trim();
  const label = Array.from(line).slice(0, MAX_LABEL).join('').trimEnd();
  return /[^\s\p{Cf}\p{M}]/u.test(label) ? label : '';
}

export function customize(r: Routine, labels: string[]): Routine {
  const old = new Map(r.items.map(item => [item.label.toLowerCase(), item]));
  const ids = new Set(r.items.map(item => item.id));
  const seen = new Set<string>();
  const items: Routine['items'] = [];
  let next = 0;
  for (const raw of labels) {
    const label = cleanLabel(raw);
    const key = label.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const previous = old.get(key);
    if (previous) {
      items.push({ ...previous, label });
    } else {
      while (ids.has(`item-${next}`)) next++;
      items.push({ id: `item-${next++}`, label, done: false });
    }
    if (items.length === MAX_ITEMS) break;
  }
  if (!items.length) return r;
  const selected = items.findIndex(item => item.id === r.items[r.selected].id);
  const fallback = items.findIndex(item => !item.done);
  return { ...r, items, selected: selected < 0 ? Math.max(0, fallback) : selected };
}

export function encode({ day, items, selected }: Routine): string {
  return JSON.stringify({ day, items: items.map(({ id, label, done }) => ({ id, label, done })), selected });
}

export function decode(raw: string | null | undefined, now = new Date()): Routine {
  if (!raw || raw.length > 8192) return initial(now);
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data?.items)) return initial(now);
    const items: Routine['items'] = [];
    let selected = 0;
    for (const [index, row] of data.items.entries()) {
      const label = cleanLabel(row?.label);
      if (!label || typeof row.id !== 'string' || !/^item-\d{1,2}$/.test(row.id)) continue;
      if (items.some(item => item.id === row.id || item.label.toLowerCase() === label.toLowerCase())) continue;
      if (data.selected === index) selected = items.length;
      items.push({ id: row.id, label, done: row.done === true });
      if (items.length === MAX_ITEMS) break;
    }
    if (!items.length) return initial(now);
    return rollDay({ day: data.day, items, selected }, now);
  } catch {
    return initial(now);
  }
}
