import { describe, expect, it, vi } from 'vitest';
import { handleRootDoubleTap } from '../RootGesture.ts';

describe('root-page double-tap', () => {
  it('opens the Even Hub system exit confirmation when no permission prompt is active', async () => {
    const shutDownPageContainer = vi.fn().mockResolvedValue(true);
    const approvePrompt = vi.fn();

    await handleRootDoubleTap({ shutDownPageContainer }, null, approvePrompt);

    expect(shutDownPageContainer).toHaveBeenCalledExactlyOnceWith(1);
    expect(approvePrompt).not.toHaveBeenCalled();
  });

  it('keeps double-tap approval for an active permission prompt', async () => {
    const shutDownPageContainer = vi.fn();
    const approvePrompt = vi.fn().mockResolvedValue(undefined);

    await handleRootDoubleTap(
      { shutDownPageContainer },
      { approveOption: 'allow-once' },
      approvePrompt
    );

    expect(approvePrompt).toHaveBeenCalledExactlyOnceWith('allow-once');
    expect(shutDownPageContainer).not.toHaveBeenCalled();
  });
});
