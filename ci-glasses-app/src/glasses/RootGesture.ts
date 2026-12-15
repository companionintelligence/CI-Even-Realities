import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';

/** A permission prompt owns double-tap until it is answered. On the root page,
 * Even Hub requires the native exit confirmation rather than an in-app action. */
export async function handleRootDoubleTap(
  bridge: Pick<EvenAppBridge, 'shutDownPageContainer'>,
  prompt: { approveOption: string } | null,
  approvePrompt: (optionId: string) => Promise<void>
): Promise<void> {
  if (prompt) {
    await approvePrompt(prompt.approveOption);
    return;
  }
  await bridge.shutDownPageContainer(1);
}
