import type { BackendKind, ChatMessage } from './adapters/Adapter.ts';

interface Access {
  principal: string;
  allowedKinds: ReadonlySet<BackendKind> | null;
}

interface Route {
  kind: BackendKind;
  model: string;
  useMemory: boolean;
}

export interface ConversationInput extends Route {
  sessionId: string;
  messages: readonly ChatMessage[];
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface Summary extends Route {
  id: string;
  title: string;
  updatedAt: number;
  status: 'active' | 'complete' | 'error';
}

interface Entry extends Omit<Summary, 'title'> {
  principal: string;
  generation: symbol;
  turns: Array<{ user: Message; assistant?: Message }>;
}

export interface ConversationTurn {
  append(delta: string): void;
  complete(): void;
  error(): void;
}

const ignored: ConversationTurn = Object.freeze({ append() {}, complete() {}, error() {} });
const MAX_CONVERSATIONS = 32;
const MAX_TURNS = 12;
const MAX_CHARS = 4096;
const IDLE_MS = 60 * 60 * 1000;
const OMITTED = '[Private content omitted]';

// Never copy request bodies, headers, metadata, adapter errors or tool events.
// Also suppress recognisable credentials pasted into user or assistant text.
const PRIVATE_TEXT = [
  /\bbearer\s+[\w+/.-]+|\bbasic\s+[\w+/]{16,}={0,2}/i,
  /(?:authorization|cookie|password|passwd|api[-_ ]?key|secret|token|code_verifier)["']?\s*(?:[:=]|\bis\b)/i,
  /\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|eyJ[\w-]+\.)[\w-]+/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|data:audio\//i,
  /[?&](?:code|signature|key|session|auth)=/i,
  /:\/\/[^\s/@]+:[^\s/@]+@/,
];

function sensitive(value: string): boolean {
  return PRIVATE_TEXT.some((pattern) => pattern.test(value));
}

function bounded(value: string): string {
  // Copy long slices so retaining a short preview cannot pin a huge source string.
  return value.length <= MAX_CHARS ? value : Buffer.from(value.slice(0, MAX_CHARS)).toString();
}

function visible(auth: Access, route: Route): boolean {
  return /^portal:\S{1,256}$/.test(auth.principal) && !!auth.allowedKinds &&
    auth.allowedKinds.has(route.kind) && (!route.useMemory || auth.allowedKinds.has('memory'));
}

function summary(entry: Entry): Summary {
  const { id, kind, model, useMemory, updatedAt, status } = entry;
  const first = entry.turns[0]!.user.content.replace(/\s+/g, ' ').trim();
  const title = Array.from(first).slice(0, 72).join('');
  return { id, kind, model, useMemory, title, updatedAt, status };
}

/**
 * One archive per router. The session ID used for resume is bound to a
 * single owner and route, including whether recall and write-back were enabled.
 * A shared static key or a loopback connection cannot identify a person.
 */
export class ConversationArchive {
  private readonly entries = new Map<string, Entry>();
  private expiry?: NodeJS.Timeout;

  constructor(private readonly onRemove?: (id: string) => void) {}

  private remove(id: string): void {
    if (this.entries.delete(id)) this.onRemove?.(id);
  }

  forget(auth: Access, id: string): boolean {
    this.prune();
    const entry = this.entries.get(id);
    if (!entry || entry.principal !== auth.principal || !visible(auth, entry)) return false;
    this.remove(id);
    this.prune();
    return true;
  }

  // One timer per archive. A stream can move the next deadline later, so
  // recheck timestamps on wakeup without capturing individual conversations.
  private scheduleExpiry(): void {
    if (this.expiry || this.entries.size === 0) return;
    const oldest = Math.min(...Array.from(this.entries.values(), entry => entry.updatedAt));
    this.expiry = setTimeout(() => {
      this.expiry = undefined;
      this.prune();
      this.scheduleExpiry();
    }, Math.max(1, oldest + IDLE_MS - Date.now())).unref();
  }

  private prune(): void {
    const cutoff = Date.now() - IDLE_MS;
    for (const [id, entry] of this.entries) {
      if (entry.updatedAt <= cutoff) this.remove(id);
    }
    if (this.entries.size === 0 && this.expiry) {
      clearTimeout(this.expiry);
      this.expiry = undefined;
    }
  }

  private touch(entry: Entry): void {
    entry.updatedAt = Date.now();
    this.entries.delete(entry.id);
    this.entries.set(entry.id, entry);
    this.scheduleExpiry();
  }

  list(auth: Access): { conversations: Summary[] } {
    this.prune();
    const conversations = [...this.entries.values()].reverse()
      .filter(entry => entry.principal === auth.principal && visible(auth, entry))
      .map(summary);
    return { conversations };
  }

  detail(auth: Access, id: string): { conversation: Summary & { messages: Message[] } } | undefined {
    this.prune();
    const entry = this.entries.get(id);
    if (!entry || entry.principal !== auth.principal || !visible(auth, entry)) return undefined;
    const messages = entry.turns.flatMap(({ user, assistant }) =>
      assistant?.content.trim() ? [{ ...user }, { ...assistant }] : [{ ...user }]
    );
    return { conversation: { ...summary(entry), messages } };
  }

  /** Call before binding a session, even when the new caller has no archive access. */
  canBind(auth: Access, input: ConversationInput): boolean {
    this.prune();
    const entry = this.entries.get(input.sessionId);
    if (!entry) return true;
    return entry.principal === auth.principal && visible(auth, entry) &&
      entry.kind === input.kind && entry.model === input.model && entry.useMemory === input.useMemory;
  }

  begin(auth: Access, input: ConversationInput): ConversationTurn {
    const { sessionId: id, kind, model, useMemory, messages } = input;
    if (!visible(auth, input) || !this.canBind(auth, input)) return ignored;
    if (kind === 'auto' || typeof useMemory !== 'boolean' ||
        typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || sensitive(id) ||
        typeof model !== 'string' || !/^[a-zA-Z0-9_.:+/-]{1,128}$/.test(model) || sensitive(model)) return ignored;

    // Accept the new user turn only. A caller cannot seed earlier messages,
    // assistant responses or system/tool instructions by replaying a history.
    const latest = Array.isArray(messages) ? messages.at(-1) : undefined;
    if (latest?.role !== 'user' || typeof latest.content !== 'string') return ignored;
    const text = bounded(latest.content).trim();
    if (!text) return ignored;

    let entry = this.entries.get(id);
    const generation = Symbol();
    if (!entry) {
      if (this.entries.size >= MAX_CONVERSATIONS) {
        // Keep live turns while there is completed history to evict.
        const oldest = [...this.entries.values()].find(e => e.status !== 'active');
        if (!oldest) return ignored;
        this.remove(oldest.id);
      }
      entry = { id, principal: auth.principal, kind, model, useMemory, updatedAt: Date.now(),
        generation, status: 'active', turns: [] };
    } else {
      entry.generation = generation;
      entry.status = 'active';
    }
    entry.turns.push({ user: {
      role: 'user', content: sensitive(text) ? OMITTED : text, timestamp: Date.now(),
    } });
    if (entry.turns.length > MAX_TURNS) entry.turns.shift();
    this.touch(entry);
    return this.handle(id, generation);
  }

  // Keep only a short identifier and generation in the adapter callbacks. A
  // late delta, cancellation or completion cannot touch a later turn or bring
  // an evicted conversation back to life.
  private handle(id: string, generation: symbol): ConversationTurn {
    const update = (status: Summary['status'], delta?: string) => {
      const entry = this.entries.get(id);
      if (!entry || entry.generation !== generation || entry.status !== 'active') return;
      if (entry.updatedAt <= Date.now() - IDLE_MS) {
        this.prune();
        return;
      }
      if (status === 'active') {
        if (!delta || typeof delta !== 'string') return;
        const turn = entry.turns.at(-1)!;
        const current = turn.assistant?.content ?? '';
        if (current === OMITTED || current.length >= MAX_CHARS) return;
        const content = bounded(current + bounded(delta));
        turn.assistant = {
          role: 'assistant',
          content: sensitive(content) ? OMITTED : content,
          timestamp: turn.assistant?.timestamp ?? Date.now(),
        };
      }
      entry.status = status;
      this.touch(entry);
    };
    return {
      append: delta => update('active', delta),
      error: () => update('error'),
      complete: () => update('complete'),
    };
  }
}
