import type { Settings } from '../config/Settings.ts';
import type { TokenProvider } from './TokenProvider.ts';

/** The account and destination under which a voice or chat turn began. */
export interface TurnBinding {
  revision: number;
  provider: TokenProvider;
  sessionEpoch: number | undefined;
}

export function captureTurnBinding(settings: Settings, provider: TokenProvider): TurnBinding {
  return {
    revision: settings.getRevision(),
    provider,
    sessionEpoch: provider.getSessionEpoch?.(),
  };
}

export function isTurnBindingCurrent(
  binding: TurnBinding,
  settings: Settings,
  provider: TokenProvider
): boolean {
  return settings.getRevision() === binding.revision &&
    provider === binding.provider &&
    provider.getSessionEpoch?.() === binding.sessionEpoch;
}

export function assertTurnBindingCurrent(
  binding: TurnBinding,
  settings: Settings,
  provider: TokenProvider
): void {
  if (!isTurnBindingCurrent(binding, settings, provider)) {
    throw new Error('Companion session or backend settings changed. Start a new turn.');
  }
}
