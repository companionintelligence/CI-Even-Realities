import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { CodexCliAdapter } from '../codexCli.ts';
import type { ChatRequest, SessionContext } from '../Adapter.ts';
import type { AgentEvent } from '../../events.ts';

/** Minimal fake `ChildProcessWithoutNullStreams` driven by the test. */
class FakeChild extends EventEmitter {
  stdin = { end: vi.fn() };
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  killed = false;

  constructor() {
    super();
    (this.stdout as unknown as { setEncoding: (e: string) => void }).setEncoding = vi.fn();
    (this.stderr as unknown as { setEncoding: (e: string) => void }).setEncoding = vi.fn();
  }

  kill(): boolean {
    this.killed = true;
    this.emit('exit');
    return true;
  }

  emitLine(obj: unknown): void {
    this.stdout.emit('data', `${JSON.stringify(obj)}\n`);
  }
}

let spawned: FakeChild[] = [];

vi.mock('node:child_process', () => ({
  spawn: vi.fn(() => {
    const child = new FakeChild();
    spawned.push(child);
    return child;
  }),
}));

function req(text = 'hi'): ChatRequest {
  return { model: 'm', stream: true, messages: [{ role: 'user', content: text }] };
}

function ctx(signal: AbortSignal = new AbortController().signal): SessionContext {
  return { sessionId: 's1', signal };
}

function pump(iter: AsyncIterable<AgentEvent>): {
  events: AgentEvent[];
  done: Promise<void>;
} {
  const events: AgentEvent[] = [];
  const done = (async () => {
    for await (const evt of iter) events.push(evt);
  })();
  return { events, done };
}

describe('CodexCliAdapter', () => {
  beforeEach(() => {
    spawned = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('completes a normal turn: thinking -> text -> done', async () => {
    const adapter = new CodexCliAdapter({ binary: 'codex', cwd: '/tmp' });
    const { events, done } = pump(adapter.run(req(), ctx()));

    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    spawned[0]!.emitLine({ type: 'thread.started', thread_id: 'thread-1' });
    spawned[0]!.emitLine({ type: 'item.completed', item: { id: 'item-1', type: 'agent_message', text: 'hello' } });
    spawned[0]!.emitLine({ type: 'turn.completed' });
    await done;

    expect(events).toEqual([
      { type: 'agent_status', kind: 'thinking' },
      { type: 'text', delta: 'hello' },
      { type: 'agent_status', kind: 'done' },
    ]);
    expect(spawn).toHaveBeenCalledWith('codex',
      ['exec', '--json', '--sandbox', 'read-only', '-'],
      expect.objectContaining({ cwd: '/tmp' }));
    expect(spawned[0]!.stdin.end).toHaveBeenCalledWith('hi');
  });

  it('resumes the Codex thread in a new process on the second turn', async () => {
    const adapter = new CodexCliAdapter({ binary: 'codex', cwd: '/tmp' });
    const first = pump(adapter.run(req('one'), ctx()));
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    spawned[0]!.emitLine({ type: 'thread.started', thread_id: 'thread-1' });
    spawned[0]!.emitLine({ type: 'turn.completed' });
    await first.done;

    const second = pump(adapter.run(req('two'), ctx()));
    await vi.waitFor(() => expect(spawned).toHaveLength(2));
    spawned[1]!.emitLine({ type: 'turn.completed' });
    await second.done;

    expect(spawn).toHaveBeenLastCalledWith('codex',
      ['exec', 'resume', '--json', '-c', 'sandbox_mode="read-only"', 'thread-1', '-'],
      expect.objectContaining({ cwd: '/tmp' }));
    expect(spawned[1]!.stdin.end).toHaveBeenCalledWith('two');
  });

  it('keeps an event that arrives after a heartbeat before the next read', async () => {
    vi.useFakeTimers();
    const adapter = new CodexCliAdapter({
      binary: 'codex', cwd: '/tmp', heartbeatIntervalMs: 20,
    });
    const iter = adapter.run(req(), ctx())[Symbol.asyncIterator]();
    expect((await iter.next()).value).toEqual({ type: 'agent_status', kind: 'thinking' });

    const heartbeat = iter.next();
    await vi.advanceTimersByTimeAsync(20);
    expect((await heartbeat).value).toEqual({ type: 'agent_status', kind: 'executing' });

    // The caller has not requested the next event yet. It must be queued, not
    // delivered into the heartbeat's timed-out resolver and lost.
    spawned[0]!.emitLine({
      type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: 'ready' },
    });
    spawned[0]!.emitLine({ type: 'turn.completed' });
    expect((await iter.next()).value).toEqual({ type: 'text', delta: 'ready' });
    expect((await iter.next()).value).toEqual({ type: 'agent_status', kind: 'done' });
  });

  it('never claims an interactive approval succeeded in exec mode', async () => {
    const adapter = new CodexCliAdapter({ binary: 'codex', cwd: '/tmp' });
    const { events, done } = pump(adapter.run(req(), ctx()));
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    const child = spawned[0]!;

    expect(await adapter.approve()).toBe(false);
    child.emitLine({ type: 'approval_request' });
    await done;
    expect(events.at(-1)).toMatchObject({ type: 'error' });
    expect(events.some((event) => event.type === 'permission_prompt')).toBe(false);
  });

  it('yields an error when the subprocess exits without a done status', async () => {
    const adapter = new CodexCliAdapter({ binary: 'codex', cwd: '/tmp' });
    const { events, done } = pump(adapter.run(req(), ctx()));
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    // Let the generator resume past the initial 'thinking' yield and reach
    // its dequeue() call, so the 'exit' handler has a live resolver to call.
    await new Promise((r) => setTimeout(r, 0));
    spawned[0]!.emit('exit');
    await done;

    expect(events.at(-1)).toMatchObject({ type: 'error', message: expect.stringContaining('before turn.completed') });
  });

  it('kills the subprocess and yields an error on inactivity timeout', async () => {
    vi.useFakeTimers();
    const adapter = new CodexCliAdapter({
      binary: 'codex',
      cwd: '/tmp',
      inactivityTimeoutMs: 1_000,
      wallClockMaxMs: 60_000,
      heartbeatIntervalMs: 30_000,
    });
    const { events, done } = pump(adapter.run(req(), ctx()));

    await vi.advanceTimersByTimeAsync(0);
    expect(spawned).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1_100);
    await done;

    expect(events.some((e) => e.type === 'error' && e.message.includes('inactivity'))).toBe(
      true
    );
    expect(spawned[0]!.killed).toBe(true);
  });

  it('kills the subprocess and yields an error when the wall-clock cap is hit', async () => {
    vi.useFakeTimers();
    const adapter = new CodexCliAdapter({
      binary: 'codex',
      cwd: '/tmp',
      inactivityTimeoutMs: 60_000,
      wallClockMaxMs: 1_000,
      heartbeatIntervalMs: 30_000,
    });
    const { events, done } = pump(adapter.run(req(), ctx()));

    await vi.advanceTimersByTimeAsync(0);
    const child = spawned[0]!;
    child.emitLine({ type: 'text', text: 'x' });

    await vi.advanceTimersByTimeAsync(1_100);
    await done;

    expect(
      events.some((e) => e.type === 'error' && e.message.includes('max turn duration'))
    ).toBe(true);
    expect(child.killed).toBe(true);
  });

  it('kills the subprocess when the session AbortSignal fires', async () => {
    const controller = new AbortController();
    const adapter = new CodexCliAdapter({ binary: 'codex', cwd: '/tmp' });
    const { done } = pump(adapter.run(req(), ctx(controller.signal)));
    await vi.waitFor(() => expect(spawned).toHaveLength(1));
    // Let the generator resume past the initial 'thinking' yield and
    // register the abort listener before firing it.
    await new Promise((r) => setTimeout(r, 0));

    controller.abort();
    await done;

    expect(spawned[0]!.killed).toBe(true);
  });
});
