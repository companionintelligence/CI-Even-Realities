import { describe, expect, it } from 'vitest';
import { MenuItemClickEvent } from '@evenrealities/even_hub_sdk';
import { UNVERIFIED_HOME_CAPABILITIES } from '../../companion/HomeCapabilities.ts';
import {
  companionMenuAction,
  companionMenuStatus,
  createCompanionMenu,
} from '../CompanionMenu.ts';

describe('Companion G2 contextual menu', () => {
  it('declares five short actions with stable, non-zero unique IDs', () => {
    const items = createCompanionMenu().menuItems ?? [];
    expect(items.map(({ itemID, itemName }) => [itemID, itemName])).toEqual([
      [101, 'Today'],
      [102, 'Ask'],
      [103, 'Remember'],
      [104, 'Go'],
      [105, 'Agents'],
    ]);
    expect(new Set(items.map(({ itemID }) => itemID)).size).toBe(items.length);
    expect(items.every(({ itemName }) => new TextEncoder().encode(itemName).length <= 32)).toBe(true);
  });

  it('routes only its own menu item IDs', () => {
    const event = (itemID: number) => ({ menuItemClickEvent: new MenuItemClickEvent({ itemID }) });
    expect(companionMenuAction(event(101))).toBe('today');
    expect(companionMenuAction(event(103))).toBe('remember');
    expect(companionMenuAction(event(105))).toBe('agents');
    expect(companionMenuAction(event(0))).toBeNull();
    expect(companionMenuAction(event(999))).toBeNull();
    expect(companionMenuAction({})).toBeNull();
  });

  it('does not treat an advertised Memory route as a successful recall or change target', () => {
    const routes = {
      ...UNVERIFIED_HOME_CAPABILITIES,
      ask: 'route-verified' as const,
      memory: 'route-advertised' as const,
    };
    expect(companionMenuStatus('remember', routes, 'auto')).toMatchObject({
      context: 'REMEMBER / SETUP',
    });
    expect(companionMenuStatus('remember', routes, 'memory')).toMatchObject({
      context: 'REMEMBER / ROUTE',
      message: expect.stringContaining('Recall is not yet verified'),
    });
  });

  it('shows the phone/native-mode boundary for Go and Agents', () => {
    const go = companionMenuStatus('go', UNVERIFIED_HOME_CAPABILITIES, 'auto');
    const agents = companionMenuStatus('agents', UNVERIFIED_HOME_CAPABILITIES, 'auto');
    expect(go.message).toContain('Compass');
    expect(go.message).toContain('phone');
    expect(agents.message).toContain('separate native Even Terminal');
  });
});
