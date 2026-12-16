import { getSessionPrincipal } from '../sessions.ts';
import { boundedJson, discoverOpenCodeAgents } from '../targets.ts';
import type { AgentEvent } from '../events.ts';
import type { Adapter, ChatRequest, SessionContext } from './Adapter.ts';

interface OpenCodeOptions {
  serverUrl: string;
  password: string;
  timeoutMs?: number;
}

interface Binding {
  nativeId: string;
  agent: string;
  principal: string | undefined;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid OpenCode data');
  return value as Record<string, unknown>;
}

// OpenCode v2.5.1 packages/protocol/openapi.json, SessionMessagesResponse.
// The newest user message must be our queued prompt. Never fall back to an
// earlier answer, a tool result, or a reasoning part when a turn is incomplete.
function reply(data: unknown, messageId: string, agent: string): string {
  if (!Array.isArray(data)) throw new Error('Missing OpenCode messages');
  const messages = data.map(record);
  const index = messages.findIndex(m => m.type === 'user');
  if (index < 1 || messages[index]?.id !== messageId) throw new Error('Missing OpenCode prompt');
  const turn = messages.slice(0, index);
  const answer = turn.find(m => m.type === 'assistant');
  if (turn.some(m => m.type === 'idle' && m.outcome !== 'succeeded') ||
      !answer || answer.agent !== agent || answer.error || !Array.isArray(answer.content) ||
      (answer.finish !== undefined && answer.finish !== 'stop' && answer.finish !== 'length')) {
    throw new Error('Incomplete OpenCode turn');
  }
  const text = answer.content.map(record)
    .flatMap(part => part.type === 'text' && typeof part.text === 'string' ? [part.text] : [])
    .join('').trim();
  if (!text) throw new Error('No OpenCode reply');
  return text;
}

/** Bridge-created sessions only. Permissions and interactive forms stay in OpenCode. */
export class OpenCodeAdapter implements Adapter {
  readonly kind = 'opencode' as const;
  private readonly sessions = new Map<string, Binding>();
  private readonly active = new Map<string, AbortController>();

  constructor(private readonly opts: OpenCodeOptions) {}

  async dispose(sessionId: string): Promise<void> {
    this.active.get(sessionId)?.abort();
    this.sessions.delete(sessionId);
  }

  private async request(path: string, signal: AbortSignal, body?: object): Promise<unknown> {
    signal.throwIfAborted();
    const base = this.opts.serverUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Basic ${Buffer.from(`opencode:${this.opts.password}`).toString('base64')}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal, redirect: 'error', credentials: 'omit',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('OpenCode request failed');
    }
    if (response.status === 204) return;
    const envelope = await boundedJson(response, path.includes('/message?') ? 2 * 1024 * 1024 : undefined);
    signal.throwIfAborted();
    return record(envelope).data;
  }

  async *run(req: ChatRequest, ctx: SessionContext): AsyncIterable<AgentEvent> {
    const { sessionId } = ctx;
    const agent = typeof req.model === 'string' && /^opencode\/([A-Za-z0-9_.-]{1,64})$/.exec(req.model)?.[1];
    const latest = Array.isArray(req.messages) ? req.messages.at(-1) : undefined;
    if (!agent || latest?.role !== 'user' || typeof latest.content !== 'string' || !latest.content.trim()) {
      yield { type: 'error', message: 'Select an OpenCode agent and ask a question.' };
      return;
    }
    if (this.active.has(sessionId)) {
      yield { type: 'error', message: 'OpenCode is finishing the previous request. Try again shortly.' };
      return;
    }
    const principal = getSessionPrincipal(sessionId);
    const controller = new AbortController();
    this.active.set(sessionId, controller);
    const deadline = AbortSignal.timeout(this.opts.timeoutMs ?? 90_000);
    const signal = AbortSignal.any([ctx.signal, controller.signal, deadline]);
    let pending: string | undefined;
    try {
      yield { type: 'agent_status', kind: 'thinking' };
      signal.throwIfAborted();
      const agents = await discoverOpenCodeAgents({
        opencodeServerUrl: this.opts.serverUrl, opencodePassword: this.opts.password,
      }, signal);
      signal.throwIfAborted();
      if (!agents.some(item => item.model === req.model)) {
        yield { type: 'error', message: 'This OpenCode agent is unavailable. Refresh the agent list.' };
        return;
      }
      const binding = this.sessions.get(sessionId);
      if (binding && (binding.principal !== principal || binding.agent !== agent)) {
        throw new Error('OpenCode binding changed');
      }
      // Recheck the selected agent even when another client has edited the
      // session. Never accept a native ID, directory or permissions from req.
      const session = record(binding
        ? await this.request(`session/${binding.nativeId}`, signal)
        : await this.request('session', signal, { agent }));
      const nativeId = session.id;
      if (typeof nativeId !== 'string' || !/^ses[A-Za-z0-9_-]{1,128}$/.test(nativeId) ||
          (binding && binding.nativeId !== nativeId) || session.agent !== agent ||
          getSessionPrincipal(sessionId) !== principal) throw new Error('Unexpected OpenCode session');
      this.sessions.delete(sessionId);
      if (this.sessions.size >= 64) this.sessions.delete(this.sessions.keys().next().value!);
      this.sessions.set(sessionId, { nativeId, agent, principal });

      // The native session already holds its history. Send only the new user
      // input, without replaying untrusted system, assistant or tool messages.
      pending = nativeId;
      const queued = record(await this.request(`session/${nativeId}/prompt`, signal, {
        text: latest.content, delivery: 'queue',
      }));
      if (queued.type !== 'user' || queued.sessionID !== nativeId ||
          typeof queued.id !== 'string' || !queued.id.startsWith('msg_')) throw new Error('Invalid prompt');
      await this.request(`experimental/session/${nativeId}/wait`, signal, {});
      pending = undefined;
      const data = await this.request(`session/${nativeId}/message?order=desc&limit=64`, signal);
      const delta = reply(data, queued.id, agent);
      if (getSessionPrincipal(sessionId) !== principal || delta.includes(this.opts.password) ||
          delta.includes(Buffer.from(`opencode:${this.opts.password}`).toString('base64'))) {
        throw new Error('Unsafe OpenCode reply');
      }
      yield { type: 'text', delta };
      yield { type: 'agent_status', kind: 'done' };
    } catch {
      if (pending && signal.aborted) {
        // Finish cancellation before letting the next turn use this session.
        await this.request(`session/${pending}/interrupt`, AbortSignal.timeout(2000), {}).catch(() => {});
      }
      if (!ctx.signal.aborted && !controller.signal.aborted) {
        yield { type: 'error', message: deadline.aborted
          ? 'OpenCode timed out. Check OpenCode for pending permissions.'
          : 'OpenCode could not return an answer. Check the session in OpenCode.' };
      }
    } finally {
      this.active.delete(sessionId);
    }
  }
}
