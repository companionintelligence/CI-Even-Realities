/**
 * codexCli.ts
 *
 * Adapter that drives the current OpenAI Codex CLI in JSONL exec mode.
 * Each turn is a new process; `thread.started` supplies the id passed to
 * `codex exec resume` on the next turn. Exec has no interactive approval
 * channel, so it runs read-only and does not offer permission prompts.
 *
 * Subprocess invocation:
 *
 *   codex exec --json --sandbox read-only -
 *   codex exec resume --json <threadId> -
 *
 * If the binary's CLI flags change, override via `CODEX_BIN` and a wrapper
 * script — the adapter only assumes JSON lines on stdout / stdin.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Adapter, ChatRequest, SessionContext } from './Adapter.ts';
import type { AgentEvent } from '../events.ts';

export interface CodexCliOptions {
  binary: string;
  cwd: string;
  /**
   * Kill the subprocess if no event arrives on stdout for this long (ms).
   * Guards against a hung CLI leaving the HUD stuck on "thinking…" forever.
   * Default 45s.
   */
  inactivityTimeoutMs?: number;
  /** Hard ceiling on a turn's total duration regardless of activity (ms). Default 5min. */
  wallClockMaxMs?: number;
  /**
   * While waiting with no new event but before either hard deadline above,
   * emit a heartbeat status at this interval so the HUD doesn't look frozen
   * during a slow tool call (ms). Default 5s.
   */
  heartbeatIntervalMs?: number;
}

const DEFAULT_INACTIVITY_TIMEOUT_MS = 45_000;
const DEFAULT_WALL_CLOCK_MAX_MS = 300_000;
const DEFAULT_HEARTBEAT_INTERVAL_MS = 5_000;

interface ProcHandle {
  child: ChildProcessWithoutNullStreams;
  queue: AgentEvent[];
  resolve: ((v: { value: AgentEvent | null; done: boolean }) => void) | null;
  finished: boolean;
  closed: boolean;
  emittedText: Map<string, string>;
}

export class CodexCliAdapter implements Adapter {
  readonly kind = 'codex-cli' as const;
  private procs = new Map<string, ProcHandle>();
  private threads = new Map<string, string>();

  constructor(private opts: CodexCliOptions) {}

  async *run(
    req: ChatRequest,
    ctx: SessionContext
  ): AsyncIterable<AgentEvent> {
    const userText = lastUserText(req);
    if (!userText) {
      yield { type: 'error', message: 'no user message' };
      return;
    }

    const handle = this.ensureProc(ctx.sessionId, userText);
    yield { type: 'agent_status', kind: 'thinking' };

    const abort = () => this.killProc(ctx.sessionId);
    ctx.signal.addEventListener('abort', abort, { once: true });

    const inactivityTimeoutMs =
      this.opts.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS;
    const wallClockMaxMs = this.opts.wallClockMaxMs ?? DEFAULT_WALL_CLOCK_MAX_MS;
    const heartbeatIntervalMs =
      this.opts.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    const turnStart = Date.now();
    let lastActivity = turnStart;

    try {
      while (true) {
        const wallClockRemaining = wallClockMaxMs - (Date.now() - turnStart);
        if (wallClockRemaining <= 0) {
          this.killProc(ctx.sessionId);
          yield { type: 'error', message: 'codex subprocess exceeded max turn duration' };
          return;
        }
        const inactivityRemaining =
          inactivityTimeoutMs - (Date.now() - lastActivity);
        if (inactivityRemaining <= 0) {
          this.killProc(ctx.sessionId);
          yield { type: 'error', message: 'codex subprocess inactivity timeout' };
          return;
        }
        const waitMs = Math.max(
          1,
          Math.min(heartbeatIntervalMs, inactivityRemaining, wallClockRemaining)
        );

        const next = await this.dequeueWithTimeout(handle, waitMs);
        if (next.timedOut) {
          // Only a genuine heartbeat (well before either hard deadline) gets
          // a status ping — see claudeCli.ts for the same pattern.
          const stillInactive = Date.now() - lastActivity < inactivityTimeoutMs;
          const stillWithinWallClock = Date.now() - turnStart < wallClockMaxMs;
          if (stillInactive && stillWithinWallClock) {
            yield { type: 'agent_status', kind: 'executing' };
          }
          continue;
        }
        if (next.done) {
          yield { type: 'error', message: 'codex subprocess exited' };
          return;
        }
        lastActivity = Date.now();
        const evt = next.value!;
        yield evt;
        if (evt.type === 'error') {
          this.killProc(ctx.sessionId);
          return;
        }
        if (evt.type === 'agent_status' && evt.kind === 'done') return;
      }
    } finally {
      ctx.signal.removeEventListener('abort', abort);
      if (!handle.finished) this.killProc(ctx.sessionId);
    }
  }

  async approve(): Promise<boolean> {
    return false;
  }

  async dispose(sessionId: string): Promise<void> {
    this.killProc(sessionId);
    this.threads.delete(sessionId);
  }

  // ──────────────────────────────────────────────────────────────────────────

  private ensureProc(sessionId: string, prompt: string): ProcHandle {
    this.killProc(sessionId);
    const threadId = this.threads.get(sessionId);
    const args = threadId
      ? ['exec', 'resume', '--json', '-c', 'sandbox_mode="read-only"', threadId, '-']
      : ['exec', '--json', '--sandbox', 'read-only', '-'];

    const child = spawn(
      this.opts.binary,
      args,
      { cwd: this.opts.cwd, stdio: ['pipe', 'pipe', 'pipe'] }
    );

    const handle: ProcHandle = {
      child,
      queue: [],
      resolve: null,
      finished: false,
      closed: false,
      emittedText: new Map(),
    };

    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as Record<string, unknown>;
          if (parsed['type'] === 'thread.started' && typeof parsed['thread_id'] === 'string') {
            this.threads.set(sessionId, parsed['thread_id']);
          }
          for (const evt of translate(parsed, handle)) {
            this.enqueue(handle, evt);
          }
        } catch {
          // skip non-JSON
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      console.warn('[codex-cli stderr]', chunk.trim());
    });
    child.on('error', (error: Error) => {
      if (!handle.finished) {
        handle.finished = true;
        this.enqueue(handle, { type: 'error', message: `codex failed to start: ${error.message}` });
      }
    });
    child.on('exit', (code: number | null) => {
      if (!handle.finished) {
        handle.finished = true;
        this.enqueue(handle, {
          type: 'error',
          message: `codex subprocess exited before turn.completed (exit ${code ?? 'unknown'})`,
        });
      }
      handle.closed = true;
      if (handle.resolve) {
        const resolve = handle.resolve;
        handle.resolve = null;
        resolve({ value: null, done: true });
      }
      if (this.procs.get(sessionId) === handle) this.procs.delete(sessionId);
    });

    this.procs.set(sessionId, handle);
    child.stdin.end(prompt);
    return handle;
  }

  private enqueue(handle: ProcHandle, evt: AgentEvent): void {
    if (handle.resolve) {
      const r = handle.resolve;
      handle.resolve = null;
      r({ value: evt, done: false });
    } else {
      handle.queue.push(evt);
    }
  }

  /**
   * Clear the pending resolver on timeout. Otherwise an event arriving between
   * a heartbeat and the next dequeue could resolve an abandoned promise and
   * disappear from the stream.
   */
  private dequeueWithTimeout(
    handle: ProcHandle,
    timeoutMs: number
  ): Promise<{ value: AgentEvent | null; done: boolean; timedOut: boolean }> {
    if (handle.queue.length > 0) {
      return Promise.resolve({ value: handle.queue.shift()!, done: false, timedOut: false });
    }
    if (handle.closed) {
      return Promise.resolve({ value: null, done: true, timedOut: false });
    }
    return new Promise((resolve) => {
      const onEvent = (result: { value: AgentEvent | null; done: boolean }) => {
        clearTimeout(timer);
        resolve({ ...result, timedOut: false });
      };
      const timer = setTimeout(() => {
        if (handle.resolve === onEvent) handle.resolve = null;
        resolve({ value: null, done: false, timedOut: true });
      }, timeoutMs);
      handle.resolve = onEvent;
    });
  }

  private killProc(sessionId: string): void {
    const handle = this.procs.get(sessionId);
    if (!handle) return;
    handle.finished = true;
    handle.closed = true;
    handle.queue.length = 0;
    handle.child.kill('SIGTERM');
    const r = handle.resolve;
    handle.resolve = null;
    r?.({ value: null, done: true });
    this.procs.delete(sessionId);
  }
}

function lastUserText(req: ChatRequest): string {
  for (let i = req.messages.length - 1; i >= 0; i--) {
    const m = req.messages[i];
    if (m && m.role === 'user') return m.content;
  }
  return '';
}

function translate(
  ev: Record<string, unknown>,
  handle: ProcHandle
): AgentEvent[] {
  const type = ev['type'];
  if (type === 'item.started' || type === 'item.updated' || type === 'item.completed') {
    const item = ev['item'];
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    if (value['type'] === 'command_execution' && type === 'item.started') {
      return [{ type: 'agent_status', kind: 'executing', label: 'running command' }];
    }
    if (value['type'] === 'agent_message' && typeof value['text'] === 'string') {
      const id = typeof value['id'] === 'string' ? value['id'] : 'agent_message';
      const previous = handle.emittedText.get(id) ?? '';
      const text = value['text'];
      const delta = text.startsWith(previous) ? text.slice(previous.length) : text;
      handle.emittedText.set(id, text);
      return delta ? [{ type: 'text', delta }] : [];
    }
  }
  if (type === 'turn.completed') {
    handle.finished = true;
    return [{ type: 'agent_status', kind: 'done' }];
  }
  if (type === 'turn.failed' || type === 'error' || type === 'approval_request') {
    handle.finished = true;
    const detail = ev['error'];
    const message = typeof ev['message'] === 'string'
      ? ev['message']
      : detail && typeof detail === 'object' &&
        typeof (detail as Record<string, unknown>)['message'] === 'string'
        ? (detail as Record<string, string>)['message']!
        : type === 'approval_request'
          ? 'Codex requested an interactive approval; exec mode cannot grant it'
          : 'codex turn failed';
    return [{ type: 'error', message }];
  }
  return [];
}
