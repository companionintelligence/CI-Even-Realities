/** The phone front door for the G2 Companion experience. */
import type { HomeCapabilities } from '../companion/HomeCapabilities.ts';

type OpenView = () => void;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  content?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (content) node.textContent = content;
  return node;
}

function moment(
  number: string,
  title: string,
  state: string,
  description: string,
  accent = false
): { card: HTMLElement; state: HTMLElement } {
  const card = element('article', `home-moment${accent ? ' home-moment--accent' : ''}`);
  const top = element('div', 'home-moment__top');
  top.append(element('span', 'home-moment__number', number));
  const stateEl = element('span', 'home-moment__state', state);
  top.append(stateEl);
  card.append(top);
  card.append(element('h2', 'home-moment__title', title));
  card.append(element('p', 'home-moment__description', description));
  return { card, state: stateEl };
}

export class HomeView {
  private el: HTMLElement;
  private bridgeState: HTMLElement;
  private askState: HTMLElement;
  private memoryState: HTMLElement;

  constructor(container: HTMLElement, openAsk: OpenView, openSettings: OpenView) {
    this.el = element('div', 'home-view');

    const hero = element('section', 'home-hero');
    const top = element('div', 'home-hero__top');
    top.append(element('span', 'home-hero__eyebrow', 'COMPANION / G2'));
    this.bridgeState = element('span', 'home-hero__bridge', 'OPEN IN EVEN APP');
    top.append(this.bridgeState);
    hero.append(top);

    const mark = element('div', 'home-hero__mark');
    const icon = element('img', 'home-hero__icon');
    icon.src = '/icon.png';
    icon.alt = '';
    mark.append(icon);
    hero.append(mark);

    hero.append(element('h1', 'home-hero__title', 'Your day, in sight.'));
    hero.append(element('p', 'home-hero__description',
      'Use Ask with a connected backend. Today, Place + Go and agent continuity are in progress.'));

    const actions = element('div', 'home-hero__actions');
    const ask = element('button', 'home-hero__primary', 'Open Ask  ↗');
    ask.type = 'button';
    ask.addEventListener('click', openAsk);
    const settings = element('button', 'home-hero__secondary', 'Set up connection');
    settings.type = 'button';
    settings.addEventListener('click', openSettings);
    actions.append(ask, settings);
    hero.append(actions);
    this.el.append(hero);

    const sectionHead = element('div', 'home-section-head');
    sectionHead.append(element('span', '', 'YOUR COMPANION'));
    sectionHead.append(element('span', '', 'FOUR MOMENTS'));
    this.el.append(sectionHead);

    const grid = element('div', 'home-moments');
    const today = moment('01', 'Today', 'WIDGET PLANNED',
      'One next action at a glance. Account-bound Portal and Memory data still need a Widget.');
    this.memoryState = element('div', 'home-moment__detail', 'MEMORY ROUTE UNVERIFIED');
    today.card.append(this.memoryState);

    const askCard = moment('02', 'Ask', 'ROUTE UNVERIFIED',
      'Voice questions use the configured backend. Test the connection and both microphones before a live demo.', true);
    this.askState = askCard.state;

    const place = moment('03', 'Place + Go', 'PHONE HANDOFF',
      'Capture in Scan on your phone. Place recall and Compass guidance on this HUD are in development.');
    const agents = moment('04', 'Agents', 'NATIVE MODE',
      'Pair Even Terminal separately for live coding. Companion agent status on this HUD is in development.');

    grid.append(today.card, askCard.card, place.card, agents.card);
    this.el.append(grid);
    container.append(this.el);
  }

  setBridgeReady(ready: boolean): void {
    this.bridgeState.textContent = ready ? 'EVEN APP BRIDGE' : 'OPEN IN EVEN APP';
    this.bridgeState.classList.toggle('home-hero__bridge--ready', ready);
  }

  updateCapabilities(model: HomeCapabilities): void {
    this.askState.textContent = model.ask === 'route-verified'
      ? 'HUB ROUTE VERIFIED'
      : model.ask === 'backend-reachable'
        ? 'ENDPOINT RESPONDED'
        : 'ROUTE UNVERIFIED';
    this.memoryState.textContent = model.memory === 'route-advertised'
      ? 'MEMORY ROUTE ADVERTISED'
      : model.memory === 'not-advertised'
        ? 'MEMORY ROUTE NOT ADVERTISED'
        : 'MEMORY ROUTE UNVERIFIED';
  }

  show(): void { this.el.style.display = 'flex'; }
  hide(): void { this.el.style.display = 'none'; }
}
