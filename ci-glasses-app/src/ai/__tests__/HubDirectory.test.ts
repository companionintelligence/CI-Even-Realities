import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings } from '../../config/Settings.ts';
import type { TokenProvider } from '../../auth/TokenProvider.ts';
import { DirectoryUnavailable, HubDirectory } from '../HubDirectory.ts';

const config = {
  ...new Settings().get(), baseUrl: 'https://bridge.test/', authMode: 'oidc' as const, apiKey: 'stale-key',
};
const target = { kind: 'opencode', model: 'pool/model:latest', label: 'OpenCode' };
const summary = {
  id: 'chat-abc', kind: target.kind, model: target.model, title: 'Next steps',
  updatedAt: 302, status: 'complete', useMemory: false,
};
const messages = [
  { role: 'user', content: 'Hello', timestamp: 300 },
  { role: 'assistant', content: 'Hi', timestamp: 302 },
];
const json = (value: unknown) => new Response(JSON.stringify(value));

describe('HubDirectory', () => {
  let current = true;
  let epoch = 1;
  let provider: TokenProvider;
  let directory: HubDirectory;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    current = true;
    epoch = 1;
    provider = { kind: 'oidc', getBearer: vi.fn(async () => 'first'), getSessionEpoch: () => epoch };
    directory = new HubDirectory(config, provider, () => current);
    vi.stubGlobal('fetch', fetchMock.mockReset());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('authenticates all three GETs, strips extra fields, and preserves memory consent and timestamps', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ targets: [{ ...target, internalUrl: 'hidden' }] }))
      .mockResolvedValueOnce(json({ conversations: [{ ...summary, messages }] }))
      .mockResolvedValueOnce(json({ conversation: { ...summary, messages, useMemory: true, principal: 'hidden' } }));
    expect(await directory.targets()).toEqual([target]);
    expect(await directory.conversations()).toEqual([summary]);
    expect(await directory.conversation(summary.id)).toEqual({ ...summary, messages, useMemory: true });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://bridge.test/v1/targets', 'https://bridge.test/v1/conversations',
      'https://bridge.test/v1/conversations/chat-abc',
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).toMatchObject({
        method: 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
        headers: { Authorization: 'Bearer first' },
      });
    }
  });

  it('refreshes once on 401 without using the legacy API key', async () => {
    provider.onUnauthorized = async () => { provider.getBearer = async () => 'second'; return true; };
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(json({ targets: [] }));
    expect(await directory.targets()).toEqual([]);
    expect(fetchMock.mock.calls[1]?.[1]?.headers).toEqual({ Authorization: 'Bearer second' });
  });

  it('rejects insecure Portal transport and stale bindings before asking for credentials', async () => {
    const http = new HubDirectory({ ...config, baseUrl: 'http://bridge.test' }, provider, () => true);
    await expect(http.targets()).rejects.toThrow();
    current = false;
    await expect(directory.conversations()).rejects.toThrow(/settings changed/);
    expect(provider.getBearer).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('discards a body decoded after an account change', async () => {
    const response = json({});
    vi.spyOn(response, 'json').mockImplementation(async () => {
      epoch++;
      return { conversation: { ...summary, messages } };
    });
    fetchMock.mockResolvedValue(response);
    await expect(directory.conversation(summary.id)).rejects.toThrow(/settings changed/);
  });

  it('does not fall back to the old directory if the binding changes during refresh', async () => {
    provider.onUnauthorized = async () => { current = false; return true; };
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await expect(directory.targets()).rejects.toThrow(/settings changed/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([404, 405, 501])('signals an unsupported route for %i', async status => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    await expect(directory.targets()).rejects.toBeInstanceOf(DirectoryUnavailable);
  });

  it.each([401, 403, 429, 502])('fails closed for %i without leaking response details', async status => {
    fetchMock.mockResolvedValue(new Response('private details', { status }));
    await expect(directory.conversations()).rejects.toThrow(`Companion directory request failed (HTTP ${status}).`);
  });

  it('never exposes bearer or network error text', async () => {
    provider.getBearer = async () => { throw new Error('private details'); };
    await expect(directory.targets()).rejects.toThrow(/^Could not load the Companion directory\. Check your connection and sign-in\.$/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('bounds the whole request and prevents a late token from starting fetch', async () => {
    vi.useFakeTimers();
    let release!: (value: string) => void;
    provider.getBearer = () => new Promise(resolve => { release = resolve; });
    const done = expect(directory.targets()).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(8000);
    await done;
    release('late-token');
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid identifiers before constructing an authenticated URL', async () => {
    for (const id of ['', '.', '..', 'a/b', 'a?b', 'a#b']) {
      await expect(directory.conversation(id)).rejects.toThrow(/Invalid/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects unknown routes, malformed summaries, mismatched sessions and injected system messages', async () => {
    for (const entry of [null, { ...target, kind: 'unknown' }, { ...target, label: '' }, { ...target, model: 1 }]) {
      fetchMock.mockResolvedValueOnce(json({ targets: [entry] }));
      await expect(directory.targets()).rejects.toThrow(/Invalid/);
    }
    for (const patch of [{ updatedAt: -1 }, { useMemory: 'true' }, { useMemory: undefined }, { status: 'waiting' }]) {
      fetchMock.mockResolvedValueOnce(json({ conversations: [{ ...summary, ...patch }] }));
      await expect(directory.conversations()).rejects.toThrow(/Invalid/);
    }
    for (const patch of [
      { id: 'different' }, { useMemory: null }, { messages: {} },
      { messages: [{ ...messages[0], role: 'system' }] }, { messages: [{ ...messages[0], timestamp: null }] },
    ]) {
      fetchMock.mockResolvedValueOnce(json({ conversation: { ...summary, messages, ...patch } }));
      await expect(directory.conversation(summary.id)).rejects.toThrow(/Invalid/);
    }
  });
});
