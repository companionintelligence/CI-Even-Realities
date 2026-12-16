/**
 * GlassesRenderer.ts
 *
 * Formats AI response text for the G2 binocular MicroLED display and sends
 * it to the glasses via the Even Hub SDK.
 *
 * G2 display constraints:
 *  - Usable answer width: 528 px with a conservative wrap budget
 *  - Font size: ~21 px (monospace-equivalent)
 *  - Lines per screen: 5
 *  - Display canvas: 576×288 MicroLED (green on black)
 */

import type { EvenAppBridge } from '@evenrealities/even_hub_sdk';
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  StartUpPageCreateResult,
} from '@evenrealities/even_hub_sdk';
import { createCompanionMenu } from './CompanionMenu.ts';
import orbit from './orbit.png?inline';

const CARD_WIDTH_PX = 528;
const DISPLAY_WIDTH_PX = 506; // Leave a little room for wider native glyphs.
const FONT_SIZE_PX = 21;
const LINES_PER_SCREEN = 5;
// Approximate characters per line. 0.55 is an empirically-determined ratio of
// average character width to font size for the G2's monospace display rendering.
const CHARS_PER_LINE = Math.floor(DISPLAY_WIDTH_PX / (FONT_SIZE_PX * 0.55));

// Minimum interval (ms) between BLE display updates during streaming.
// Sending on every SSE chunk can overwhelm the BLE layer, cause flickering,
// and drain battery — throttling to ~150 ms gives a smooth, readable update
// rate while staying well within typical BLE throughput limits.
const STREAMING_THROTTLE_MS = 150;

// A BLE display write can fail transiently (a brief link hiccup) — retry a
// couple of times with a short backoff before giving up, rather than
// dropping the update on the first failure.
const SEND_MAX_ATTEMPTS = 2;
const SEND_RETRY_BACKOFF_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const CONTEXT_CONTAINER_ID = 3;
const TEXT_CONTAINER_ID = 1;
const ORBIT = { containerID: 2, containerName: 'orbit' };
const IMAGE_TIMEOUT_MS = 1500;

// One Glyph tile, drawn once at launch. The action remains native text so
// it works even while the PNG is in transit or if the image write fails.
function readyPage(withImage: boolean, preview: boolean) {
  return new CreateStartUpPageContainer({
    containerTotalNum: withImage ? 2 : 1,
    imageObject: withImage ? [new ImageContainerProperty({
      ...ORBIT, xPosition: 160, yPosition: 73, width: 256, height: 96,
    })] : [],
    textObject: [new TextContainerProperty({
      containerID: TEXT_CONTAINER_ID, containerName: 'main',
      xPosition: preview ? 236 : 240, yPosition: withImage ? 177 : 130, width: 180, height: 32,
      content: preview ? 'Send a note' : 'Hold to ask', isEventCapture: 1,
    })],
    menuObject: createCompanionMenu(),
  });
}

function pageText(content: string, context: string): TextContainerProperty[] {
  return [
    new TextContainerProperty({
      containerID: CONTEXT_CONTAINER_ID,
      containerName: 'context',
      xPosition: 24,
      yPosition: 32,
      width: CARD_WIDTH_PX,
      height: 30,
      isEventCapture: 0,
      textColor: 2,
      content: context,
    }),
    new TextContainerProperty({
      containerID: TEXT_CONTAINER_ID,
      containerName: 'main',
      xPosition: 24,
      yPosition: 72,
      width: CARD_WIDTH_PX,
      height: 198,
      isEventCapture: 1,
      content,
    }),
  ];
}

export class GlassesRenderer {
  private pages: string[][] = [];
  private currentPage = 0;
  private initialized = false;
  private viewContext = '';
  private appliedContext: string | null = null;
  private onReadyPage = false;
  private readySuperseded = false;
  private imageAccepted = false;
  private sendQueue: Promise<void> = Promise.resolve();
  private sessionGeneration = 0;

  constructor(private bridge: EvenAppBridge) {}

  /** Ignore a late startup acknowledgment once another card has been requested. */
  get readyPageActive(): boolean {
    return this.onReadyPage && !this.readySuperseded;
  }

  /** The bridge accepted the artwork. This cannot verify the physical display. */
  get readyImageShown(): boolean {
    return this.readyPageActive && this.imageAccepted;
  }

  private async openReadyPage(withImage: boolean, preview: boolean): Promise<boolean> {
    const page = readyPage(withImage, preview);
    try {
      if (await this.bridge.createStartUpPageContainer(page) === StartUpPageCreateResult.success) {
        return true;
      }
    } catch { /* A reload can leave the previous page alive in Even OS. */ }
    try {
      return await this.bridge.rebuildPageContainer(new RebuildPageContainer(page));
    } catch {
      return false;
    }
  }

  private async startReadyPage(preview: boolean): Promise<boolean> {
    if (this.initialized) return true;
    const created = typeof this.bridge.updateImageRawData === 'function' &&
      await this.openReadyPage(true, preview);
    this.initialized = created || await this.openReadyPage(false, preview);
    this.onReadyPage = this.initialized;
    if (!created || this.readySuperseded) return this.initialized;

    // Keep the image on the BLE queue, but never let a missing image ack
    // block text forever. Subsequent layouts remove the orbit container.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const bytes = Uint8Array.from(atob(orbit.split(',')[1]), c => c.charCodeAt(0));
      const result = await Promise.race([
        this.bridge.updateImageRawData(new ImageRawDataUpdate({ ...ORBIT, imageData: bytes })),
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), IMAGE_TIMEOUT_MS); }),
      ]);
      this.imageAccepted = result === ImageRawDataUpdateResult.success;
    } catch { /* The instruction and input target are already visible. */ }
    finally { clearTimeout(timer); }
    return this.initialized;
  }

  /**
   * Initialize the glasses display container (must be called once after bridge ready).
   */
  async init({ ready = false, preview = false } = {}): Promise<boolean> {
    if (this.initialized) return true;
    if (ready) return this.enqueue(() => this.startReadyPage(preview));
    const startupContext = this.viewContext;

    const container = new CreateStartUpPageContainer({
      containerTotalNum: 2,
      textObject: pageText('', startupContext),
      menuObject: createCompanionMenu(),
    });

    const result = await this.bridge.createStartUpPageContainer(container);
    this.initialized =
      result === StartUpPageCreateResult.success;
    if (this.initialized) this.appliedContext = startupContext;
    return this.initialized;
  }

  /**
   * Show a short status message on the glasses display.
   */
  async showStatus(message: string, context = 'STATUS'): Promise<void> {
    this.pages = [];
    this.currentPage = 0;
    this.viewContext = context;
    await this.sendText(message);
  }

  /** Forget paginated owner content before enqueueing the session reset card. */
  async resetSession(): Promise<void> {
    // Invalidate writes already waiting on BLE, retry backoff, or the queue
    // before queuing the public reset card.
    this.sessionGeneration++;
    // An in-flight write may have reached the display after our last ack.
    this.appliedContext = null;
    this.pages = [];
    this.currentPage = 0;
    this.viewContext = '';
    await this.sendText('Session changed');
  }

  /**
   * Display streamed text on the glasses in real-time as chunks arrive.
   * Updates the display at most every STREAMING_THROTTLE_MS milliseconds to
   * avoid overwhelming the BLE layer with per-chunk updates, which would
   * cause flickering and unnecessary battery drain. A final update is always
   * sent after the stream ends to ensure the display shows complete content.
   */
  async displayStreaming(textStream: AsyncGenerator<string>): Promise<void> {
    const generation = this.sessionGeneration;
    this.viewContext = 'ANSWER';
    let accumulated = '';
    let lastSendTime = 0;

    for await (const chunk of textStream) {
      if (generation !== this.sessionGeneration) return;
      accumulated += chunk;

      const now = Date.now();
      if (now - lastSendTime >= STREAMING_THROTTLE_MS) {
        const lines = wordWrap(stripMarkdown(accumulated), CHARS_PER_LINE);
        const allPages = paginate(lines, LINES_PER_SCREEN);
        // Show the last page while streaming (auto-scroll to end)
        const lastPage = allPages[allPages.length - 1] ?? [];
        await this.sendText(lastPage.join('\n'));
        if (generation !== this.sessionGeneration) return;
        lastSendTime = now;
      }
    }

    // After streaming completes, build full paginated view and show first page
    if (generation !== this.sessionGeneration) return;
    const lines = wordWrap(stripMarkdown(accumulated), CHARS_PER_LINE);
    this.pages = paginate(lines, LINES_PER_SCREEN);
    this.currentPage = 0;
    await this.showCurrentPage();
  }

  /**
   * Display a permission-prompt card on the HUD. Layout (5 lines, monospace):
   *
   *   ACTION REQUEST: <tool>          ← header (truncated to width)
   *   <summary line 1>                ← word-wrapped summary
   *   <summary line 2>
   *
   *   2×tap: <approve label> · tap: <deny>
   *
   * The card replaces any in-flight streaming display. While this card is
   * up, the caller is expected to intercept ring gestures and route them
   * to {@link ApiAdapter.approvePrompt} instead of paging.
   */
  async displayPromptCard(card: {
    tool: string;
    summary: string;
    approveLabel?: string;
    denyLabel?: string;
  }): Promise<void> {
    const lines = formatPromptCard(card).split('\n');
    // Clear paginated state so a stray tap after dismissal does not page.
    this.pages = [lines];
    this.currentPage = 0;
    this.viewContext = 'ACTION / REVIEW';
    await this.sendText(lines.join('\n'));
  }

  /**
   * Display a static text string (non-streaming).
   * Basic Markdown formatting is stripped before rendering.
   */
  async displayText(text: string, context = 'ANSWER'): Promise<void> {
    this.viewContext = context;
    const plain = stripMarkdown(text);
    const lines = wordWrap(plain, CHARS_PER_LINE);
    const pages = paginate(lines, LINES_PER_SCREEN);
    // Swipes must not queue private pages until the first write succeeds.
    // A reset or newer card replaces this empty array while we await the SDK.
    const generation = this.sessionGeneration;
    const pending: string[][] = [];
    this.pages = pending;
    this.currentPage = 0;
    await this.showCurrentPage(pages);
    if (generation === this.sessionGeneration && this.pages === pending) this.pages = pages;
  }

  /** Advance to the next page (ring tap right). */
  async nextPage(): Promise<void> {
    if (this.currentPage < this.pages.length - 1) {
      this.currentPage++;
      await this.showCurrentPage();
    }
  }

  /** Go back to the previous page (ring tap left). */
  async prevPage(): Promise<void> {
    if (this.currentPage > 0) {
      this.currentPage--;
      await this.showCurrentPage();
    }
  }

  get pageCount(): number {
    return this.pages.length;
  }

  get pageIndex(): number {
    return this.currentPage;
  }

  private async showCurrentPage(pages = this.pages): Promise<void> {
    const page = pages[this.currentPage];
    if (!page) return;

    const context = pages.length > 1
      ? `${this.viewContext}    ${this.currentPage + 1}/${pages.length}`
      : this.viewContext;
    await this.sendText(page.join('\n'), context);
  }

  /**
   * Send `text` to the display, retrying the whole
   * textContainerUpgrade→rebuildPageContainer fallback sequence a couple of
   * times with a short backoff before giving up — a single dropped BLE
   * packet shouldn't blank the HUD for the rest of the turn.
   */
  private async sendText(text: string, context = this.viewContext): Promise<void> {
    const generation = this.sessionGeneration;
    this.readySuperseded = true;
    return this.enqueue(() => this.sendTextNow(text, context, generation));
  }

  private enqueue<T>(write: () => Promise<T>): Promise<T> {
    const pending = this.sendQueue.then(write);
    this.sendQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  /** Serialize BLE writes so an older answer cannot overwrite a session reset. */
  private async sendTextNow(text: string, context: string, generation: number): Promise<void> {
    if (generation !== this.sessionGeneration) return;
    if (!this.initialized) {
      // A failed startup can recover via a complete text page rebuild.
      await this.init().catch(() => false);
      if (generation !== this.sessionGeneration) return;
    }

    let lastError: unknown;
    for (let attempt = 0; attempt < SEND_MAX_ATTEMPTS; attempt++) {
      if (generation !== this.sessionGeneration) return;
      if (attempt > 0) await sleep(SEND_RETRY_BACKOFF_MS);
      if (generation !== this.sessionGeneration) return;
      try {
        const sent = await this.trySend(text, context, generation);
        if (generation !== this.sessionGeneration) return;
        if (sent) return;
        lastError = new Error(
          'GlassesRenderer: both textContainerUpgrade and rebuildPageContainer failed'
        );
      } catch (e) {
        if (generation !== this.sessionGeneration) return;
        lastError = e;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('GlassesRenderer: sendText failed after retries');
  }

  /** One attempt: lightweight update, falling back to a full rebuild. */
  private async trySend(text: string, context: string, generation: number): Promise<boolean> {
    if (generation !== this.sessionGeneration) return false;
    if (!this.initialized || this.onReadyPage) return this.rebuild(text, context, generation);
    if (this.appliedContext !== context) {
      if (generation !== this.sessionGeneration) return false;
      const contextOk = await this.bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: CONTEXT_CONTAINER_ID,
          containerName: 'context',
          content: context,
        })
      );
      if (generation !== this.sessionGeneration) return false;
      if (!contextOk) return this.rebuild(text, context, generation);
      this.appliedContext = context;
    }

    if (generation !== this.sessionGeneration) return false;
    const ok = await this.bridge.textContainerUpgrade(
      new TextContainerUpgrade({
        containerID: TEXT_CONTAINER_ID,
        containerName: 'main',
        content: text,
      })
    );
    if (generation !== this.sessionGeneration) return false;
    if (ok) return true;

    return this.rebuild(text, context, generation);
  }

  private async rebuild(text: string, context: string, generation: number): Promise<boolean> {
    if (generation !== this.sessionGeneration) return false;
    const container = new RebuildPageContainer({
      containerTotalNum: 2,
      textObject: pageText(text, context),
      // Omitting menuObject from a rebuild clears every custom action item.
      menuObject: createCompanionMenu(),
    });
    if (generation !== this.sessionGeneration) return false;
    const ok = await this.bridge.rebuildPageContainer(container);
    if (generation !== this.sessionGeneration) return false;
    if (ok) {
      this.onReadyPage = false;
      this.initialized = true;
      this.appliedContext = context;
    }
    return ok;
  }
}

/** The exact prompt text shown on the glasses and in the phone preview. */
export function formatPromptCard(card: {
  tool: string;
  summary: string;
  approveLabel?: string;
  denyLabel?: string;
}): string {
  const approveLabel = card.approveLabel ?? 'Approve';
  const denyLabel = card.denyLabel ?? 'Deny';
  // The simulator's LVGL font omits U+26A0, so spell out the warning.
  const header = truncate(`ACTION REQUEST: ${card.tool}`, CHARS_PER_LINE);
  const summaryLines = wordWrap(stripMarkdown(card.summary), CHARS_PER_LINE);
  const summaryBudget = Math.max(1, LINES_PER_SCREEN - 3);
  const visible = summaryLines.slice(0, summaryBudget);
  if (summaryLines.length > summaryBudget && visible.length > 0) {
    visible[visible.length - 1] = truncate(`${visible[visible.length - 1]} …`, CHARS_PER_LINE);
  }
  // A stray single tap only denies; the deliberate double-tap approves.
  const footer = truncate(`2×tap: ${approveLabel} · tap: ${denyLabel}`, CHARS_PER_LINE);
  return [header, '', ...visible, footer].slice(0, LINES_PER_SCREEN).join('\n');
}

/**
 * Strip basic Markdown formatting so the plain-text G2 display renders cleanly.
 *
 * Handles:
 *  - ATX headers: `## Heading` → `Heading`
 *  - Bold: `**text**` or `__text__` → `text`
 *  - Italic: `*text*` or `_text_` → `text`
 *  - Inline code: `` `code` `` → `code`
 *  - Unordered list markers: `- item` or `* item` → `• item`
 *  - Ordered list markers: `1. item` → `item`
 *  - Horizontal rules: `---`, `***`, `___` → (empty line)
 *  - Blockquotes: `> text` → `text`
 */
export function stripMarkdown(text: string): string {
  return text
    // ATX headers (## Title) — strip leading # characters
    .replace(/^#{1,6}\s+/gm, '')
    // Bold + italic: ***text*** or ___text___
    .replace(/\*{3}([^*]+?)\*{3}/g, '$1')
    .replace(/_{3}([^_]+?)_{3}/g, '$1')
    // Bold: **text** or __text__
    .replace(/\*{2}([^*]+?)\*{2}/g, '$1')
    .replace(/_{2}([^_]+?)_{2}/g, '$1')
    // Italic: *text* or _text_ (not part of ** or __)
    .replace(/(^|[^*])\*(?!\*)([^*]+?)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^_])_(?!_)([^_]+?)_(?!_)/g, '$1$2')
    // Inline code: `code`
    .replace(/`([^`]+)`/g, '$1')
    // Horizontal rules (--- / *** / ___)
    .replace(/^(\s*[-*_]){3,}\s*$/gm, '')
    // Blockquotes: > text
    .replace(/^>\s?/gm, '')
    // Unordered list markers (- or *) → bullet
    .replace(/^[\s]*[-*]\s+/gm, '• ')
    // Ordered list markers (1. 2. etc.) → strip number
    .replace(/^\s*\d+\.\s+/gm, '')
    // Collapse multiple consecutive blank lines into one
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Word-wrap text to fit within the specified character width.
 * Breaks on word boundaries; long words are hard-wrapped.
 */
export function wordWrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];

  for (const paragraph of text.split('\n')) {
    if (paragraph.length === 0) {
      lines.push('');
      continue;
    }

    const words = paragraph.split(' ');
    let current = '';

    for (const word of words) {
      if (word.length === 0) continue;

      // Hard-wrap words longer than maxChars
      if (word.length > maxChars) {
        if (current.length > 0) {
          lines.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        continue;
      }

      const candidate = current.length === 0 ? word : `${current} ${word}`;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current.length > 0) lines.push(current);
        current = word;
      }
    }

    if (current.length > 0) lines.push(current);
  }

  return lines;
}

/**
 * Truncate to fit within `maxChars`, appending an ellipsis when clipped.
 */
export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return text.slice(0, maxChars);
  return `${text.slice(0, maxChars - 1)}…`;
}

/**
 * Split an array of lines into screens of `linesPerScreen` lines each.
 */
export function paginate(
  lines: string[],
  linesPerScreen: number
): string[][] {
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += linesPerScreen) {
    pages.push(lines.slice(i, i + linesPerScreen));
  }
  return pages.length > 0 ? pages : [['']];
}
