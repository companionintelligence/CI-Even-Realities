import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HubConversation, HubTarget } from '../../ai/HubDirectory.ts';
import { ConversationView } from '../ConversationView.ts';

const local: HubTarget = { kind: 'local-llm', model: 'ci-companion', label: 'ci-companion' };
const latest: HubTarget = { ...local, model: 'ci-companion:latest', label: 'ci-companion:latest' };
const plan: HubTarget = { kind: 'opencode', model: 'opencode/plan', label: 'OpenCode · Plan' };
const thread: HubConversation = {
  id: 'first', kind: local.kind, model: local.model, title: 'Travel plans', updatedAt: 10,
  useMemory: false, status: 'active', messages: [{ role: 'user', content: 'Where?', timestamp: 10 }],
};
const completed: HubConversation = {
  ...thread, updatedAt: 20, status: 'complete',
  messages: [...thread.messages, { role: 'assistant', content: 'Paris', timestamp: 20 }],
};

function setup() {
  const actions = { start: vi.fn(), open: vi.fn(), refresh: vi.fn(), settings: vi.fn(), guide: vi.fn(), ask: vi.fn() };
  const view = new ConversationView(document.body, local, actions);
  view.update(local, thread.id, [thread], [latest, local, plan, { ...plan }]);
  const rows = () => [...view.el.querySelectorAll<HTMLButtonElement>('.inbox__row')];
  const click = (selector: string) => {
    const button = view.el.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error('Missing control ' + selector);
    button.click();
  };
  return { actions, view, rows, click };
}

afterEach(() => document.body.replaceChildren());

describe('ConversationView', () => {
  it('navigates, searches and filters distinct routes, retaining the exact selected model', () => {
    const { view, actions, click, rows } = setup();
    const start = view.navigation;
    click('.inbox__new');
    expect(view.navigation).toBe(start + 1);
    expect(rows()).toHaveLength(2);
    expect(rows()[1].getAttribute('aria-current')).toBe('true');
    expect(rows()[1].textContent).toContain('Companion');
    rows()[1].click();
    expect(actions.start).toHaveBeenCalledWith(local);
    const filters = view.el.querySelectorAll<HTMLButtonElement>('.inbox__filter');
    filters[1].click();
    expect(rows()).toHaveLength(1);
    rows()[0].click();
    expect(actions.start).toHaveBeenLastCalledWith(plan);
    filters[2].click();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Companion');
    filters[0].click();
    const input = view.el.querySelector('input');
    if (!input) throw new Error('Missing search field');
    input.value = 'PLAN';
    input.dispatchEvent(new Event('input'));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('OpenCode');
    click('[aria-label="All conversations"]');
    expect(view.navigation).toBe(start + 2);
    expect(input.value).toBe('');
    rows()[0].click();
    expect(actions.open).toHaveBeenCalledWith(thread);
  });

  it('updates only the same visible detail in place without changing navigation or scroll', () => {
    const { view, actions, click } = setup();
    view.showDetail(thread);
    const opened = view.navigation;
    const firstMessage = view.el.querySelector('.message');
    const list = view.el.querySelector<HTMLElement>('.inbox__list');
    if (!list) throw new Error('Missing conversation list');
    view.el.scrollTop = 100;
    list.scrollTop = 45;
    view.refreshDetail({ ...completed, id: 'other' });
    view.refreshDetail({ ...completed, kind: 'hermes' });
    view.refreshDetail({ ...completed, useMemory: true });
    expect(list.textContent).not.toContain('Paris');
    view.refreshDetail(completed);
    view.update(local, thread.id, [completed], [local]);
    expect(view.navigation).toBe(opened);
    expect(view.el.scrollTop).toBe(100);
    expect(list.scrollTop).toBe(45);
    expect(view.el.querySelector('.message')).toBe(firstMessage);
    expect(list.textContent).toContain('Paris');
    expect(list.textContent).not.toContain('Reply in progress');
    click('.inbox__resume');
    expect(actions.open).toHaveBeenCalledWith(completed);
  });

  it('invalidates old reads on hide, clear, back and picker without reopening private content', () => {
    const { view, click } = setup();
    view.showDetail(thread);
    const opened = view.navigation;
    view.hide();
    expect(view.navigation).toBe(opened + 1);
    expect(view.viewing).toBeUndefined();
    view.refreshDetail(completed);
    expect(view.visible).toBe(false);
    expect(view.el.textContent).not.toContain('Paris');
    view.clear(plan);
    expect(view.navigation).toBe(opened + 2);
    expect(view.visible).toBe(false);
    expect(view.el.textContent).not.toContain('Travel plans');
    view.showDetail(thread);
    click('[aria-label="All conversations"]');
    view.refreshDetail(completed);
    expect(view.el.textContent).not.toContain('Paris');
    view.showPicker();
    view.refreshDetail(completed);
    expect(view.el.dataset.mode).toBe('picker');
    expect(view.el.textContent).not.toContain('Paris');
  });

  it('renders remote titles as text and opens controls without changing the selected agent', () => {
    const { view, actions, click } = setup();
    view.update(local, thread.id, [{ ...thread, title: '<img src=x>' }], [local]);
    expect(view.el.querySelector('img')).toBeNull();
    expect(view.el.textContent).toContain('<img src=x>');
    click('.inbox__ask');
    click('.inbox__guide');
    click('[aria-label="Refresh Hub"]');
    view.announce('Sign in', true);
    click('.inbox__notice button');
    for (const action of [actions.ask, actions.guide, actions.refresh, actions.settings]) expect(action).toHaveBeenCalledOnce();
    expect(actions.start).not.toHaveBeenCalled();
  });
});
