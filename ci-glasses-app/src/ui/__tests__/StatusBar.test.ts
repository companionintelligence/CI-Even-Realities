import { describe, expect, it } from 'vitest';
import { StatusBar } from '../StatusBar.ts';

describe('StatusBar consumer status', () => {
  it('does not call the bridge-only state a paired glasses connection', () => {
    const container = document.createElement('div');
    const bar = new StatusBar(container);
    bar.setModel('ci-companion');
    bar.setStatus('connected');

    expect(container.querySelector('.status-bar__text')?.textContent)
      .toBe('Even app ready');
    expect(container.querySelector('.status-bar__model')?.textContent)
      .toBe('Companion');
  });
});
