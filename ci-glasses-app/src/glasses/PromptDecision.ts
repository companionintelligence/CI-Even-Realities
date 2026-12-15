/** Keep a glasses display failure separate from the backend's prompt outcome. */
export type PromptDecisionResult =
  | { kind: 'delivered' }
  | { kind: 'rejected' }
  | { kind: 'error'; error: unknown };

export async function submitPromptDecision(
  submit: () => Promise<boolean>,
  showStatus: (message: string) => Promise<void> | undefined,
  successMessage: string,
  failureMessage: string
): Promise<PromptDecisionResult> {
  let result: PromptDecisionResult;
  try {
    result = (await submit()) ? { kind: 'delivered' } : { kind: 'rejected' };
  } catch (error) {
    result = { kind: 'error', error };
  }

  try {
    await showStatus(result.kind === 'delivered' ? successMessage : failureMessage);
  } catch (error) {
    // The phone remains the source of truth for the approval outcome.
    console.warn('Glasses HUD update failed — continuing phone-only:', error);
  }
  return result;
}
