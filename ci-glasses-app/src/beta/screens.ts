import { host } from './api.ts';
import { btn, icon, cap, esc, info, short, panorama, back, flag, line, toggle } from './views.ts';
import type { View } from './state.ts';
declare const __VERSION__: string;
const gap = '<div class="gap"></div>';
const p = (s: string) => '<p class="space">' + esc(s) + '</p>';
const primary = (a: string, l: string) => btn(a, esc(l), 'primary');
const secondary = (a: string, l: string) => btn(a, esc(l), 'secondary');
const time = (t: number) =>
  new Date(t).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const plus = (a: string, label: string) => btn(a, icon('plus'), 'round', label);
const title = (t: string, a: string) =>
  '<div class="split header"><h2>' + esc(t) + '</h2>' + a + '</div>' + gap;
const prefix = (s: View) =>
  '<div class="split header"><div class="row">' +
  icon('glasses', 28) +
  '<b>G2 · Beta</b></div>' +
  btn('privacy', icon('lock', 15) + esc(s.paired ? host : 'Phone only') + icon('right', 13), 'lock') +
  '</div>';
const connect = () =>
  primary('pair', 'Pair a Hub') + p('Your daily list stays on this phone. Pair for voice, chats and Memory.');
function today(s: View) {
  const hero =
    '<div class="cover"><h2>' +
    (s.complete ? 'All set' : 'Heading out') +
    '</h2><p>' +
    s.done +
    ' of ' +
    s.list.items.length +
    ' packed</p>' +
    btn('edit', icon('edit', 18), '', 'Edit checklist') +
    panorama(s.list.items.length, s.done) +
    '</div>';
  const rows = s.list.items
    .map(({ label, done }, i) => {
      const now = i === s.list.selected && !s.complete && !s.walking;
      return btn(
        'check:' + i,
        icon(done ? 'done' : 'circle', 24) +
          '<span>' +
          esc(label) +
          '</span>' +
          (now ? '<i>' + (s.attached ? 'On G2' : 'Up next') + '</i>' : ''),
        'line step ' + (done ? 'done ' : '') + (now ? 'current' : ''),
      );
    })
    .join('');
  const route = s.walking
    ? line('go', 'go', s.steps[s.step], 'From phone · Step ' + (s.step + 1) + ' of ' + s.steps.length)
    : '';
  const ask = s.voice
    ? btn(
        'record',
        icon('mic', 24) +
          '<span>Hold to ask ' +
          esc(s.destination) +
          '<small>Phone mic → ' +
          esc(s.speech) +
          (s.target?.kind === 'agent' ? ' · Review first' : ' · Release to send') +
          '</small></span>',
        'ask',
      )
    : s.target
      ? line('thread', 'chats', 'Type a question', 'Speech unavailable')
      : primary('new', 'Choose a model or agent');
  return (
    prefix(s) +
    route +
    hero +
    rows +
    '<div class="block">' +
    (!s.paired
      ? connect()
      : ask +
        line(
          'new',
          s.target?.kind === 'agent' ? 'terminal' : 'model',
          s.destination,
          s.thread?.title || 'New conversation',
          flag('Switch'),
        ) +
        (s.walking ? '' : line('go', 'go', 'Walking cues', 'From your phone')) +
        (s.pin ? line('recallPin', 'pin', 'Recall pinned note', 'Show on G2 once') : '') +
        (s.review ? line('review', 'lock', 'Review on phone', s.destination) : '')) +
    '</div>'
  );
}
const statusNames = { active: 'Running', complete: 'Done', error: 'Error' };
export function matches(s: View) {
  const query = s.search.toLowerCase().trim();
  if (s.page === 'new')
    return (
      s.health?.targets
        .map((t, i) => ({ ...t, i }))
        .filter(
          (t) =>
            (t.kind === 'agent') === (s.kind === 'Agents') &&
            (t.label + ' ' + host + ' ' + t.id).toLowerCase().includes(query),
        )
        .map((t) =>
          line(
            'target:' + t.i,
            t.kind === 'agent' ? 'terminal' : 'model',
            t.label,
            host + (t.kind === 'agent' ? ' · Review before sending' : ' · Hub pool'),
          ),
        )
        .join('') || p('No matching destinations on this Hub.')
    );
  const review =
    s.review && ['All', 'Review'].includes(s.filter) && s.destination.toLowerCase().includes(query)
      ? line('review', 'lock', 'Pending message', s.destination, flag('Review'))
      : '';
  return (
    review +
      s.chats
        .map((c, i) => ({ ...c, i }))
        .filter(
          (c) =>
            (s.filter === 'All' || statusNames[c.status] === s.filter) &&
            (c.title + ' ' + c.targetLabel + ' ' + host).toLowerCase().includes(query),
        )
        .map((c) =>
          line(
            'chat:' + c.i,
            'chats',
            c.title,
            c.targetLabel + ' · ' + host + ' · ' + time(c.updatedAt),
            flag(statusNames[c.status]),
          ),
        )
        .join('') ||
    p(
      s.chats.length
        ? 'No matching conversations.'
        : 'Start a conversation with +. Only chats opened here appear.',
    )
  );
}
function routeInfo(s: View) {
  const h = s.health;
  if (!h) return '';
  const models = h.targets.filter((t) => t.kind === 'model').length;
  return (
    info(
      esc(host) + ' · Private network',
      models +
        ' model choices · ' +
        (h.targets.length - models) +
        ' agents<br>' +
        (h.speech
          ? 'Held audio goes to ' + esc(s.speech) + '. Release sends the transcript to the selected model.'
          : 'Voice unavailable. Type in Chats.') +
        '<br>First model · ' +
        esc(
          h.targets.find((t) => t.id === 'local-llm/qwen4:35b-a3b')?.label ||
            h.targets.find((t) => t.kind === 'model')?.label ||
            'None',
        ) +
        '<br>Models can run on other Hub pool nodes. Agents can use tools or outside providers. Review each agent message on this phone.',
    ) +
    info(
      'Memory',
      h.memory.recall
        ? 'Search goes directly to Memory. Nothing is added to chat automatically.'
        : 'Recall unavailable on this Hub.',
    ) +
    p(
      'The bridge holds up to 32 chats and 12 turns each in memory for up to one hour. Agents may keep their own history. Only the checklist is saved here.',
    )
  );
}
export function screen(s: View): string {
  const t = s.target;
  const h = s.health;
  const note = s.note;
  const field = (value: string, i: number) =>
    '<label>Item ' + (i + 1) + '<input name="item" maxlength="24" value="' + esc(value) + '"></label>';
  switch (s.page) {
    case 'edit':
      return (
        back('today', 'Edit checklist') +
        p('Up to eight items. Clear a line to remove it. Checks reset each morning.') +
        '<div id="items">' +
        s.list.items.map((x, i) => field(x.label, i)).join('') +
        '</div>' +
        btn('add', icon('plus', 18) + 'Add item', 'link') +
        primary('saveList', 'Save list')
      );
    case 'pair':
      return (
        back('today', 'Connect your Hub') +
        info(
          esc(host),
          'Use the private network on your iPhone. Approve the code on your Hub within two minutes. Only this session gets access.',
        ) +
        (s.code
          ? '<div class="code">' +
            esc(s.code.slice(0, 4)) +
            ' ' +
            esc(s.code.slice(4)) +
            '</div>' +
            p('Waiting for approval on ' + host + '…') +
            secondary('cancelPair', 'Cancel')
          : primary('start', 'Get pairing code')) +
        p('Private beta ' + __VERSION__ + ' · ' + location.origin)
      );
    case 'routes':
      return (
        title('Your Hub', '') +
        routeInfo(s) +
        primary('connect', 'Use this Hub') +
        secondary('disconnect', 'Stay on phone')
      );
    case 'privacy':
      return (
        back('today', 'My Hub') +
        (s.paired
          ? routeInfo(s) +
            info(
              'Session ends at ' +
                esc(new Date(s.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
              'Clearing the session removes the pinned display and chat access. Saved notes stay in Memory.',
            ) +
            secondary('refresh', 'Refresh destinations') +
            btn('disconnect', 'Switch to phone only', 'warn')
          : connect()) +
        p('Private beta ' + __VERSION__ + ' · ' + location.origin) +
        p('Double-tap on G2 to request the Even exit dialog.')
      );
    case 'chats':
    case 'new': {
      const picker = s.page === 'new';
      return (
        (picker ? back('chats', 'New chat') : title('Chats', s.paired ? plus('new', 'New chat') : '')) +
        (!s.paired
          ? connect()
          : '<input type="search" id="search" aria-label="Search" placeholder="Search ' +
            (picker ? 'destinations' : 'chats') +
            '" value="' +
            esc(s.search) +
            '">' +
            (picker
              ? toggle(['Models', 'Agents'], s.kind, 'kind')
              : toggle(['All', 'Review', 'Running', 'Done', 'Error'], s.filter, 'filter')) +
            '<div id="matches" class="inbox">' +
            matches(s) +
            '</div>' +
            (picker
              ? p('Each choice opens a blank conversation. Even Terminal sessions stay in Terminal.')
              : btn('reload', 'Refresh chats', 'link')))
      );
    }
    case 'thread':
      return (
        back('chats', esc(short(s.destination, 32))) +
        cap(esc(host) + ' · ' + (t?.kind === 'agent' ? 'Agent' : 'Model pool')) +
        (s.thread?.messages
          .map(
            (m, i) =>
              '<div class="bubble ' +
              (m.role === 'user' ? 'out' : '') +
              '"><b>' +
              esc(m.role === 'user' ? 'You' : s.destination) +
              '</b><div class="fullNote">' +
              esc(m.content) +
              '</div>' +
              (h?.memory.save && m.role === 'assistant'
                ? btn('excerpt:' + i, 'Review excerpt', 'link')
                : '') +
              '</div>',
          )
          .join('') ||
          info(
            'New conversation',
            t?.kind === 'agent'
              ? 'Review each message before it leaves the phone. Agents may call tools and external services.'
              : 'No other chats or Memory attached.',
          )) +
        (s.thread?.status === 'active'
          ? info('Running', 'You can switch chats while you wait.')
          : !t
            ? p('This destination is offline. Choose a new chat to switch.')
            : '<div class="compose"><textarea id="message" rows="2" maxlength="4000" aria-label="Message" placeholder="Ask ' +
              esc(s.destination) +
              '">' +
              esc(s.draft) +
              '</textarea>' +
              btn('send', icon('up'), 'round', t.kind === 'agent' ? 'Review' : 'Send') +
              '</div>') +
        (s.thread ? btn('clearThread', 'Clear this chat', 'link') : '')
      );
    case 'clearThread':
      return (
        back('thread', 'Clear chat') +
        info('Remove from this beta session?', 'A provider may retain its own history.') +
        btn('remove', 'Clear chat', 'warn') +
        secondary('thread', 'Cancel')
      );
    case 'review':
      return (
        back('decline', 'Review message') +
        info(
          esc(s.destination) + ' · ' + esc(host),
          'This agent may send data to other services or use tools on your behalf. Only send instructions you want it to carry out.',
        ) +
        '<div class="fullNote">' +
        esc(s.review) +
        '</div>' +
        gap +
        primary('approve', 'Send to ' + s.destination) +
        secondary('decline', 'Discard message')
      );
    case 'memory':
      return (
        title('Memory', h?.memory.save ? plus('write', 'Write a note') : '') +
        (!s.paired
          ? connect()
          : (s.pin
              ? line('recallPin', 'pin', 'Show pinned note', 'G2 · This session only') +
                btn('unpin', 'Unpin', 'link')
              : '') +
            (h?.memory.recall
              ? '<div class="compose"><input type="search" id="query" aria-label="Search Memory" placeholder="Search your Memory" maxlength="320" value="' +
                esc(s.query) +
                '">' +
                btn('recall', icon('right'), 'round', 'Search Memory') +
                '</div>' +
                p('Direct search on ' + host + '. No chat context sent.') +
                s.notes
                  .map((n, i) =>
                    line(
                      'note:' + i,
                      'memory',
                      short(n.text, 68),
                      [n.source, n.when].filter(Boolean).join(' · '),
                    ),
                  )
                  .join('')
              : p('Search is unavailable here.')) +
            (h?.memory.save
              ? line('scan', 'scan', 'Add a Scan result', 'Paste only the detail you want to save')
              : p('Saving is disabled on this Hub.')))
      );
    case 'note':
      return !note
        ? ''
        : back('memory', 'Memory') +
            cap(esc([note.source, note.when].filter(Boolean).join(' · '))) +
            '<p class="fullNote">' +
            esc(note.text) +
            '</p>' +
            gap +
            primary('show', 'Show once on G2') +
            secondary('pin', 'Pin for this session') +
            (h?.memory.forget ? btn('forget', 'Forget saved copy', 'link') : '');
    case 'forget':
      return (
        back('note', 'Forget saved copy') +
        info('Remove this note from Memory?', esc(note?.text || '')) +
        btn('confirmForget', 'Forget note', 'warn')
      );
    case 'write':
      return (
        back('memory', 'Review note') +
        p('Only this text will be saved to Memory on ' + host + '.') +
        '<textarea rows="7" id="excerpt" maxlength="1800" placeholder="One detail to remember…">' +
        esc(s.excerpt) +
        '</textarea>' +
        primary('save', 'Save to Memory')
      );
    case 'go':
      return (
        back('today', 'Walking cues') +
        (s.walking
          ? info('From phone · ' + (s.step + 1) + ' / ' + s.steps.length, esc(s.steps[s.step])) +
            secondary('previous', 'Previous step') +
            secondary('nextStep', 'Next step') +
            btn('stop', 'End cues', 'warn')
          : p(
              'Paste a short route from Compass, one step per line. Check the route on your phone. Cues expire after five minutes.',
            ) +
            '<textarea rows="6" id="steps" maxlength="500" placeholder="Up to eight short steps"></textarea>' +
            primary('walk', 'Show on G2'))
      );
    default:
      return today(s);
  }
}
