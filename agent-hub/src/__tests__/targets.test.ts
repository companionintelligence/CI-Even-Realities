import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Adapter, BackendKind } from '../adapters/Adapter.ts';
import { loadConfig } from '../config.ts';
import { discoverOpenCodeAgents, discoverPoolModels, discoverTargets } from '../targets.ts';

const adapter = (kind: BackendKind): Adapter => ({
  kind,
  async *run() {},
});

afterEach(() => vi.unstubAllGlobals());

describe('target discovery', () => {
  it('returns only bounded, distinct live pool model IDs with server-side auth', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [
      { id: 'qwen3:8b' }, { id: 'qwen3:8b' }, { id: '' }, { id: 3 },
      { id: 'bad\nlabel' }, { id: 'gemma3:4b' },
    ] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const cfg = loadConfig({
      DOWNSTREAM_URL: 'http://pool.internal:11434',
      DOWNSTREAM_API_KEY: 'private-pool-key',
    });
    expect(await discoverPoolModels(cfg)).toEqual(['qwen3:8b', 'gemma3:4b']);
    expect(fetchMock).toHaveBeenCalledWith('http://pool.internal:11434/v1/models',
      expect.objectContaining({
        headers: { Authorization: 'Bearer private-pool-key' },
        redirect: 'error',
      }));
  });

  it('does not invent a pool model or unconfigured agent when discovery fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 502 })));
    const cfg = loadConfig({ DOWNSTREAM_URL: 'http://pool.internal:11434' });
    const registry = new Map<BackendKind, Adapter>([
      ['local-llm', adapter('local-llm')],
      ['openclaw', adapter('openclaw')],
      ['hermes', adapter('hermes')],
      ['opencode', adapter('opencode')],
    ]);
    expect(await discoverTargets(cfg, registry, new Set(['local-llm', 'openclaw', 'hermes', 'opencode'])))
      .toEqual({ targets: [] });
  });

  it('filters OpenCode to visible primary agents returned by the configured server', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: [
      { id: 'build', name: 'Build', mode: 'primary', hidden: false },
      { id: 'plan', name: 'Plan', mode: 'all', hidden: false },
      { id: 'internal', name: 'Internal', mode: 'primary', hidden: true },
      { id: 'helper', name: 'Helper', mode: 'subagent', hidden: false },
      { id: 'bad/id', name: 'Bad', mode: 'primary', hidden: false },
    ] })));
    vi.stubGlobal('fetch', fetchMock);
    const cfg = loadConfig({
      OPENCODE_SERVER_URL: 'http://opencode.internal:4096',
      OPENCODE_SERVER_PASSWORD: 'private-password',
    });
    expect(await discoverOpenCodeAgents(cfg)).toEqual([
      { kind: 'opencode', model: 'opencode/build', label: 'OpenCode · Build' },
      { kind: 'opencode', model: 'opencode/plan', label: 'OpenCode · Plan' },
    ]);
    expect(fetchMock).toHaveBeenCalledWith('http://opencode.internal:4096/api/agent',
      expect.objectContaining({
        headers: { Authorization: `Basic ${Buffer.from('opencode:private-password').toString('base64')}` },
        redirect: 'error',
      }));
    expect(await discoverOpenCodeAgents(loadConfig({ OPENCODE_SERVER_URL: cfg.opencodeServerUrl })))
      .toEqual([]);
  });

  it('does not reveal a configured target outside the principal allowlist', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'pool-model' }] }))));
    const cfg = loadConfig({
      DOWNSTREAM_URL: 'http://pool.internal:11434',
      HERMES_GATEWAY_URL: 'http://hermes.internal:8642',
      OPENCLAW_GATEWAY_URL: 'http://openclaw.internal:18789/v1/chat/completions',
      CI_SERVER_URL: 'http://memory.internal:3030',
    });
    const registry = new Map<BackendKind, Adapter>([
      ['local-llm', adapter('local-llm')],
      ['openai', adapter('openai')],
      ['hermes', adapter('hermes')],
      ['openclaw', adapter('openclaw')],
      ['memory', adapter('memory')],
    ]);
    expect(await discoverTargets(cfg, registry, new Set(['local-llm', 'openai', 'memory'])))
      .toEqual({ targets: [
        { kind: 'local-llm', model: 'pool-model', label: 'pool-model' },
        { kind: 'memory', model: 'ci-memory', label: 'Companion Memory' },
      ] });
  });

  it('rejects oversized model responses without exposing their content', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', {
      headers: { 'Content-Length': String(256 * 1024 + 1) },
    })));
    expect(await discoverPoolModels(loadConfig({ DOWNSTREAM_URL: 'http://pool.internal:11434' })))
      .toEqual([]);
  });
});
