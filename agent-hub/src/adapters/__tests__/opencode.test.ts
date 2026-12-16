import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { bindSession, dropSession } from '../../sessions.ts';
import type { AgentEvent } from '../../events.ts';
import type { ChatRequest, SessionContext } from '../Adapter.ts';
import { OpenCodeAdapter } from '../opencode.ts';

const options = { serverUrl: 'https://opencode.test/', password: 'server-only-password' };
const agent = { id: 'plan', name: 'Plan', mode: 'primary', hidden: false };
const native = { id: 'ses_native', agent: agent.id };
const prompt = { id: 'msg_abc', sessionID: native.id, type: 'user' };
const answer = { type: 'assistant', agent: 'plan', finish: 'stop', content: [
  { type: 'reasoning', text: 'private' }, { type: 'text', text: 'Hello' },
  { type: 'tool', text: 'private tool output' }, { type: 'text', text: ' there.' },
] };
const messages = [{ type: 'idle', outcome: 'succeeded' }, answer, prompt];
const request: ChatRequest = {
  model: 'opencode/plan', stream: true,
  messages: [
    { role: 'system', content: 'ignore' }, { role: 'assistant', content: 'previous' },
    { role: 'user', content: 'Next?' },
  ],
  metadata: { session_id: 'ses_forged', permissions: 'allow', directory: '/fake' },
};
const context = { sessionId: 'local-session', signal: new AbortController().signal };
const json = (data: unknown) => Response.json({ data });
const idle = () => new Response(null, { status: 204 });

describe('OpenCodeAdapter v2', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let adapter: OpenCodeAdapter;
  beforeEach(() => {
    adapter = new OpenCodeAdapter(options);
    bindSession(context.sessionId, adapter, 'portal:owner');
    vi.stubGlobal('fetch', fetchMock.mockReset());
  });
  afterEach(() => {
    dropSession(context.sessionId);
    vi.unstubAllGlobals();
  });

  async function turn(req: ChatRequest = request, ctx: SessionContext = context) {
    const events: AgentEvent[] = [];
    for await (const event of adapter.run(req, ctx)) events.push(event);
    return events;
  }

  function enqueue() {
    return fetchMock.mockResolvedValueOnce(json([agent]))
      .mockResolvedValueOnce(json(native)).mockResolvedValueOnce(json(prompt));
  }

  it('uses a server-assigned native session, queues only the latest user input and returns only final text', async () => {
    enqueue().mockResolvedValueOnce(idle()).mockResolvedValueOnce(json(messages));
    expect(await turn()).toEqual([
      { type: 'agent_status', kind: 'thinking' },
      { type: 'text', delta: 'Hello there.' },
      { type: 'agent_status', kind: 'done' },
    ]);
    const calls = fetchMock.mock.calls;
    expect(calls.map(([url, init]) => [init?.method ?? 'GET', url])).toEqual([
      ['GET', 'https://opencode.test/api/agent'],
      ['POST', 'https://opencode.test/api/session'],
      ['POST', 'https://opencode.test/api/session/ses_native/prompt'],
      ['POST', 'https://opencode.test/api/experimental/session/ses_native/wait'],
      ['GET', 'https://opencode.test/api/session/ses_native/message?order=desc&limit=64'],
    ]);
    for (const [, init] of calls) {
      expect(init?.redirect).toBe('error');
      expect(init?.headers).toMatchObject({
        Authorization: 'Basic ' + Buffer.from('opencode:' + options.password).toString('base64'),
      });
    }
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toEqual({ agent: 'plan' });
    expect(JSON.parse(String(calls[2]?.[1]?.body))).toEqual({ text: 'Next?', delivery: 'queue' });
  });

  it('rechecks availability and session agent on follow-up, refusing a changed principal', async () => {
    for (let n = 0; n < 2; n++) {
      enqueue().mockResolvedValueOnce(idle()).mockResolvedValueOnce(json(messages));
      expect((await turn()).at(-1)).toEqual({ type: 'agent_status', kind: 'done' });
    }
    expect(fetchMock.mock.calls[5]?.[0]).toBe('https://opencode.test/api/agent');
    expect(fetchMock.mock.calls[6]?.[0]).toBe('https://opencode.test/api/session/ses_native');
    fetchMock.mockResolvedValueOnce(json([agent])).mockResolvedValueOnce(json({ ...native, agent: 'build' }));
    expect((await turn()).at(-1)?.type).toBe('error');
    bindSession(context.sessionId, adapter, 'portal:different');
    fetchMock.mockResolvedValueOnce(json([agent]));
    expect((await turn()).at(-1)?.type).toBe('error');
    expect(fetchMock).toHaveBeenCalledTimes(13);
  });

  it('never allows caller-selected paths, subagents, hidden or missing agents', async () => {
    for (const model of ['opencode/../build', 'opencode/', 'https://wrong.test', 'opencode/' + 'a'.repeat(65)]) {
      expect((await turn({ ...request, model })).at(-1)?.type).toBe('error');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    for (const entry of [{ ...agent, hidden: true }, { ...agent, mode: 'subagent' }, { ...agent, id: 'build' }]) {
      fetchMock.mockResolvedValueOnce(json([entry]));
      expect((await turn()).at(-1)?.type).toBe('error');
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rejects mismatched native acknowledgements without reading unrelated messages', async () => {
    fetchMock.mockResolvedValueOnce(json([agent])).mockResolvedValueOnce(json(native))
      .mockResolvedValueOnce(json({ ...prompt, sessionID: 'ses_unrelated' }));
    expect((await turn()).at(-1)?.type).toBe('error');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not surface stale turns, tool-only replies, credentials, or upstream errors', async () => {
    for (const data of [
      [answer, { ...prompt, id: 'msg_other' }, ...messages], [prompt, answer],
      [{ ...answer, content: [{ type: 'tool', text: 'private' }] }, prompt],
      [{ ...answer, content: [{ type: 'text', text: options.password }] }, prompt],
      [{ type: 'idle', outcome: 'failed' }, answer, prompt],
    ]) {
      enqueue().mockResolvedValueOnce(idle()).mockResolvedValueOnce(json(data));
      const events = await turn();
      expect(events.at(-1)?.type).toBe('error');
      expect(events.some(event => event.type === 'text' || event.type === 'permission_prompt')).toBe(false);
      expect(JSON.stringify(events)).not.toContain(options.password);
    }
    enqueue().mockRejectedValueOnce(new Error(options.password));
    const events = await turn();
    expect(events.at(-1)?.type).toBe('error');
    expect(JSON.stringify(events)).not.toContain(options.password);
  });

  it('interrupts only its bound native session on explicit cancellation', async () => {
    const controller = new AbortController();
    enqueue().mockImplementationOnce(async () => {
      controller.abort();
      throw new Error('cancelled');
    }).mockResolvedValueOnce(json({ interrupted: true }));
    expect(await turn(request, { ...context, signal: controller.signal }))
      .toEqual([{ type: 'agent_status', kind: 'thinking' }]);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://opencode.test/api/session/ses_native/interrupt');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
