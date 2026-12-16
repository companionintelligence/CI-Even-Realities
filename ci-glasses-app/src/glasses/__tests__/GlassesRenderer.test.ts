import { describe, it, expect, vi } from 'vitest';
import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import {
  StartUpPageCreateResult,
  ImageRawDataUpdateResult,
  type ImageRawDataUpdate,
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerUpgrade,
  validateEvenHubPageContainer,
} from '@evenrealities/even_hub_sdk';
import { GlassesRenderer, wordWrap, paginate } from '../GlassesRenderer.ts';

/** Minimal fake Even Hub bridge capturing text sent to the display. */
function makeFakeBridge() {
  const textContainerUpgrade = vi.fn(async (_u: TextContainerUpgrade) => true);
  const createStartUpPageContainer = vi.fn(async (_p: CreateStartUpPageContainer) => StartUpPageCreateResult.success);
  const rebuildPageContainer = vi.fn(async (_p: RebuildPageContainer) => true);
  const bridge = {
    createStartUpPageContainer,
    textContainerUpgrade,
    rebuildPageContainer,
  } as unknown as EvenAppBridge;
  return { bridge, textContainerUpgrade, createStartUpPageContainer, rebuildPageContainer };
}

describe('input capture', () => {
  it('updates the reset context after a startup page finishes during a session change', async () => {
    const { bridge, createStartUpPageContainer, textContainerUpgrade } = makeFakeBridge();
    let releaseStartup!: (result: StartUpPageCreateResult) => void;
    const startup = new Promise<StartUpPageCreateResult>((resolve) => { releaseStartup = resolve; });
    createStartUpPageContainer.mockImplementation(async () => startup);
    const renderer = new GlassesRenderer(bridge);
    const old = renderer.displayText('private old body', 'ANSWER / OLD');
    await vi.waitFor(() => expect(createStartUpPageContainer).toHaveBeenCalledOnce());
    const reset = renderer.resetSession();
    releaseStartup(StartUpPageCreateResult.success);
    await Promise.all([old, reset]);
    expect(textContainerUpgrade.mock.calls.map(([upgrade]) => [upgrade.containerName, upgrade.content]))
      .toEqual([['context', ''], ['main', 'Session changed']]);
  });

  it('does not dispatch an old owner body after reset during an unresolved context update', async () => {
    const { bridge, textContainerUpgrade, rebuildPageContainer } = makeFakeBridge();
    let releaseContext!: (ok: boolean) => void;
    const oldContext = new Promise<boolean>((resolve) => { releaseContext = resolve; });
    textContainerUpgrade.mockImplementation(async (upgrade: TextContainerUpgrade) => {
      if (upgrade.containerName === 'context' && upgrade.content === 'ANSWER / OLD') return oldContext;
      return true;
    });
    const renderer = new GlassesRenderer(bridge);
    await renderer.init();
    const first = renderer.displayText('private old body', 'ANSWER / OLD');
    await vi.waitFor(() => expect(textContainerUpgrade.mock.calls.some(([u]) => u.content === 'ANSWER / OLD')).toBe(true));
    const queued = renderer.displayText('private queued body', 'ANSWER / OLD');
    const reset = renderer.resetSession();
    expect(renderer.pageCount).toBe(0);
    releaseContext(true);
    await Promise.all([first, queued, reset]);
    expect(renderer.pageCount).toBe(0);
    const bodies = textContainerUpgrade.mock.calls
      .map(([upgrade]) => upgrade)
      .filter((upgrade) => upgrade.containerName === 'main')
      .map((upgrade) => upgrade.content);
    expect(bodies).toEqual(['Session changed']);
    expect(rebuildPageContainer).not.toHaveBeenCalled();
  });

  it('cancels an old retry before another body or rebuild is dispatched', async () => {
    const { bridge, textContainerUpgrade, rebuildPageContainer } = makeFakeBridge();
    textContainerUpgrade.mockImplementation(async (upgrade: TextContainerUpgrade) =>
      upgrade.containerName !== 'main' || upgrade.content !== 'private old body');
    rebuildPageContainer.mockImplementation(async (page: RebuildPageContainer) =>
      !page.textObject?.some((part) => part.content === 'private old body'));
    const renderer = new GlassesRenderer(bridge);
    await renderer.init();
    const old = renderer.displayText('private old body', 'ANSWER / OLD');
    await vi.waitFor(() => expect(rebuildPageContainer).toHaveBeenCalledOnce());
    const reset = renderer.resetSession();
    await Promise.all([old, reset]);
    const oldBodyWrites = textContainerUpgrade.mock.calls
      .filter(([upgrade]) => upgrade.containerName === 'main' && upgrade.content === 'private old body');
    expect(oldBodyWrites).toHaveLength(1);
    expect(rebuildPageContainer).toHaveBeenCalledOnce();
    expect(textContainerUpgrade.mock.calls[textContainerUpgrade.mock.calls.length - 1]?.[0])
      .toMatchObject({ containerName: 'main', content: 'Session changed' });
  });
  it('forgets old paginated answers when the session resets so ring scroll cannot replay them', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);
    await renderer.displayText('private old answer '.repeat(120));
    expect(renderer.pageCount).toBeGreaterThan(1);
    await renderer.resetSession();
    expect(renderer.pageCount).toBe(0);
    expect(renderer.pageIndex).toBe(0);
    const writesAfterReset = textContainerUpgrade.mock.calls.length;
    await renderer.nextPage();
    await renderer.prevPage();
    expect(textContainerUpgrade).toHaveBeenCalledTimes(writesAfterReset);
    expect(textContainerUpgrade.mock.calls[textContainerUpgrade.mock.calls.length - 1]?.[0]).toMatchObject({
      containerName: 'main', content: 'Session changed',
    });
  });
  it('keeps the five-action menu when a session reset falls back to a rebuild', async () => {
    const { bridge, textContainerUpgrade, rebuildPageContainer } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);
    await renderer.init();
    textContainerUpgrade.mockResolvedValue(false);

    await renderer.resetSession();

    const rebuilt = rebuildPageContainer.mock.calls[0][0];
    expect(validateEvenHubPageContainer(rebuilt)).toEqual({ valid: true });
    expect(rebuilt.textObject?.find((part) => part.containerName === 'main')?.content)
      .toBe('Session changed');
    expect(rebuilt.menuObject?.menuItems?.map((item) => item.itemID))
      .toEqual([101, 102, 103, 104, 105]);
  });
  it('writes a session reset after an in-flight old answer, preserving reset as the final HUD card', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    let releaseOld!: (ok: boolean) => void;
    const oldWrite = new Promise<boolean>((resolve) => { releaseOld = resolve; });
    textContainerUpgrade.mockImplementation(async (upgrade: TextContainerUpgrade) => {
      if (upgrade.containerName === 'main' && upgrade.content === 'private old answer') return oldWrite;
      return true;
    });
    const renderer = new GlassesRenderer(bridge);
    await renderer.init();
    const old = renderer.displayText('private old answer', 'ANSWER / OLD');
    await vi.waitFor(() => expect(textContainerUpgrade.mock.calls.some(([u]) => u.content === 'private old answer')).toBe(true));
    const reset = renderer.showStatus('Session changed', 'SESSION / RESET');
    expect(textContainerUpgrade.mock.calls.some(([u]) => u.content === 'Session changed')).toBe(false);
    releaseOld(true);
    await Promise.all([old, reset]);
    const mainWrites = textContainerUpgrade.mock.calls
      .map(([upgrade]) => upgrade)
      .filter((upgrade) => upgrade.containerName === 'main');
    expect(mainWrites.map((upgrade) => upgrade.content)).toEqual(['private old answer', 'Session changed']);
  });
  it('keeps a native action and the menu if the launch image fails, then retires the image slot', async () => {
    const { bridge, textContainerUpgrade, createStartUpPageContainer, rebuildPageContainer } = makeFakeBridge();
    const updateImageRawData = vi.fn(async (_update: ImageRawDataUpdate) => ImageRawDataUpdateResult.sendFailed);
    Object.assign(bridge, { updateImageRawData });
    const renderer = new GlassesRenderer(bridge);

    await renderer.init({ ready: true });
    expect(renderer.readyImageShown).toBe(false);
    const initial = createStartUpPageContainer.mock.calls[0][0];
    expect(validateEvenHubPageContainer(initial)).toEqual({ valid: true });
    expect(initial.textObject).toHaveLength(1);
    expect(initial.textObject?.[0]).toMatchObject({
      content: 'Hold to ask', isEventCapture: 1,
    });
    expect(initial.imageObject).toHaveLength(1);
    expect(updateImageRawData.mock.calls[0][0].imageData).toBeInstanceOf(Uint8Array);
    expect(initial.menuObject?.menuItems?.map((item) => item.itemName)).toEqual([
      'Today', 'Ask', 'Remember', 'Go', 'Agents',
    ]);

    await renderer.displayText('hello');
    const rebuilt = rebuildPageContainer.mock.calls[0][0];
    expect(validateEvenHubPageContainer(rebuilt)).toEqual({ valid: true });
    expect(rebuilt.containerTotalNum).toBe(2);
    expect(rebuilt.textObject?.filter((part) => part.isEventCapture === 1)).toHaveLength(1);
    expect(rebuilt.textObject?.find((part) => part.containerName === 'main')?.content).toBe('hello');
    expect(rebuilt.menuObject?.menuItems?.map((item) => item.itemID)).toEqual([
      101, 102, 103, 104, 105,
    ]);
    await renderer.displayText('hello again');
    expect(rebuildPageContainer).toHaveBeenCalledOnce();
    expect(updateImageRawData).toHaveBeenCalledOnce();
    expect(textContainerUpgrade.mock.lastCall?.[0].content).toBe('hello again');
  });

  it('replaces a stale page after WebView reload even without image support', async () => {
    const { bridge, createStartUpPageContainer, rebuildPageContainer } = makeFakeBridge();
    createStartUpPageContainer.mockResolvedValue(StartUpPageCreateResult.invalid);
    const renderer = new GlassesRenderer(bridge);
    expect(await renderer.init({ ready: true })).toBe(true);
    const page = rebuildPageContainer.mock.calls[0][0];
    expect(validateEvenHubPageContainer(page)).toEqual({ valid: true });
    expect(page.textObject?.[0]).toMatchObject({ content: 'Hold to ask', isEventCapture: 1 });
    expect(page.menuObject?.menuItems).toHaveLength(5);
  });

  it('recovers a rejected create with a preview-only note cue and an acknowledged orbit', async () => {
    const { bridge, createStartUpPageContainer, rebuildPageContainer } = makeFakeBridge();
    createStartUpPageContainer.mockRejectedValue(new Error('already open'));
    bridge.updateImageRawData = async () => ImageRawDataUpdateResult.success;
    const renderer = new GlassesRenderer(bridge);
    expect(await renderer.init({ ready: true, preview: true })).toBe(true);
    expect(rebuildPageContainer.mock.calls[0][0].textObject?.[0]?.content).toBe('Send a note');
    expect(renderer.readyImageShown).toBe(true);
    await renderer.displayText('Meet at the west entrance', 'Note');
    expect(renderer.readyImageShown).toBe(false);
  });

  it('serializes reset behind the image but releases it if the image never acknowledges', async () => {
    vi.useFakeTimers();
    try {
      const { bridge, rebuildPageContainer } = makeFakeBridge();
      let release!: (value: ImageRawDataUpdateResult) => void;
      const image = new Promise<ImageRawDataUpdateResult>(resolve => { release = resolve; });
      bridge.updateImageRawData = vi.fn(() => image);
      const renderer = new GlassesRenderer(bridge);
      const ready = renderer.init({ ready: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(bridge.updateImageRawData).toHaveBeenCalledOnce();
      const reset = renderer.resetSession();
      await vi.advanceTimersByTimeAsync(50);
      expect(rebuildPageContainer).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      await Promise.all([ready, reset]);
      expect(rebuildPageContainer.mock.lastCall?.[0].textObject?.[1].content).toBe('Session changed');
      release(ImageRawDataUpdateResult.success);
      await vi.advanceTimersByTimeAsync(0);
      expect(renderer.readyPageActive).toBe(false);
      expect(renderer.readyImageShown).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not expose pages from a failed initial note on a later swipe', async () => {
    const { bridge, rebuildPageContainer } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);
    await renderer.init({ ready: true });
    rebuildPageContainer.mockResolvedValue(false);
    const first = renderer.displayText('private note '.repeat(60), 'Note');
    const swipe = renderer.nextPage();
    expect(renderer.pageCount).toBe(0);
    await expect(first).rejects.toThrow();
    await swipe;
    rebuildPageContainer.mockClear().mockResolvedValue(true);
    await renderer.nextPage();
    expect(rebuildPageContainer).not.toHaveBeenCalled();
    expect(renderer.pageCount).toBe(0);
  });

  it('keeps all answer lines across page boundaries and clears paging on status', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);
    const lines = Array.from({ length: 11 }, (_, i) => `Stop ${i + 1}`);
    await renderer.init();
    await renderer.displayText(lines.join('\n'));
    await renderer.nextPage();
    await renderer.nextPage();
    const writes = textContainerUpgrade.mock.calls.map(([part]) => part);
    expect(writes.filter(p => p.containerName === 'main').flatMap(p => p.content?.split('\n'))).toEqual(lines);
    expect(writes.filter(p => p.containerName === 'context').map(p => p.content?.slice(-3)))
      .toEqual(['1/3', '2/3', '3/3']);
    await renderer.showStatus('Listening…', '');
    await renderer.prevPage();
    expect(textContainerUpgrade.mock.lastCall?.[0].content).toBe('Listening…');
  });

  it('updates context once per state change, then streams only the answer slot', async () => {
    const { bridge, textContainerUpgrade, rebuildPageContainer } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);
    await renderer.init();
    await renderer.displayText('A concise answer.');
    await renderer.displayText('A concise answer. More detail.');

    expect(textContainerUpgrade.mock.calls.map(([upgrade]) => upgrade.containerName))
      .toEqual(['context', 'main', 'main']);
    expect(textContainerUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      containerID: 1,
      containerName: 'main',
      content: 'A concise answer. More detail.',
    }));
    expect(rebuildPageContainer).not.toHaveBeenCalled();
  });
});

describe('displayPromptCard', () => {
  it('renders the safety-inverted footer: double-tap approves, single tap denies', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);

    await renderer.displayPromptCard({
      tool: 'Bash',
      summary: 'Run `git push origin main`?',
    });

    const calls = textContainerUpgrade.mock.calls;
    const sent = calls[calls.length - 1][0].content ?? '';
    const lines = sent.split('\n');
    expect(lines[0]).toBe('ACTION REQUEST: Bash');
    // Approve must require the deliberate gesture (double-tap); a stray
    // single tap only denies.
    expect(lines[lines.length - 1]).toBe('2×tap: Approve · tap: Deny');
  });

  it('uses the prompt-supplied option labels in the footer', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    const renderer = new GlassesRenderer(bridge);

    await renderer.displayPromptCard({
      tool: 'Write',
      summary: 'Create /tmp/notes.md?',
      approveLabel: 'Yes',
      denyLabel: 'No',
    });

    const calls = textContainerUpgrade.mock.calls;
    const sent = calls[calls.length - 1][0].content ?? '';
    const lines = sent.split('\n');
    expect(lines[lines.length - 1]).toBe('2×tap: Yes · tap: No');
  });
});

describe('sendText retry', () => {
  it('retries after a transient failure and succeeds without throwing', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    let call = 0;
    textContainerUpgrade.mockImplementation(async () => {
      call++;
      return call > 1; // fails once, then succeeds
    });
    (bridge as unknown as { rebuildPageContainer: ReturnType<typeof vi.fn> })
      .rebuildPageContainer = vi.fn(async () => false); // never helps, forces reliance on the retry

    const renderer = new GlassesRenderer(bridge);
    await expect(renderer.displayText('hello')).resolves.toBeUndefined();
    expect(textContainerUpgrade).toHaveBeenCalledTimes(2);
  });

  it('throws after exhausting retries when every attempt fails', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    textContainerUpgrade.mockImplementation(async () => false);
    (bridge as unknown as { rebuildPageContainer: ReturnType<typeof vi.fn> })
      .rebuildPageContainer = vi.fn(async () => false);

    const renderer = new GlassesRenderer(bridge);
    await expect(renderer.displayText('hello')).rejects.toThrow(
      'both textContainerUpgrade and rebuildPageContainer failed'
    );
  });

  it('recovers on the next call after a fully-exhausted failure (no permanent latch)', async () => {
    const { bridge, textContainerUpgrade } = makeFakeBridge();
    let failEverything = true;
    textContainerUpgrade.mockImplementation(async () => !failEverything);
    (bridge as unknown as { rebuildPageContainer: ReturnType<typeof vi.fn> })
      .rebuildPageContainer = vi.fn(async () => !failEverything);

    const renderer = new GlassesRenderer(bridge);
    await expect(renderer.displayText('first')).rejects.toThrow();

    failEverything = false;
    await expect(renderer.displayText('second')).resolves.toBeUndefined();
  });
});

describe('wordWrap', () => {
  it('returns a single empty line for empty string', () => {
    // An empty string is one empty paragraph — it produces one empty line,
    // which paginate can then use as the placeholder page.
    expect(wordWrap('', 10)).toEqual(['']);
  });

  it('wraps a single short word', () => {
    expect(wordWrap('Hello', 10)).toEqual(['Hello']);
  });

  it('fits text within maxChars on one line', () => {
    expect(wordWrap('Hello World', 20)).toEqual(['Hello World']);
  });

  it('wraps at word boundary when line exceeds maxChars', () => {
    expect(wordWrap('Hello World', 8)).toEqual(['Hello', 'World']);
  });

  it('hard-wraps a single word longer than maxChars', () => {
    expect(wordWrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('hard-wraps a long word that appears mid-sentence', () => {
    expect(wordWrap('Go abcdefghij end', 6)).toEqual(['Go', 'abcdef', 'ghij', 'end']);
  });

  it('handles multi-paragraph text (newlines)', () => {
    const result = wordWrap('Hello World\nSecond paragraph', 20);
    expect(result).toEqual(['Hello World', 'Second paragraph']);
  });

  it('preserves blank lines from empty paragraphs', () => {
    const result = wordWrap('Line one\n\nLine two', 20);
    expect(result).toEqual(['Line one', '', 'Line two']);
  });

  it('handles text that fills exactly maxChars on one line', () => {
    // 'ABCD' is exactly 4 chars — should fit on one line
    expect(wordWrap('ABCD', 4)).toEqual(['ABCD']);
  });

  it('wraps multiple words across several lines', () => {
    const result = wordWrap('one two three four five', 9);
    // 'one two' = 7, add 'three' => 11 > 9, so wrap
    // 'three' = 5, add 'four' => 10 > 9, so wrap
    // 'four' = 4, add 'five' => 9 <= 9, stay
    expect(result).toEqual(['one two', 'three', 'four five']);
  });

  it('ignores extra spaces between words', () => {
    // split(' ') produces empty tokens for consecutive spaces; they are skipped
    const result = wordWrap('a  b', 10);
    expect(result).toEqual(['a b']);
  });

  it('handles very small maxChars of 1', () => {
    expect(wordWrap('ab', 1)).toEqual(['a', 'b']);
  });

  it('handles text with only newlines', () => {
    expect(wordWrap('\n\n', 10)).toEqual(['', '', '']);
  });
});

describe('paginate', () => {
  it('returns a single page with one empty line for empty input', () => {
    expect(paginate([], 5)).toEqual([['']]);
  });

  it('returns a single page when lines fit within linesPerScreen', () => {
    expect(paginate(['a', 'b', 'c'], 5)).toEqual([['a', 'b', 'c']]);
  });

  it('returns a single page when lines exactly fill one screen', () => {
    expect(paginate(['a', 'b', 'c', 'd', 'e'], 5)).toEqual([
      ['a', 'b', 'c', 'd', 'e'],
    ]);
  });

  it('splits into two pages when lines exceed one screen by one', () => {
    const lines = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(paginate(lines, 5)).toEqual([
      ['a', 'b', 'c', 'd', 'e'],
      ['f'],
    ]);
  });

  it('splits into exactly N pages when lines fill them exactly', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `line${i}`);
    const pages = paginate(lines, 5);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toEqual(['line0', 'line1', 'line2', 'line3', 'line4']);
    expect(pages[1]).toEqual(['line5', 'line6', 'line7', 'line8', 'line9']);
  });

  it('handles linesPerScreen of 1', () => {
    expect(paginate(['a', 'b', 'c'], 1)).toEqual([['a'], ['b'], ['c']]);
  });

  it('handles a large number of lines', () => {
    const lines = Array.from({ length: 23 }, (_, i) => `L${i}`);
    const pages = paginate(lines, 5);
    // 23 / 5 = 4 full pages + 3-line remainder
    expect(pages).toHaveLength(5);
    expect(pages[4]).toEqual(['L20', 'L21', 'L22']);
  });
});
