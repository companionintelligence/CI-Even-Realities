import { describe, expect, it, vi } from 'vitest';
import { HomeView } from '../HomeView.ts';

describe('HomeView G2 front door', () => {
  it('shows the four moments with honest unverified and separate-mode labels', () => {
    const container = document.createElement('div');
    new HomeView(container, vi.fn(), vi.fn());

    expect(container.textContent).toContain('Today');
    expect(container.textContent).toContain('Ask');
    expect(container.textContent).toContain('Place + Go');
    expect(container.textContent).toContain('Agents');
    expect(container.textContent).toContain('ROUTE UNVERIFIED');
    expect(container.textContent).toContain('WIDGET PLANNED');
    expect(container.textContent).toContain('PHONE HANDOFF');
    expect(container.textContent).toContain('NATIVE MODE');
    expect(container.textContent).toContain('status on this HUD is in development');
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
    expect(container.textContent).toContain('EVEN APP BRIDGE');
    expect(container.textContent).toContain('HUB ROUTE VERIFIED');
    expect(container.textContent).toContain('MEMORY ROUTE ADVERTISED');

    container.querySelector<HTMLButtonElement>('.home-hero__primary')?.click();
    container.querySelector<HTMLButtonElement>('.home-hero__secondary')?.click();
    expect(openAsk).toHaveBeenCalledOnce();
    expect(openSettings).toHaveBeenCalledOnce();
  });

  it('calls a generic probe an endpoint response without claiming a working agent turn', () => {
    const container = document.createElement('div');
    const home = new HomeView(container, vi.fn(), vi.fn());
    home.updateCapabilities({
      ask: 'backend-reachable', memory: 'unknown',
      scan: 'phone-handoff', compass: 'phone-handoff', terminal: 'native-mode',
    });
    expect(container.textContent).toContain('ENDPOINT RESPONDED');
    expect(container.textContent).not.toContain('HUB ROUTE VERIFIED');
  });
});
