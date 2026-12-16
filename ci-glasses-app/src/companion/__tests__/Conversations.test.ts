import { describe, expect, it } from 'vitest';
import type { ConversationSummary } from '../../ai/HubDirectory.ts';
import { Settings } from '../../config/Settings.ts';
import { Conversations, currentTarget, sameTarget, targetLabel } from '../Conversations.ts';

const cfg = { ...new Settings().get(), backendKind: 'local-llm' as const, model: 'ci-companion', useMemory: false };
const summary: ConversationSummary = {
  id: 'a', title: '[Private content omitted]', updatedAt: 1, kind: 'local-llm',
  model: 'ci-companion', status: 'complete', useMemory: false,
};

describe('Conversations', () => {
  it('normalizes display names while keeping actual recipient comparisons exact', () => {
    const base = currentTarget(cfg);
    const latest = { ...base, model: 'ci-companion:latest' };
    expect(base.label).toBe('Companion');
    expect(targetLabel(latest)).toBe('Companion');
    expect(sameTarget(base, latest)).toBe(false);
    expect(sameTarget(base, { ...base, kind: 'openai' })).toBe(false);
    expect(targetLabel({ kind: 'opencode', model: 'opencode/plan' })).toBe('OpenCode · plan');
    expect(targetLabel({ kind: 'hermes', model: 'hermes-agent' })).toBe('Hermes');
    expect(targetLabel({ kind: 'local-llm', model: 'qwen:latest' })).toBe('qwen:latest');
  });

  it('scans the full prompt before shortening a title and leaves message bodies out of the inbox', () => {
    const chats = new Conversations();
    for (const text of [
      'Bearer synthetic-value', 'my password is synthetic', 'API key: example',
      'https://example.test/auth?code=example', 'a'.repeat(100) + ' token=example',
    ]) {
      chats.clear();
      chats.begin('a', cfg, text);
      expect(chats.rows()[0].title).toBe('[Private content omitted]');
      expect(chats.rows()[0]).not.toHaveProperty('messages');
      expect(chats.getLocal('a')?.messages[0]?.content).toBe(text);
    }
  });

  it('keeps Hub summaries authoritative across clock skew and retains redaction after a disconnect', () => {
    const chats = new Conversations();
    chats.begin('a', cfg, 'Text the Hub marked private');
    chats.finish('a', 'Answer', true);
    const remote = { ...summary, messages: [{ role: 'user', content: 'private', timestamp: 10 }] };
    chats.sync([remote]);
    expect(chats.fromHub('a')).toBe(true);
    expect(chats.rows()).toEqual([summary]);
    chats.sync([]);
    expect(chats.fromHub('a')).toBe(false);
    expect(chats.rows()[0].title).toBe(summary.title);
    expect(chats.rows()[0]).not.toHaveProperty('messages');
    chats.sync([{ ...summary, id: 'b' }]);
    chats.clear();
    expect(chats.rows()).toEqual([]);
    expect(chats.getLocal('a')).toBeUndefined();
    expect(chats.fromHub('b')).toBe(false);
  });

  it('never appends to a different model or Memory setting and records interrupted turns once', () => {
    const chats = new Conversations();
    chats.begin('a', cfg, '  Next\n   steps? ');
    chats.finish('a', '', false);
    chats.finish('a', 'late reply', true);
    chats.begin('a', { ...cfg, useMemory: true }, 'other setting');
    chats.begin('a', { ...cfg, model: 'other' }, 'other model');
    expect(chats.rows()[0]).toMatchObject({ title: 'Next steps?', status: 'error' });
    expect(chats.getLocal('a')?.messages).toHaveLength(1);
  });
});
