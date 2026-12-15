import { describe, expect, it, vi } from 'vitest';
import { submitPromptDecision } from '../PromptDecision.ts';

describe('submitPromptDecision', () => {
  it('keeps a delivered approval successful when its HUD write fails', async () => {
    const submit = vi.fn(async () => true);
    const showStatus = vi.fn(async () => { throw new Error('BLE unavailable'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(submitPromptDecision(submit, showStatus, 'Approved', 'Failed'))
        .resolves.toEqual({ kind: 'delivered' });
      expect(submit).toHaveBeenCalledTimes(1);
      expect(showStatus).toHaveBeenCalledWith('Approved');
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps a backend rejection retryable when its HUD write fails', async () => {
    const showStatus = vi.fn(async () => { throw new Error('BLE unavailable'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(submitPromptDecision(async () => false, showStatus, 'Approved', 'Failed'))
        .resolves.toEqual({ kind: 'rejected' });
      expect(showStatus).toHaveBeenCalledWith('Failed');
    } finally {
      warn.mockRestore();
    }
  });

  it('returns the backend error without replacing it with a HUD error', async () => {
    const backendError = new Error('request failed');
    const showStatus = vi.fn(async () => { throw new Error('BLE unavailable'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(submitPromptDecision(
        async () => { throw backendError; }, showStatus, 'Approved', 'Failed'
      )).resolves.toEqual({ kind: 'error', error: backendError });
      expect(showStatus).toHaveBeenCalledWith('Failed');
    } finally {
      warn.mockRestore();
    }
  });
});
