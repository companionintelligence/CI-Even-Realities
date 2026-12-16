import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendKind } from '../adapters/Adapter.ts';
import { ConversationArchive, type ConversationInput } from '../conversations.ts';

const owner = {
  principal: 'portal:owner',
  allowedKinds: new Set<BackendKind>(['local-llm', 'hermes', 'memory']),
};
const other = { ...owner, principal: 'portal:other' };
const input: ConversationInput = {
  sessionId: 'session-one',
  kind: 'local-llm',
  model: 'mock/model:latest',
  useMemory: false,
  messages: [{ role: 'user', content: 'Plan a quiet morning' }],
};

afterEach(() => vi.useRealTimers());

describe('Portal conversation archive', () => {
  it('records only the final user message and actual streamed text, with stable resume fields', () => {
    vi.useFakeTimers();
    const time = Date.now();
    const archive = new ConversationArchive();
    const turn = archive.begin(owner, {
      ...input,
      messages: [
        { role: 'system', content: 'hidden instructions' },
        { role: 'user', content: 'client-provided previous question' },
        { role: 'assistant', content: 'client-provided answer' },
        { role: 'user', content: 'Plan a quiet\n morning' },
      ],
    });
    const summary = {
      id: input.sessionId,
      kind: input.kind,
      model: input.model,
      useMemory: false,
      title: 'Plan a quiet morning',
      status: 'active',
      updatedAt: time,
    };
    expect(archive.list(owner)).toEqual({ conversations: [summary] });
    vi.advanceTimersByTime(10);
    turn.append('Walk');
    const snapshot = archive.detail(owner, input.sessionId)!;
    vi.advanceTimersByTime(10);
    turn.append(' outside.');
    turn.complete();
    turn.error();
    turn.append('ignored');
    expect(snapshot.conversation.messages[1]?.content).toBe('Walk');
    snapshot.conversation.messages[0]!.content = 'modified copy';
    expect(archive.detail(owner, input.sessionId)).toEqual({
      conversation: {
        ...summary, status: 'complete', updatedAt: time + 20,
        messages: [
          { role: 'user', content: 'Plan a quiet\n morning', timestamp: time },
          { role: 'assistant', content: 'Walk outside.', timestamp: time + 10 },
        ],
      },
    });
  });

  it('prevents cross-owner read, overwrite and session takeover, including shared credentials', () => {
    const archive = new ConversationArchive();
    const original = archive.begin(owner, input);
    for (const caller of [other, { ...owner, principal: 'portal:' },
      { principal: 'static', allowedKinds: null }, { principal: 'dev', allowedKinds: null },
      { ...owner, allowedKinds: null }, { ...owner, allowedKinds: new Set<BackendKind>() }]) {
      expect(archive.list(caller)).toEqual({ conversations: [] });
      expect(archive.detail(caller, input.sessionId)).toBeUndefined();
      expect(archive.canBind(caller, input)).toBe(false);
      const ignored = archive.begin(caller, input);
      ignored.append('malicious replacement');
      ignored.error();
    }
    original.append('preserved');
    original.complete();
    const detail = archive.detail(owner, input.sessionId)!.conversation;
    expect(detail.messages.map(m => m.content)).toEqual(['Plan a quiet morning', 'preserved']);
    expect(detail.status).toBe('complete');
    expect(new ConversationArchive().detail(owner, input.sessionId)).toBeUndefined();
  });

  it('never records anonymous or static chats, even on a new session', () => {
    const archive = new ConversationArchive();
    for (const principal of ['static', 'dev', '', 'portal:', 'not-portal:owner']) {
      const shared = { principal, allowedKinds: null };
      archive.begin(shared, input).complete();
      expect(archive.list(shared).conversations).toEqual([]);
      expect(archive.detail(shared, input.sessionId)).toBeUndefined();
      expect(archive.canBind(owner, input)).toBe(true);
    }
    expect(archive.list(owner).conversations).toEqual([]);
  });

  it('preserves both target and memory scope across grants and resume attempts', () => {
    const archive = new ConversationArchive();
    const withMemory = { ...input, useMemory: true };
    archive.begin(owner, withMemory).complete();
    expect(archive.canBind(owner, withMemory)).toBe(true);
    for (const changed of [input, { ...withMemory, kind: 'hermes' as const }, { ...withMemory, model: 'new' }]) {
      expect(archive.canBind(owner, changed)).toBe(false);
      archive.begin(owner, changed).error();
    }
    for (const allowedKinds of [new Set<BackendKind>(['local-llm']), new Set<BackendKind>(['memory'])]) {
      const restricted = { ...owner, allowedKinds };
      expect(archive.list(restricted).conversations).toEqual([]);
      expect(archive.detail(restricted, input.sessionId)).toBeUndefined();
      expect(archive.canBind(restricted, withMemory)).toBe(false);
    }
    expect(archive.detail(owner, input.sessionId)?.conversation).toMatchObject({
      useMemory: true, kind: input.kind, model: input.model, status: 'complete',
    });
  });

  it('ignores stale callbacks and keeps cancellation or failure terminal', () => {
    const archive = new ConversationArchive();
    const old = archive.begin(owner, input);
    old.append('Partial');
    const current = archive.begin(owner, {
      ...input, messages: [{ role: 'user', content: 'Try again' }],
    });
    old.append('stale');
    old.error();
    expect(archive.list(owner).conversations[0]?.status).toBe('active');
    current.append('Second');
    current.error();
    current.append('after error');
    current.complete();
    const result = archive.detail(owner, input.sessionId)!.conversation;
    expect(result.status).toBe('error');
    expect(result.messages.map(m => m.content)).toEqual(['Plan a quiet morning', 'Partial', 'Try again', 'Second']);
  });

  it('never sends an empty assistant message to the phone during whitespace deltas', () => {
    const archive = new ConversationArchive();
    const turn = archive.begin(owner, input);
    turn.append('\n');
    expect(archive.detail(owner, input.sessionId)?.conversation.messages).toHaveLength(1);
    turn.append('A short reply');
    expect(archive.detail(owner, input.sessionId)?.conversation.messages[1]?.content).toBe('\nA short reply');
  });

  it('omits credentials, tool data, multipart content and untrusted metadata', () => {
    const archive = new ConversationArchive();
    for (const messages of [
      [], [{ role: 'system', content: 'do not archive' }],
      [{ role: 'tool', content: 'tool return' }],
      [{ role: 'user', content: [{ type: 'input_audio', data: 'audio' }] }],
    ]) {
      archive.begin(owner, { ...input, messages } as ConversationInput).complete();
    }
    expect(archive.list(owner).conversations).toEqual([]);
    const request = {
      ...input,
      messages: [{ role: 'user' as const, content: 'API_KEY=mock-credential', tool_calls: ['hidden'] }],
      metadata: { authorization: 'other-private-value' },
    };
    const turn = archive.begin(owner, request);
    turn.append('Bearer ');
    turn.append('mock-stream-credential');
    turn.append('and more');
    turn.complete();
    const result = archive.detail(owner, input.sessionId)!.conversation;
    expect(result.title).toBe('[Private content omitted]');
    expect(result.messages.map(m => m.content)).toEqual(['[Private content omitted]', '[Private content omitted]']);
    expect(JSON.stringify(result)).not.toMatch(/credential|hidden|authorization|other-private-value/);
  });

  it('orders by last activity, limits content and evicts whole turns and old conversations', () => {
    const archive = new ConversationArchive();
    const active = archive.begin(owner, input);
    for (let i = 0; i < 40; i++) {
      archive.begin(owner, { ...input, sessionId: 'h-' + i }).complete();
    }
    expect(archive.list(owner).conversations).toHaveLength(32);
    expect(archive.detail(owner, 'h-0')).toBeUndefined();
    expect(archive.list(owner).conversations[0]?.id).toBe('h-39');
    active.append('Still active');
    expect(archive.list(owner).conversations[0]?.id).toBe(input.sessionId);
    active.complete();
    for (let i = 0; i < 14; i++) {
      const turn = archive.begin(owner, {
        ...input, messages: [{ role: 'user', content: i + 'x'.repeat(5000) }],
      });
      turn.append('y'.repeat(5000));
      turn.append('z'.repeat(5000));
      turn.complete();
    }
    const result = archive.detail(owner, input.sessionId)!.conversation;
    expect(result.title).toHaveLength(72);
    expect(result.messages).toHaveLength(24);
    expect(result.messages[0]?.role).toBe('user');
    expect(result.messages[0]?.content.startsWith('2x')).toBe(true);
    expect(result.messages.every(message => message.content.length === 4096)).toBe(true);
  });

  it('expires idle conversations without allowing late writes to a reused ID', () => {
    vi.useFakeTimers();
    const archive = new ConversationArchive();
    const old = archive.begin(owner, input);
    vi.advanceTimersByTime(60 * 60 * 1000);
    old.append('late callback');
    expect(archive.list(owner).conversations).toEqual([]);
    archive.begin(other, input).complete();
    old.append('wrong user');
    old.error();
    expect(archive.detail(owner, input.sessionId)).toBeUndefined();
    expect(archive.detail(other, input.sessionId)?.conversation.messages).toHaveLength(1);
  });
});
