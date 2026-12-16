import type { ConversationSummary, HubConversation, HubTarget } from '../ai/HubDirectory.ts';
import type { BackendConfig, BackendKind } from '../config/Settings.ts';

export function targetLabel(route: Pick<HubTarget, 'kind' | 'model'>): string {
  const agents: Partial<Record<BackendKind, string>> = {
    'codex-cli': 'Codex', 'claude-cli': 'Claude Code', hermes: 'Hermes',
    opencode: 'OpenCode', openclaw: 'OpenClaw', memory: 'Memory', auto: 'Assistant',
  };
  if (route.kind === 'opencode' && route.model.startsWith('opencode/')) {
    return 'OpenCode · ' + route.model.slice(9);
  }
  return agents[route.kind] ?? (isCompanionModel(route.model) ? 'Companion' : route.model);
}

export function isCompanionModel(model: string): boolean {
  return model === 'ci-companion' || model === 'ci-companion:latest';
}

export function currentTarget(config: BackendConfig): HubTarget {
  const { backendKind: kind, model } = config;
  return { kind, model, label: targetLabel({ kind, model }) };
}

export function sameTarget(a: Pick<HubTarget, 'kind' | 'model'>, b: Pick<HubTarget, 'kind' | 'model'>): boolean {
  return a.kind === b.kind && a.model === b.model;
}

// Scan the whole first question before truncating it. Keep these checks in
// step with agent-hub/src/conversations.ts for phones on older bridges too.
const PRIVATE_TEXT = [
  /\bbearer\s+[\w+/.-]+|\bbasic\s+[\w+/]{16,}={0,2}/i,
  /(?:authorization|cookie|password|passwd|api[-_ ]?key|secret|token|code_verifier)["']?\s*(?:[:=]|\bis\b)/i,
  /\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|eyJ[\w-]+\.)[\w-]+/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|data:audio\//i,
  /[?&](?:code|signature|key|session|auth)=/i,
  /:\/\/[^\s/@]+:[^\s/@]+@/,
];

function inboxTitle(value: string): string {
  if (PRIVATE_TEXT.some(pattern => pattern.test(value))) return '[Private content omitted]';
  return Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, 72).join('');
}

// A detail object is structurally a summary too. Never retain its body in the list.
function inboxSummary(row: ConversationSummary): ConversationSummary {
  const { id, kind, model, title, updatedAt, status, useMemory } = row;
  return { id, kind, model, title: inboxTitle(title), updatedAt, status, useMemory };
}

/** Only hold chat text for this foreground account. Never serialize to browser or SDK storage. */
export class Conversations {
  private local = new Map<string, HubConversation>();
  private remote = new Map<string, ConversationSummary>();

  clear(): void {
    this.local.clear();
    this.remote.clear();
  }

  begin(id: string, cfg: BackendConfig, content: string): void {
    const now = Date.now();
    const prior = this.local.get(id);
    const { kind, model } = currentTarget(cfg);
    const row: HubConversation = prior ?? {
      id, kind, model, useMemory: cfg.useMemory, updatedAt: now,
      status: 'active', title: inboxTitle(content), messages: [],
    };
    if (!sameTarget(row, {kind, model}) || row.useMemory !== cfg.useMemory) return;
    row.messages.push({ role: 'user', content, timestamp: now });
    row.status = 'active';
    row.updatedAt = now;
    this.remember(row);
  }

  finish(id: string, reply: string, success: boolean): void {
    const thread = this.local.get(id);
    if (!thread || thread.status !== 'active') return;
    thread.status = success ? 'complete' : 'error';
    thread.updatedAt = Date.now();
    if (success) thread.messages.push({ role: 'assistant', content: reply, timestamp: thread.updatedAt });
    this.remember(thread);
  }

  remember(thread: HubConversation): void {
    this.local.delete(thread.id);
    this.local.set(thread.id, {
      ...thread, title: this.remote.get(thread.id)?.title ?? inboxTitle(thread.title),
      messages: thread.messages.slice(-40),
    });
    if (this.local.size > 24) {
      const oldest = this.local.keys().next().value;
      if (oldest !== undefined) this.local.delete(oldest);
    }
  }

  sync(rows: ConversationSummary[]): void {
    this.remote.clear();
    for (const row of rows) {
      const summary = inboxSummary(row);
      this.remote.set(row.id, summary);
      // Preserve the bridge's redaction if the next refresh goes offline.
      const local = this.local.get(row.id);
      if (local) local.title = summary.title;
    }
  }

  rows(): ConversationSummary[] {
    const combined = new Map(this.remote);
    for (const [id, local] of this.local) {
      // A phone clock may run ahead of the Hub. Never replace a Hub summary
      // with a local transcript or resurrect its unredacted title.
      if (combined.has(id)) continue;
      combined.set(id, inboxSummary(local));
    }
    return [...combined.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  fromHub(id: string): boolean { return this.remote.has(id); }
  getLocal(id: string): HubConversation | undefined { return this.local.get(id); }
}
