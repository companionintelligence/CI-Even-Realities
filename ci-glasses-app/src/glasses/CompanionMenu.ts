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
        context: 'Today',
        message: 'Check your connection on the phone.',
      };
    case 'ask':
      if (capability.ask === 'route-verified') {
        return {
          context: 'Ask · Hub',
          message: 'Hold the touchbar to ask.\nRelease to send.',
        };
      }
      if (capability.ask === 'backend-reachable') {
        return {
          context: 'Ask',
          message: 'Hold the touchbar to ask.\nRelease to send.',
        };
      }
      return {
        context: 'Ask',
        message: 'Test your connection in phone Settings.\nThen hold the touchbar to ask.',
      };
    case 'remember':
      if (capability.ask === 'route-verified' &&
          capability.memory === 'route-advertised' &&
          selectedBackend === 'memory') {
        return {
          context: 'Remember · Memory',
          message: 'Hold to ask about your notes.\nRecall is not yet verified.',
        };
      }
      return {
        context: 'Remember',
        message: 'Choose Memory in phone Settings.\nThen test your connection.',
      };
    case 'go':
      return {
        context: 'Go',
        message: 'Open Compass on your phone for directions.',
      };
    case 'agents':
      return {
        context: 'Agents',
        message: 'Open Even Terminal to code with an agent.',
      };
  }
}
