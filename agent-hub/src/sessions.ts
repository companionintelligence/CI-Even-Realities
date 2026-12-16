/**
 * sessions.ts
 *
 * In-memory map of `sessionId -> Adapter`. Used by the approve endpoint to
 * route a `prompt_id` back to the adapter that emitted it. Adapters that
 * spawn long-lived processes (claude-cli, codex-cli) use this to persist
 * across multiple turns of the same conversation.
 */

import type { Adapter } from './adapters/Adapter.ts';

interface SessionBinding {
  adapter: Adapter;
  principal: string;
  route?: { kind: Adapter['kind']; model: string; useMemory: boolean };
}

const sessions = new Map<string, SessionBinding>();

export function bindSession(
  sessionId: string,
  adapter: Adapter,
  principal = 'dev',
  route?: SessionBinding['route']
): void {
  sessions.set(sessionId, { adapter, principal, route });
}

export function getSession(sessionId: string): Adapter | undefined {
  return sessions.get(sessionId)?.adapter;
}

export function getSessionPrincipal(sessionId: string): string | undefined {
  return sessions.get(sessionId)?.principal;
}

export function getSessionRoute(sessionId: string): SessionBinding['route'] {
  return sessions.get(sessionId)?.route;
}

export function dropSession(sessionId: string): void {
  const a = sessions.get(sessionId)?.adapter;
  if (a?.dispose) void a.dispose(sessionId);
  sessions.delete(sessionId);
}
