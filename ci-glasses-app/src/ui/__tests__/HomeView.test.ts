import { describe, expect, it, vi } from 'vitest';
import { HomeView } from '../HomeView.ts';

describe('HomeView G2 front door', () => {
  it('shows the four moments and keeps Terminal setup closed by default', () => {
    const container = document.createElement('div');
    new HomeView(container, vi.fn(), vi.fn());

    expect(container.textContent).toContain('Today');
    expect(container.textContent).toContain('Ask');
    expect(container.textContent).toContain('Place + Go');
    expect(container.textContent).toContain('Agents');
    expect(container.textContent).toContain('CHECK CONNECTION');
    expect(container.textContent).toContain('PLANNED');
    expect(container.textContent).toContain('PHONE APP');
    expect(container.textContent).toContain('SET UP IN EVEN APP');
    expect(container.querySelector<HTMLElement>('#home-terminal-setup')?.hidden).toBe(true);
    expect(container.textContent).not.toMatch(/route|widget|backend/i);
  });

  it('opens a native Terminal pairing handoff without requesting its token', () => {
    const container = document.createElement('div');
    new HomeView(container, vi.fn(), vi.fn());
    const button = container.querySelector<HTMLButtonElement>('.home-moment__action');
    const fetch = vi.fn();
    const storageBefore = JSON.stringify({ ...localStorage });
    vi.stubGlobal('fetch', fetch);
    try {
      button?.click();
      expect(button?.getAttribute('aria-expanded')).toBe('true');
      expect(container.querySelector<HTMLElement>('#home-terminal-setup')?.hidden).toBe(false);
      expect(container.querySelector('#home-terminal-setup')?.textContent).toContain('OpenCode 2');
      expect(container.querySelector('#home-terminal-setup')?.textContent).toContain('Agent discovery checks local software');
      expect(container.querySelector('#home-terminal-setup input, #home-terminal-setup form')).toBeNull();
      expect(container.querySelector('#home-terminal-setup a')).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
      expect(JSON.stringify({ ...localStorage })).toBe(storageBefore);
      button?.click();
      expect(container.querySelector<HTMLElement>('#home-terminal-setup')?.hidden).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows only observed route capability and opens the existing flows', () => {
    const container = document.createElement('div');
    const openAsk = vi.fn();
    const openSettings = vi.fn();
    const home = new HomeView(container, openAsk, openSettings);

    home.setBridgeReady(true);
    home.updateCapabilities({
      ask: 'route-verified', memory: 'route-advertised',
      scan: 'phone-handoff', compass: 'phone-handoff', terminal: 'native-mode',
    });
    expect(container.textContent).toContain('IN EVEN APP');
    expect(container.textContent).toContain('SERVICE RESPONDED');
    expect(container.textContent).toContain('Try a short question');
    expect(container.textContent).not.toContain('Memory available');

    container.querySelector<HTMLButtonElement>('.home-hero__primary')?.click();
    container.querySelector<HTMLButtonElement>('.home-hero__secondary')?.click();
    expect(openAsk).toHaveBeenCalledOnce();
    expect(openSettings).toHaveBeenCalledOnce();
  });

  it('calls a generic probe a service response without claiming a working agent turn', () => {
    const container = document.createElement('div');
    const home = new HomeView(container, vi.fn(), vi.fn());
    home.updateCapabilities({
      ask: 'backend-reachable', memory: 'unknown',
      scan: 'phone-handoff', compass: 'phone-handoff', terminal: 'native-mode',
    });
    expect(container.textContent).toContain('SERVICE RESPONDED');
    expect(container.textContent).not.toContain('Ready to ask');
    home.updateCapabilities({
      ask: 'unverified', memory: 'unknown',
      scan: 'phone-handoff', compass: 'phone-handoff', terminal: 'native-mode',
    });
    expect(container.textContent).toContain('CHECK CONNECTION');
  });
});
