import { authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';
import type { BackendConfig, BackendKind } from '../config/Settings.ts';

export interface HubTarget {
  kind: BackendKind;
  model: string;
  label: string;
}

export interface ConversationSummary {
  id: string;
  kind: BackendKind;
  model: string;
  title: string;
  updatedAt: number;
  useMemory: boolean;
  status: 'active' | 'complete' | 'error';
}

export interface HubConversation extends ConversationSummary {
  messages: { role: 'user' | 'assistant'; content: string; timestamp: number }[];
}

/** Only a missing bridge route permits a fallback to the legacy UI. */
export class DirectoryUnavailable extends Error {
  constructor() {
    super('This Companion bridge does not support the requested directory route.');
    this.name = 'DirectoryUnavailable';
  }
}

const KINDS = new Set<string>([
  'openai', 'local-llm', 'claude-cli', 'codex-cli', 'openclaw', 'hermes', 'opencode', 'memory', 'auto',
] satisfies BackendKind[]);

function invalid(): never {
  throw new Error('Invalid Companion directory response.');
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) invalid();
  return value;
}

function conversationId(value: unknown): string {
  const id = text(value);
  // Match the Bridge's session ID grammar before building an authenticated URL.
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) invalid();
  return id;
}

function timestamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) invalid();
  return value;
}

function route(row: Record<string, unknown>): Pick<HubTarget, 'kind' | 'model'> {
  const kind = text(row.kind);
  if (!KINDS.has(kind)) invalid();
  return { kind: kind as BackendKind, model: text(row.model) };
}

function summary(row: Record<string, unknown>): ConversationSummary {
  const { status, useMemory } = row;
  if (typeof useMemory !== 'boolean') invalid();
  if (status !== 'active' && status !== 'complete' && status !== 'error') invalid();
  return {
    ...route(row), id: conversationId(row.id), title: text(row.title),
    updatedAt: timestamp(row.updatedAt), status, useMemory,
  };
}

export class HubDirectory {
  constructor(
    private readonly config: BackendConfig,
    private readonly provider: TokenProvider,
    private readonly isCurrent: () => boolean,
  ) {}

  async targets(): Promise<HubTarget[]> {
    const { targets } = await this.get('/v1/targets');
    if (!Array.isArray(targets)) invalid();
    return targets.map((entry: unknown) => {
      const row = record(entry);
      return { ...route(row), label: text(row.label) };
    });
  }

  async conversations(): Promise<ConversationSummary[]> {
    const { conversations } = await this.get('/v1/conversations');
    if (!Array.isArray(conversations)) invalid();
    return conversations.map((entry: unknown) => summary(record(entry)));
  }

  async conversation(id: string): Promise<HubConversation> {
    const path = `/v1/conversations/${encodeURIComponent(conversationId(id))}`;
    const row = record((await this.get(path)).conversation);
    if (row.id !== id || !Array.isArray(row.messages)) invalid();
    const messages = row.messages.map((entry: unknown): HubConversation['messages'][number] => {
      const { role, content, timestamp: time } = record(entry);
      if (role !== 'user' && role !== 'assistant') invalid();
      return { role, content: text(content), timestamp: timestamp(time) };
    });
    return { ...summary(row), messages };
  }

  private async get(path: string): Promise<Record<string, unknown>> {
    const { baseUrl, authMode } = this.config;
    const epoch = this.provider.getSessionEpoch?.();
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && this.isCurrent() &&
      this.provider.getSessionEpoch?.() === epoch;
    // Bound token lookup, refresh and body decoding together. A late token must
    // never start a request after the UI has timed out or switched accounts.
    const load = async () => {
      const res = await authedFetch(
        this.provider, undefined, `${baseUrl.replace(/\/+$/, '')}${path}`, authMode,
        bearer => ({
          method: 'GET', headers: bearerHeaders(bearer), cache: 'no-store', signal: controller.signal,
        }),
        current,
      );
      const data: unknown = res.ok && current() ? await res.json() : undefined;
      return { res, data };
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Directory timeout'));
      }, 8000);
    });
    const { res, data } = await Promise.race([load(), deadline])
      .catch(() => {
        // Provider and network exceptions can contain credentials or private URLs.
        if (controller.signal.aborted) throw new Error('Companion directory timed out.');
        if (!current()) throw new Error('Companion session or backend settings changed.');
        throw new Error('Could not load the Companion directory. Check your connection and sign-in.');
      })
      .finally(() => clearTimeout(timer));
    if (!current()) throw new Error('Companion session or backend settings changed.');
    if ([404, 405, 501].includes(res.status)) throw new DirectoryUnavailable();
    if (!res.ok) throw new Error(`Companion directory request failed (HTTP ${res.status}).`);
    return record(data);
  }
}
