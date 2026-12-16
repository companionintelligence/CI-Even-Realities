import {
  MenuContainerProperty,
  MenuItemProperty,
  type EvenHubEvent,
} from '@evenrealities/even_hub_sdk';
import type { HomeCapabilities } from '../companion/HomeCapabilities.ts';
import type { BackendKind } from '../config/Settings.ts';

export type CompanionMenuAction = 'today' | 'ask' | 'remember' | 'go' | 'agents';

/** Stable, non-zero IDs: the OS sends back only the selected itemID. */
const MENU_ITEMS: ReadonlyArray<{ id: number; name: string; action: CompanionMenuAction }> = [
  { id: 101, name: 'Today', action: 'today' },
  { id: 102, name: 'Ask', action: 'ask' },
  { id: 103, name: 'Remember', action: 'remember' },
  { id: 104, name: 'Go', action: 'go' },
  { id: 105, name: 'Agents', action: 'agents' },
];

/** Use SDK model constructors; plain objects do not satisfy the menu type. */
export function createCompanionMenu(): MenuContainerProperty {
  return new MenuContainerProperty({
    menuItems: MENU_ITEMS.map(({ id, name }) =>
      new MenuItemProperty({ itemID: id, itemName: name })
    ),
  });
}

/** Menu selection is independent of the page's text input-capture target. */
export function companionMenuAction(event: Pick<EvenHubEvent, 'menuItemClickEvent'>): CompanionMenuAction | null {
  const id = event.menuItemClickEvent?.itemID;
  return MENU_ITEMS.find((item) => item.id === id)?.action ?? null;
}

export interface MenuStatus {
  context: string;
  message: string;
}

/**
 * These are deliberately read-only. No menu action changes account, backend,
 * agent state, or phone navigation; the menu cannot approve a pending prompt.
 */
export function companionMenuStatus(
  action: CompanionMenuAction,
  capability: HomeCapabilities,
  selectedBackend: BackendKind
): MenuStatus {
  switch (action) {
    case 'today':
      return {
        context: 'TODAY / PHONE',
        message: 'Your next-action Widget is planned. Open Home on the phone for current connection status.',
      };
    case 'ask':
      if (capability.ask === 'route-verified') {
        return {
          context: 'ASK / HUB ROUTE',
          message: 'Companion Hub route checked. Hold the G2 touchbar to ask. Chat and microphone still need a live test.',
        };
      }
      if (capability.ask === 'backend-reachable') {
        return {
          context: 'ASK / ENDPOINT',
          message: 'Backend endpoint responded. Hold the G2 touchbar to ask. A chat turn is not yet verified.',
        };
      }
      return {
        context: 'ASK / SETUP',
        message: 'Set up and test a backend in phone Settings, then hold the G2 touchbar to ask.',
      };
    case 'remember':
      if (capability.ask === 'route-verified' &&
          capability.memory === 'route-advertised' &&
          selectedBackend === 'memory') {
        return {
          context: 'REMEMBER / ROUTE',
          message: 'Memory route is advertised. Hold the G2 touchbar to ask about your notes. Recall is not yet verified.',
        };
      }
      return {
        context: 'REMEMBER / SETUP',
        message: 'Choose Memory in phone Settings and test the Companion Hub route before asking to recall.',
      };
    case 'go':
      return {
        context: 'GO / PHONE',
        message: 'Compass guidance is not connected to this HUD yet. Open Compass on your phone for navigation.',
      };
    case 'agents':
      return {
        context: 'AGENTS / TERMINAL',
        message: 'Use the separate native Even Terminal mode for live coding. Agent status handoff is planned.',
      };
  }
}
