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
): { card: HTMLElement; state: HTMLElement; description: HTMLElement } {
  const card = element('article', `home-moment${accent ? ' home-moment--accent' : ''}`);
  const top = element('div', 'home-moment__top');
  top.append(element('span', 'home-moment__number', number));
  const stateEl = element('span', 'home-moment__state', state);
  top.append(stateEl);
  card.append(top);
  card.append(element('h2', 'home-moment__title', title));
  const descriptionEl = element('p', 'home-moment__description', description);
  card.append(descriptionEl);
  return { card, state: stateEl, description: descriptionEl };
}

export class HomeView {
  private el: HTMLElement;
  private bridgeState: HTMLElement;
  private askState: HTMLElement;
  private askDescription: HTMLElement;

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
      'Ask aloud from your phone or G2. Short answers appear on the glasses when paired.'));

    const actions = element('div', 'home-hero__actions');
    const ask = element('button', 'home-hero__primary', 'Ask a question  ↗');
    ask.type = 'button';
    ask.addEventListener('click', openAsk);
    const settings = element('button', 'home-hero__secondary', 'Set up Ask');
    settings.type = 'button';
    settings.addEventListener('click', openSettings);
    actions.append(ask, settings);
    hero.append(actions);
    this.el.append(hero);

    const sectionHead = element('div', 'home-section-head');
    sectionHead.append(element('span', '', 'EXPLORE'));
    sectionHead.append(element('span', '', 'NOW + NEXT'));
    this.el.append(sectionHead);

    const grid = element('div', 'home-moments');
    const today = moment('01', 'Today', 'PLANNED',
      'A daily view of your next step is planned here.');

    const askCard = moment('02', 'Ask', 'CHECK CONNECTION',
      'Connect an AI service in Settings, then ask from your phone or G2.', true);
    this.askState = askCard.state;
    this.askDescription = askCard.description;

    const place = moment('03', 'Place + Go', 'PHONE APP',
      'Companion Scan is a separate phone app. Place recall and Compass on G2 are planned.');
    const agents = moment('04', 'Agents', 'SEPARATE APP',
      'Even Terminal runs separately. Companion controls for coding agents are planned.');

    grid.append(today.card, askCard.card, place.card, agents.card);
    this.el.append(grid);
    container.append(this.el);
  }

  setBridgeReady(ready: boolean): void {
    this.bridgeState.textContent = ready ? 'IN EVEN APP' : 'OPEN IN EVEN APP';
    this.bridgeState.classList.toggle('home-hero__bridge--ready', ready);
  }

  updateCapabilities(model: HomeCapabilities): void {
    const responded = model.ask !== 'unverified';
    // A capability or OPTIONS probe only proves a service responded, not a
    // completed voice turn, Memory recall, or a paired glasses display.
    this.askState.textContent = responded ? 'SERVICE RESPONDED' : 'CHECK CONNECTION';
    this.askDescription.textContent = responded
      ? 'The service responded. Try a short question to check voice and G2 display.'
      : 'Connect an AI service in Settings, then ask from your phone or G2.';
  }

  show(): void { this.el.style.display = 'flex'; }
  hide(): void { this.el.style.display = 'none'; }
}
