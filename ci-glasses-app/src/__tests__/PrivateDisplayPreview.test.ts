import { readFileSync } from 'node:fs';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const device = vi.hoisted(() => ({
  init: vi.fn(async () => true),
  displayText: vi.fn(async () => {}),
  resetSession: vi.fn(async () => {}),
  readyImageShown: true,
  pageCount: 1,
}));
vi.mock('../glasses/GlassesRenderer.ts', () => ({
  GlassesRenderer: class {
    constructor() { return device; }
  },
}));
vi.mock('@evenrealities/even_hub_sdk', async importOriginal => ({
  ...await importOriginal<typeof import('@evenrealities/even_hub_sdk')>(),
  waitForEvenAppBridge: async () => ({ onEvenHubEvent: vi.fn() }),
}));

describe('private display preview', () => {
  beforeEach(() => {
    vi.resetModules();
    document.body.innerHTML = readFileSync('preview/index.html', 'utf8').split('<body>')[1].split('</body>')[0];
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('keeps drafts local, serializes writes and permits retry after a failed clear', async () => {
    const note = document.querySelector('textarea');
    const show = document.querySelector<HTMLButtonElement>('#show');
    const clear = document.querySelector<HTMLButtonElement>('#clear');
    if (!note || !show || !clear) throw new Error('missing preview controls');
    note.value = 'Meet by the entrance';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await import('../../preview/index.ts');
    await vi.waitFor(() => expect(show.disabled).toBe(false));
    expect(device.init).toHaveBeenCalledWith({ ready: true, preview: true });
    expect(document.querySelector('#hint')?.textContent).toBe('Send a note');
    show.click();
    expect(note.readOnly).toBe(true);
    expect(clear.disabled).toBe(true);
    show.click();
    clear.click();
    expect(device.displayText).toHaveBeenCalledExactlyOnceWith(note.value, 'Note');
    expect(device.resetSession).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(clear.disabled).toBe(false));
    device.resetSession.mockRejectedValueOnce(new Error('offline'));
    clear.click();
    expect(note.value).toBe('');
    expect(document.querySelector('#hint')?.textContent).toBe('');
    await vi.waitFor(() => expect(clear.disabled).toBe(false));
    expect(clear.hidden).toBe(false);
    clear.click();
    await vi.waitFor(() => expect(clear.hidden).toBe(true));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('only checks the staging discovery document when requested', async () => {
    const fetch = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetch);
    await import('../../preview/index.ts');
    expect(fetch).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('#check')?.click();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      'https://hub.companionintel.com/api/auth/.well-known/openid-configuration',
      expect.objectContaining({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }),
    );
    await vi.waitFor(() => expect(document.querySelector('#result')?.textContent).toContain('unavailable'));
  });
});
