import { decode, encode, rollDay, type Routine } from '../routines/state.ts';
import type { Health, Note, Summary, Target, Thread } from './api.ts';
import type { Frame } from './device.ts';
const key = 'ci.glasses.beta.checklist.1';
export function load() {
  try {
    return decode(localStorage.getItem(key));
  } catch {
    return decode(null);
  }
}
export function persist(list: Routine) {
  try {
    localStorage.setItem(key, encode(list));
    return true;
  } catch {
    return false;
  }
}
export class View {
  list = load();
  page = 'today';
  health?: Health;
  paired = false;
  code = '';
  expiresAt = 0;
  target?: Target;
  chats: Summary[] = [];
  thread?: Thread;
  review = '';
  draft = '';
  kind = 'Models';
  filter = 'All';
  search = '';
  query = '';
  notes: Note[] = [];
  note?: Note;
  excerpt = '';
  pin?: Note;
  steps: string[] = [];
  validUntil = 0;
  step = 0;
  browse = -1;
  reviewing = false;
  cue?: Frame;
  busy = '';
  recording?: 'phone' | 'glasses';
  micReady = false;
  attached = false;
  get done() {
    return this.list.items.filter((x) => x.done).length;
  }
  get complete() {
    return this.done === this.list.items.length;
  }
  get walking() {
    return this.steps.length > 0 && this.validUntil > Date.now();
  }
  get speech() {
    return this.health?.speechLabel || 'Hub speech';
  }
  get destination() {
    return this.target?.label || 'Choose a chat';
  }
  get voice() {
    return !!(this.health?.speech && this.paired && this.target);
  }
  tick() {
    const fresh = rollDay(this.list);
    if (fresh === this.list) return false;
    this.list = fresh;
    this.reviewing = false;
    persist(fresh);
    return true;
  }
  frame(): Frame {
    const paired = this.paired;
    if (this.recording)
      return {
        paired,
        art: 'orbit',
        lines: [
          this.speech,
          this.micReady ? 'Listening on ' + (this.recording === 'phone' ? 'phone' : 'G2') : 'Opening mic',
          this.destination,
        ],
      };
    if (this.cue) return { ...this.cue, paired };
    if (this.review)
      return { paired, art: '?', lines: [this.destination, 'Review on phone', 'Nothing sent'] };
    const thread = this.chats[this.browse];
    if (thread)
      return {
        paired,
        art: this.browse + 1 + '/' + this.chats.length,
        lines: [
          thread.targetLabel,
          thread.status === 'active' ? 'Running' : thread.status === 'error' ? 'Check phone' : 'Ready',
          new Date(thread.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) +
            '   Tap to resume',
        ],
      };
    if (this.walking)
      return {
        paired,
        art: '>',
        lines: ['From phone', this.steps[this.step], 'Step ' + (this.step + 1) + ' of ' + this.steps.length],
      };
    const selected = this.list.items[this.list.selected];
    return {
      paired,
      art: 'ridge',
      lines: [
        'Heading out',
        this.complete && !this.reviewing ? 'All set' : selected.label,
        this.done +
          ' / ' +
          this.list.items.length +
          (this.reviewing || !this.complete
            ? selected.done
              ? '   Tap to undo'
              : '   Tap to check'
            : '   Tap to review'),
      ],
    };
  }
}
