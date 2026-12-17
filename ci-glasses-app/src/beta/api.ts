declare const __OWNER__: string;
export const host = new URL(__OWNER__).hostname.split('.')[0];
export type Target = { id: string; kind: 'agent' | 'model'; label: string; privacy: 'pool' | 'unknown' };
export type Health = {
  targets: Target[];
  speech: boolean;
  speechLabel?: string;
  memory: { recall: boolean; save: boolean; forget: boolean };
};
export type Summary = {
  id: string;
  title: string;
  targetId: string;
  targetLabel: string;
  updatedAt: number;
  status: 'active' | 'complete' | 'error';
};
export type Thread = Summary & {
  messages: { role: 'user' | 'assistant'; content: string; timestamp: number }[];
};
export type Note = { id: string; text: string; source: string; when?: string };
type Grant = { accessToken: string; expiresAt: number };
type Pending = { secret: string; code: string };
type ResponseTurn = { conversationId: string; reply: string; servedBy?: string };

export class LostGrant extends Error {}
export class Hub {
  private grant?: Grant;
  private active = new Set<AbortController>();
  private async request<T>(
    path: string,
    data?: object,
    method = data ? 'POST' : 'GET',
    pair = false,
  ): Promise<T> {
    if (!pair && (!this.grant || this.grant.expiresAt <= Date.now())) throw new LostGrant();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (!pair && this.grant) headers.Authorization = 'Bearer ' + this.grant.accessToken;
    const audio = data instanceof FormData;
    if (data && !audio) headers['Content-Type'] = 'application/json';
    const op = new AbortController();
    this.active.add(op);
    const timer = setTimeout(() => op.abort(), path === '/chat' ? 90000 : path === '/speech' ? 35000 : 15000);
    try {
      const response = await fetch(__OWNER__ + '/beta/v1' + path, {
        headers,
        method,
        signal: op.signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        body: audio ? data : data ? JSON.stringify(data) : undefined,
        keepalive: method === 'DELETE' && path === '/pair',
      });
      if (!pair && (response.status === 401 || response.status === 403)) throw new LostGrant();
      if (!response.ok) throw new Error('Hub declined request');
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
      this.active.delete(op);
    }
  }
  cancel() {
    for (const req of this.active) req.abort();
  }
  revoke() {
    this.cancel();
    if (this.grant) void this.request('/pair', undefined, 'DELETE').catch(() => {});
    this.grant = undefined;
  }
  start() {
    return this.request<Pending>('/pair/start', {}, 'POST', true);
  }
  poll(secret: string) {
    return this.request<{ pending: true } | Grant>('/pair/check', { secret }, 'POST', true);
  }
  use(grant: Grant) {
    if (!grant.accessToken || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now())
      throw new LostGrant();
    this.grant = grant;
  }
  status() {
    return this.request<Health>('/status');
  }
  list() {
    return this.request<{ chats: Summary[] }>('/chats');
  }
  open(id: string) {
    return this.request<{ chat: Thread }>('/chats/' + encodeURIComponent(id));
  }
  remove(id: string) {
    return this.request('/chats/' + encodeURIComponent(id), undefined, 'DELETE');
  }
  send(targetId: string, conversationId: string | undefined, message: string, confirmed: boolean) {
    return this.request<ResponseTurn>('/chat', { targetId, conversationId, message, confirmed });
  }
  speech(blob: Blob) {
    const body = new FormData();
    body.append('file', blob, 'audio.wav');
    return this.request<{ text: string }>('/speech', body);
  }
  recall(query: string) {
    return this.request<{ items: Note[] }>('/memory/recall', { query });
  }
  save(text: string) {
    return this.request<{ id: string }>('/memory/save', { text, confirmed: true });
  }
  forget(id: string) {
    return this.request<{ ok: true }>('/memory/forget', { id, confirmed: true });
  }
}
