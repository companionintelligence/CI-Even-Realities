import type { ConversationSummary, HubConversation, HubTarget } from '../ai/HubDirectory.ts';
import { isCompanionModel, sameTarget, targetLabel } from '../companion/Conversations.ts';

type Actions = {
  start: (target: HubTarget) => void;
  open: (row: ConversationSummary) => void;
  refresh: () => void;
  settings: () => void;
  guide: () => void;
  ask: () => void;
};

function node<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
}

const paths = {
  plus: 'M12 4v16M4 12h16',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
  back: 'M19 12H5l7-7M5 12l7 7',
  down: 'm6 9 6 6 6-6',
  next: 'm9 6 6 6-6 6',
  chat: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM8 9h8M8 13h4',
  agent: 'm8 6-6 6 6 6m8-12 6 6-6 6M14 3l-4 18',
  model: 'M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  hermes: 'M3 5h18l-3 4H8l-3 10H2l3-11M9 12h7l-3 4H8',
  openclaw: 'M7 4 4 8l4 4 2-3V4M17 4l3 4-4 4-2-3V4M8 12l1 5 3 3 3-3 1-5M12 13v6',
  opencode: 'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4',
  active: 'M4 10v4m4-8v12m4-15v18m4-14v10m4-7v4',
  check: 'M4 12l5 5L20 6',
};
function icon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
function action(cls: string, label: string, run: () => void, glyph?: keyof typeof paths) {
  const button = node('button', cls);
  button.type = 'button';
  if (glyph) {
    button.append(icon(glyph));
    button.setAttribute('aria-label', label);
    button.title = label;
  } else button.textContent = label;
  button.onclick = run;
  return button;
}

const modelRoute = (target: HubTarget) => ['local-llm', 'openai'].includes(target.kind);
function routeName(t: HubTarget) {
  if (modelRoute(t) && isCompanionModel(t.model)) return targetLabel(t);
  return t.label || targetLabel(t);
}

/** Display aliases do not grant permission to resume a different route. */
function pickerKey(target: HubTarget): string {
  const model = modelRoute(target) && isCompanionModel(target.model) ? 'ci-companion' : target.model;
  return target.kind + '/' + model;
}

function stamp(time: number) {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export class ConversationView {
  readonly el = node('section', 'inbox');
  private list = node('div', 'inbox__list');
  private notice = node('div', 'inbox__notice');
  private main = node('div', 'inbox__main');
  private search = node('input', 'inbox__search');
  private heading = node('h1', 'inbox__title', 'Conversations');
  private header = node('header', 'inbox__header');
  private back = action('inbox__icon', 'All conversations', () => this.show(), 'back');
  private newButton = action('inbox__icon inbox__new', 'New conversation', () => this.showPicker(), 'plus');
  private targets: HubTarget[] = [];
  private threads: ConversationSummary[] = [];
  private selected: HubTarget;
  private currentId = '';
  private mode: 'chats' | 'picker' | 'detail' = 'chats';
  private navigationVersion = 0;
  private preview?: HubConversation;
  private filter: 'All' | 'Agents' | 'Models' = 'All';
  private status = '';
  private setup = false;

  constructor(container: HTMLElement, target: HubTarget, private actions: Actions) {
    this.selected = target;
    this.header.append(this.back, this.heading,
      action('inbox__icon', 'Refresh Hub', actions.refresh, 'refresh'), this.newButton);
    this.search.type = 'search';
    this.search.autocomplete = 'off';
    this.search.addEventListener('input', () => this.renderList());
    this.notice.setAttribute('role', 'status');
    this.el.append(this.header, this.main, this.notice, this.search, this.list);
    container.append(this.el);
    this.show();
  }
  get navigation(): number { return this.navigationVersion; }
  get viewing(): string | undefined { return this.visible && this.mode === 'detail' ? this.preview?.id : undefined; }
  get visible(): boolean { return !this.el.hidden; }

  hide(): void {
    this.navigationVersion++;
    this.el.hidden = true;
  }
  show(): void { this.navigate('chats'); }
  showPicker(): void { this.navigate('picker'); }
  showDetail(thread: HubConversation): void {
    this.preview = thread;
    this.navigate('detail');
  }
  refreshDetail(thread: HubConversation): void {
    if (this.viewing !== thread.id || !this.preview || !sameTarget(this.preview, thread) ||
        this.preview.useMemory !== thread.useMemory) return;
    const top = this.el.scrollTop;
    const listTop = this.list.scrollTop;
    this.preview = thread;
    this.renderDetail(thread);
    this.el.scrollTop = top;
    this.list.scrollTop = listTop;
  }
  private navigate(mode: 'chats' | 'picker' | 'detail'): void {
    this.navigationVersion++;
    this.mode = mode;
    if (mode !== 'detail') this.preview = undefined;
    this.el.hidden = false;
    this.search.value = '';
    this.filter = 'All';
    this.el.scrollTop = 0;
    this.list.scrollTop = 0;
    this.render();
  }
  update(target: HubTarget, id: string, rows: ConversationSummary[], targets: HubTarget[]): void {
    this.selected = target;
    this.currentId = id;
    this.threads = rows;
    const distinct = new Map<string, HubTarget>();
    for (const row of targets) {
      const key = pickerKey(row);
      if (!distinct.has(key) || sameTarget(row, target)) distinct.set(key, row);
    }
    this.targets = [...distinct.values()];
    if (this.mode !== 'detail') this.render();
  }
  announce(text: string, setup = false): void {
    this.status = text;
    this.setup = setup;
    this.renderStatus();
  }
  clear(target: HubTarget): void {
    this.navigationVersion++;
    this.mode = 'chats';
    this.preview = undefined;
    this.search.value = '';
    this.announce('');
    this.update(target, '', [], []);
  }
  private renderStatus(): void {
    this.notice.hidden = !this.status;
    this.notice.textContent = this.status + (this.setup ? ' ' : '');
    if (this.setup) this.notice.append(action('inbox__link', 'Settings', this.actions.settings));
  }
  private render(): void {
    const picking = this.mode === 'picker';
    const detail = this.mode === 'detail';
    this.back.hidden = this.mode === 'chats';
    this.newButton.hidden = picking;
    this.heading.textContent = picking ? 'New chat' : detail ? 'Conversation' : 'Conversations';
    this.main.replaceChildren();
    if (this.mode === 'chats') {
      const route = action('inbox__route', 'Choose an agent or model', () => this.showPicker());
      // Draw the Companion orbit with linework that remains crisp at small sizes.
      const orbit = node('span', 'inbox__orbit');
      orbit.setAttribute('aria-hidden', 'true');
      orbit.append(node('i', ''), node('i', ''), node('i', ''));
      const text = node('span', 'inbox__copy');
      text.append(node('small', '', 'Ask on G2'), node('strong', '', routeName(this.selected)));
      route.replaceChildren(orbit, text, icon('down'));
      const ask = action('inbox__ask', 'Ask', this.actions.ask);
      this.main.append(route, ask);
    } else if (picking) {
      for (const label of ['All', 'Agents', 'Models'] as const) {
        const button = action('inbox__filter', label, () => {
          this.filter = label;
          for (const item of this.main.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
          this.renderList();
        });
        button.setAttribute('aria-pressed', String(label === this.filter));
        this.main.append(button);
      }
    }
    this.el.dataset.mode = this.mode;
    this.search.hidden = detail || (!picking && this.threads.length < 4 && !this.search.value);
    this.search.placeholder = picking ? 'Find an agent or model' : 'Find a conversation';
    this.search.setAttribute('aria-label', this.search.placeholder);
    this.renderStatus();
    this.renderList();
  }
  private renderDetail(thread: HubConversation): void {
    let index = 0;
    const line = (tag: 'h2' | 'p' | 'div', cls: string, text: string) => {
      const existing = this.list.children.item(index++);
      if (!existing) this.list.append(node(tag, cls, text));
      else if (existing.className !== cls) existing.replaceWith(node(tag, cls, text));
      else if (existing.textContent !== text) existing.textContent = text;
    };
    line('h2', 'inbox__detail-title', thread.title);
    line('p', 'inbox__meta', targetLabel(thread) + (thread.useMemory ? ' · Memory on' : ''));
    for (const m of thread.messages) line('div', 'message message--' + m.role, m.content);
    if (thread.status === 'active') line('p', 'inbox__meta', 'Reply in progress…');
    else {
      const existing = this.list.children.item(index++);
      if (!existing?.classList.contains('inbox__resume')) {
        const resume = action('inbox__resume', 'Continue chat', () => {
          if (this.preview && this.visible) this.actions.open(this.preview);
        });
        if (existing) existing.replaceWith(resume);
        else this.list.append(resume);
      }
    }
    while (this.list.childElementCount > index) this.list.lastElementChild?.remove();
  }
  private renderList(): void {
    this.list.replaceChildren();
    const query = this.search.value.trim().toLocaleLowerCase();
    const matches = (s: string) => s.toLocaleLowerCase().includes(query);
    if (this.mode === 'detail' && this.preview) {
      this.renderDetail(this.preview);
      return;
    }
    if (this.mode === 'picker') {
      for (const group of ['Agents', 'Models'] as const) {
        if (this.filter !== 'All' && this.filter !== group) continue;
        const rows = this.targets.filter(t => modelRoute(t) === (group === 'Models') &&
          matches([t.label, t.model, t.kind].join(' ')));
        if (!rows.length) continue;
        this.list.append(node('h2', 'inbox__group', group));
        for (const t of rows) {
          const row = action('inbox__row', routeName(t), () => this.actions.start(t));
          const label = node('span', 'inbox__copy');
          label.append(node('strong', '', routeName(t)));
          if (modelRoute(t) && t.model !== routeName(t)) label.append(node('small', '', t.model));
          const selected = pickerKey(t) === pickerKey(this.selected);
          const glyph = t.kind === 'hermes' || t.kind === 'opencode' || t.kind === 'openclaw'
            ? t.kind : modelRoute(t) ? 'model' : 'agent';
          row.replaceChildren(icon(glyph), label, icon(selected ? 'check' : 'plus'));
          if (selected) row.setAttribute('aria-current', 'true');
          this.list.append(row);
        }
      }
      if (!this.list.childElementCount) this.list.append(node('p', 'inbox__empty', query
        ? 'No matches. Try another name.' : this.filter === 'Agents'
        ? 'No agents listed. Connect a gateway on your Hub and refresh.' : 'No matches in this Hub directory.'));
    } else {
      const rows = this.threads.filter(t => matches([t.title, t.model, targetLabel(t)].join(' ')));
      for (const thread of rows) {
        const row = action('inbox__row', thread.title, () => this.actions.open(thread));
        row.dataset.status = thread.status;
        if (thread.id === this.currentId) row.setAttribute('aria-current', 'true');
        const copy = node('span', 'inbox__copy');
        const status = thread.status === 'active' ? ' · Replying' : thread.status === 'error' ? ' · Interrupted' : '';
        copy.append(node('strong', '', thread.title), node('small', '',
          targetLabel(thread) + (thread.useMemory ? ' · Memory on' : '') + status));
        row.replaceChildren(icon(thread.status === 'active' ? 'active' : 'chat'), copy, node('time', '', stamp(thread.updatedAt)), icon('next'));
        this.list.append(row);
      }
      if (!rows.length) this.list.append(node('p', 'inbox__empty',
        query ? 'No matching conversations.' : 'Hold the G2 touchbar to ask, or type on your phone.'));
      this.list.append(action('inbox__link inbox__guide', 'G2 guide & Even Terminal', this.actions.guide));
    }
  }
}
