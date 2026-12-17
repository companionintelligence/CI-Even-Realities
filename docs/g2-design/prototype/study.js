'use strict';
// All data is synthetic and lives in this tab. No bridge, fetch, mic or durable storage.
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const icons = {
  today:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2-2v4m10-4v4M3 10h18M9 15l2 2 4-4',
  chats: 'M4 16a8 8 0 0 1-1-4C3 7 7 4 12 4s9 3 9 8-4 8-9 8a12 12 0 0 1-5-1l-4 2Zm4-4h.1m3.9 0h.1m3.9 0h.1',
  memory: 'M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5',
  glasses: 'm2 12 2-6h2m16 6-2-6h-2M2 12q2-2 8 0v2q0 4-4 4t-4-4Zm12 0q6-2 8 0v2q0 4-4 4t-4-4ZM10 13q2-2 4 0',
  lock: 'M6 10h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Zm2 0V7a4 4 0 1 1 8 0v3m-4 5v2',
  mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0Zm-4 6a7 7 0 0 0 14 0m-7 7v4m-3 0h6',
  mute: 'M9 6V5a3 3 0 0 1 6 0v7M5 11a7 7 0 0 0 12 5m2-5v2m-7 5v4M2 2l20 20',
  edit: 'M5 15 17 3l4 4L9 19l-5 1Zm10-10 4 4',
  go: 'm3 11 18-8-8 18-2-8Z',
  back: 'M20 12H4m7-7-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  up: 'M12 21V3M5 10l7-7 7 7',
  down: 'M12 3v18m-7-7 7 7 7-7',
  circle: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z',
  done: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Zm-14 0 3 3 5-6',
  plus: 'M12 4v16M4 12h16',
  menu: 'M5 6h14M5 12h14M5 18h14',
  tap: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  exit: 'M12 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Zm10 0a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
  model: 'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10',
  terminal: 'm4 5 7 7-7 7m9-1h7',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  scan: 'M3 8V4h5m8 0h5v4M3 16v4h5m8 0h5v-4M2 12h20',
  close: 'M6 6l12 12M6 18 18 6',
};
const icon = (name, w = 22) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
  w +
  '" height="' +
  w +
  '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[name] +
  '"/></svg>';
const btn = (action, html, cls = '', label = '') =>
  '<button data-do="' +
  action +
  '" class="' +
  cls +
  '"' +
  (label ? ' aria-label="' + esc(label) + '"' : '') +
  '>' +
  html +
  '</button>';
const info = (head, body) => '<div class="notice"><strong>' + head + '</strong><p>' + body + '</p></div>';
const short = (v, n = 25) =>
  Array.from(v).length > n
    ? Array.from(v)
        .slice(0, n - 3)
        .join('') + '...'
    : v;
const iconBox = (name) => '<span class="iconbox">' + icon(name, 20) + '</span>';
const line = (action, im, head, sub = '', tag = '') =>
  btn(
    action,
    (im ? iconBox(im) : '') +
      '<span><strong>' +
      esc(head) +
      '</strong><small>' +
      esc(sub) +
      '</small></span>' +
      (tag || icon('right', 16)),
    'line',
  );
const flag = (v) => '<span class="flag ' + (v === 'Review' ? 'caution' : '') + '">' + esc(v) + '</span>';
const back = (action, title) =>
  '<div class="split header">' +
  btn(action, icon('back', 19), 'back', 'Back') +
  '<b>' +
  title +
  '</b><span style="width:44px"></span></div>';
const cap = (v) => '<div class="kicker caption">' + v + '</div>';
const toggle = (values, key, action) =>
  '<div class="filter">' +
  values
    .map(
      (v) =>
        '<button data-do="' + action + ':' + v + '" aria-pressed="' + (key === v) + '">' + v + '</button>',
    )
    .join('') +
  '</div>';
const routes = [
  { name: 'Qwen', host: 'Home', kind: 'Models', label: 'Qwen 3 · 8B' },
  { name: 'OpenCode', host: 'Studio', kind: 'Agents', label: 'Demo workspace' },
  { name: 'Hermes', host: 'Home', kind: 'Agents', label: 'Personal assistant' },
  { name: 'OpenClaw', host: 'Studio', kind: 'Agents', label: 'Project assistant' },
  { name: 'Gemma', host: 'Studio', kind: 'Models', label: 'Gemma 3 · 12B' },
  { name: 'Llama', host: 'Laptop', kind: 'Models', label: 'Llama 3 · 8B', blocked: 'Offline' },
  { name: 'Remote', host: 'Unknown', kind: 'Agents', label: 'External tools', blocked: 'Unverified' },
];
const defaultChats = [
  { r: 0, title: 'Quick questions', status: 'Ready', turns: [] },
  {
    r: 1,
    title: 'Demo build',
    status: 'Running',
    turns: [['Run the demo checks.', 'The offline checklist passed. Testing the display now.']],
  },
  {
    r: 2,
    title: 'Travel plans',
    status: 'Review',
    turns: [['Plan a morning walk.', 'I found a quiet route near West Hall. Add it to your calendar?']],
  },
  {
    r: 3,
    title: 'Venue setup',
    status: 'Done',
    turns: [['Check the setup list.', 'The spare battery is charged.']],
  },
  {
    r: 1,
    title: 'Lens layout',
    status: 'Done',
    turns: [['Check the type size.', 'All three lines fit the display.']],
  },
];
const scenes = {
  Today:
    'Tap to check Wallet, then Work badge. Swipe to revisit an item. Hold to ask from here and come straight back.',
  Ask: 'Hold to ask “What’s six plus seven?” Release for the reply. Tap to return. Try switching to a different model in Chats.',
  Recall:
    'A Scan on your phone saved the parking spot. Recall it once on the lenses. The selected agent gets nothing.',
  Go: 'Follow the next Compass cue. Swipe to preview another step, or hold to ask and tap back to the route.',
  Chats:
    'Swipe through conversations, then tap to resume one. Use + on the phone to choose a new agent or a direct model.',
  Offline:
    'Try the checklist without an account. Voice stays off. Pair a sample Hub on the phone to get connected again.',
};
let s,
  task,
  expiry,
  longPress,
  held = false;
function clearTimers() {
  clearTimeout(task);
  clearTimeout(expiry);
  clearTimeout(longPress);
  held = false;
}
function reset(online = true) {
  clearTimers();
  s = {
    online,
    tab: 'today',
    view: 'today',
    lens: 'routine',
    base: 'routine',
    scene: online ? 'Today' : 'Offline',
    labels: ['Keys', 'Wallet', 'Work badge'],
    done: [true, false, false],
    pos: 1,
    review: false,
    step: 0,
    chats: structuredClone(defaultChats),
    active: 0,
    filter: 'All',
    kind: 'All',
    choice: 0,
    memory: [
      { body: 'Level 2, row B12', from: 'Scan', when: '8:10 AM', title: 'Parking spot' },
      { body: 'Meet at the west entrance', from: 'Phone', when: 'Yesterday', title: 'Meetup' },
    ],
    note: 0,
    answer: '',
    draft: '',
    query: '',
    feedback: '',
    fault: 'None',
    targetQuery: '',
    pinned: -1,
  };
  render();
}
const chat = () => s.chats[s.active],
  dest = () => routes[chat().r],
  routeName = () => dest().name + '   ·   ' + dest().host;
const count = () => s.done.filter(Boolean).length;
const allDone = () => count() === s.done.length;
function nextItem() {
  const next = s.labels.map((_, i) => (i + 1 + s.pos) % s.labels.length).find((i) => !s.done[i]);
  return next === s.pos ? undefined : next;
}
function check(i) {
  s.pos = i;
  s.done[i] = !s.done[i];
  s.review = false;
  if (s.done[i]) s.pos = nextItem() ?? i;
  s.lens = s.base = 'routine';
}
function panorama() {
  // A topographic sunrise. The sun rises with checklist progress.
  const n = s.labels.length;
  const sun = (count() / n) * 36;
  let out =
    '<svg viewBox="0 0 320 130" aria-hidden="true"><defs><linearGradient id="forest" x2=".3" y2="1"><stop stop-color="#319487"/><stop offset="1" stop-color="#064739"/></linearGradient><clipPath id="face"><circle cx="243" cy="' +
    (68 - sun) +
    '" r="19"/></clipPath></defs>';
  out += '<circle cx="243" cy="' + (68 - sun) + '" r="19" fill="#ff632e"/>';
  for (let i = 0; i < 6; i++)
    out +=
      '<path clip-path="url(#face)" d="M220 ' +
      (69 - sun + i * 3) +
      'h44" stroke="#ffdfa9" stroke-width="' +
      (0.55 + i * 0.18) +
      '"/>';
  for (let i = 0; i <= 30; i++)
    out +=
      '<path d="M243 ' +
      (41 - sun) +
      'v-4" stroke="#a85d2c" stroke-opacity=".52" transform="rotate(' +
      i * 12 +
      ' 243 ' +
      (68 - sun) +
      ')"/>';
  const ranges = [
    'M0 60 36 68 59 57 81 70 111 64 142 71 185 47 221 68 266 59 320 34',
    'M0 70 21 73 59 62 102 73 144 82 213 65 260 75 303 54 320 57',
    'M0 74 48 82 72 81 127 97 176 83 214 81 262 87 317 64 320 65',
    'M0 80C64 76 89 115 158 101S255 74 320 83',
    'M0 85Q62 90 106 109T200 106T320 92',
  ];
  const colors = ['#99bd9e', '#6fad94', '#378c7b', 'url(#forest)', '#073f38'];
  ranges.forEach((d, i) => {
    out += '<path d="' + d + 'V140H0Z" fill="' + colors[i] + '"/>';
    for (let k = 0; k < 9; k++)
      out +=
        '<path d="' +
        d +
        '" fill="none" transform="translate(0 ' +
        (2 + 3 * k) +
        ')" stroke="#d9ffbc" stroke-width=".75" opacity=".34"/>';
  });
  for (const [x, y, w] of [
    [129, 39, 4],
    [141, 46, 3],
    [151, 36, 5],
  ])
    out +=
      '<path d="M' +
      x +
      ' ' +
      y +
      'q' +
      w +
      ' 0 ' +
      w +
      ' 3q0-3 ' +
      w +
      '-3" fill="none" stroke="#28544b" stroke-width="1.2"/>';
  return out + '</svg>';
}
function status() {
  return (
    '<div class="split header"><div class="row">' +
    icon('glasses', 28) +
    '<b>G2</b></div>' +
    btn('privacy', icon('lock', 15) + (s.online ? 'My Hubs' : 'Phone only') + icon('right', 13), 'lock') +
    '</div>'
  );
}
function today() {
  const hero =
    '<div class="cover"><h2>' +
    (allDone() ? 'All set' : 'Heading out') +
    '</h2><p>' +
    count() +
    ' of ' +
    s.labels.length +
    ' packed</p>' +
    btn('edit', icon('edit', 18), '', 'Edit checklist') +
    panorama() +
    '</div>';
  const rows = s.labels
    .map((v, i) =>
      btn(
        'check:' + i,
        icon(s.done[i] ? 'done' : 'circle', 24) +
          '<span>' +
          esc(v) +
          '</span>' +
          (i === s.pos && !allDone() ? '<i>On G2</i>' : ''),
        'line step ' + (s.done[i] ? 'done ' : '') + (s.pos === i ? 'current' : ''),
      ),
    )
    .join('');
  return (
    status() +
    hero +
    rows +
    '<div class="block">' +
    (s.online
      ? btn(
          'record',
          icon('mic', 24) +
            '<span>Hold to ask ' +
            dest().name +
            '<small>G2 mic to Home · Text to ' +
            dest().host +
            '</small></span>',
          'ask',
        ) +
        line('go', 'go', 'West Hall', 'Compass · 6 min walk') +
        line('switch', 'chats', chat().title, dest().name + ' · ' + chat().status, flag('Switch'))
      : btn('pair', 'Pair a Hub', 'primary') +
        '<p class="space">The checklist stays on this phone. Pair only if you want voice, chats or Memory.</p>') +
    '</div>'
  );
}
function offline() {
  return (
    status() +
    '<h2 class="block">Phone only</h2><p class="space">The checklist works here. Pair your Hub for optional conversations and Memory.</p>' +
    btn('pair', 'Pair a Hub', 'primary') +
    btn('tab:today', 'Back to Today', 'secondary block')
  );
}
function chatList() {
  const items = s.chats
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => s.filter === 'All' || c.status === s.filter)
    .filter(({ c }) =>
      [c.title, routes[c.r].name, routes[c.r].host].join(' ').toLowerCase().includes(s.query.toLowerCase()),
    );
  return (
    items
      .map(({ c, i }) =>
        line(
          'chat:' + i,
          routes[c.r].kind === 'Agents' ? 'terminal' : 'model',
          c.title,
          routes[c.r].name + ' · ' + routes[c.r].host + (i === s.active ? ' · On G2' : ''),
          flag(c.status),
        ),
      )
      .join('') || '<p class="space">No matching chats.</p>'
  );
}
function chats() {
  return (
    status() +
    '<div class="split"><h2>Chats</h2>' +
    btn('new', icon('plus'), 'round', 'New chat') +
    '</div><p class="small">Sessions shared by your Hubs</p><input id="find" type="search" class="block" placeholder="Find a chat, agent or Hub" aria-label="Find a chat" value="' +
    esc(s.query) +
    '">' +
    toggle(['All', 'Review', 'Running', 'Done'], s.filter, 'filter') +
    '<div id="results" class="inbox">' +
    chatList() +
    '</div>' +
    btn('terminal', icon('terminal', 18) + 'Using Even Terminal', 'link block')
  );
}
function targets() {
  const results = routes
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => s.kind === 'All' || r.kind === s.kind)
    .filter(({ r }) =>
      [r.name, r.host, r.label].join(' ').toLowerCase().includes(s.targetQuery.trim().toLowerCase()),
    );
  return (
    results
      .map(({ r, i }) =>
        line(
          'newchat:' + i,
          r.kind === 'Agents' ? 'terminal' : 'model',
          r.name,
          r.host + ' · ' + r.label,
          flag(r.blocked || (r.kind === 'Agents' ? 'Agent' : 'Direct')),
        ),
      )
      .join('') || '<p class="space">No matching models or agents.</p>'
  );
}
function picker() {
  return (
    back('tab:chats', 'New chat') +
    '<h2 class="block">Talk to…</h2><p class="small space">Each chat starts empty. Only verified Hubs can receive questions.</p><input id="targets" type="search" placeholder="Find a model, agent or Hub" aria-label="Search destinations" value="' +
    esc(s.targetQuery) +
    '">' +
    toggle(['All', 'Agents', 'Models'], s.kind, 'kind') +
    '<div id="routes">' +
    targets() +
    '</div>'
  );
}
function thread() {
  const c = chat();
  return (
    back('tab:chats', dest().name + ' · ' + dest().host) +
    '<h2 class="block">' +
    esc(c.title) +
    '</h2><div class="byline space">' +
    flag(c.status) +
    '<span>' +
    (dest().kind === 'Agents' ? 'Agent' : 'Direct model') +
    ' · Memory off</span></div>' +
    (c.turns.length
      ? c.turns
          .map(
            ([q, a]) =>
              '<div class="out bubble">' +
              esc(q) +
              '</div><div class="bubble"><b>' +
              dest().name +
              '</b>' +
              esc(a) +
              '</div>',
          )
          .join('')
      : info('Fresh chat', 'Only messages in this chat go to ' + dest().name + '.')) +
    (c.status === 'Review' ? btn('review', 'Review request', 'primary') : '') +
    '<div class="split">' +
    btn('new', 'Switch target', 'link') +
    (c.turns.length ? btn('save', 'Save excerpt', 'link') : '') +
    '</div>' +
    '<div class="compose"><input id="draft" aria-label="Sample message" maxlength="160" value="' +
    esc(s.draft) +
    '" placeholder="Try 6 + 7"><button data-do="send" aria-label="Send sample" class="round">' +
    icon('up') +
    '</button></div>' +
    '<p class="small space">Sample replies only. Nothing leaves this tab.</p>' +
    btn('privacy', icon('lock', 15) + 'View data path', 'link')
  );
}
function memories() {
  return (
    status() +
    '<div class="split"><h2>Memory</h2>' +
    btn('note', icon('plus'), 'round', 'Add a note') +
    '</div><p class="space">Only what you choose to keep. Agents can’t browse these notes.</p>' +
    (s.memory
      .map((m, i) =>
        line('memory:' + i, m.from === 'Scan' ? 'scan' : 'memory', m.title, m.from + ' · ' + m.when),
      )
      .join('') || '<p>No saved notes.</p>') +
    btn('scan', icon('scan') + 'Import from Scan', 'secondary block')
  );
}
// Conservative browser preview. Production must measure with Even's native font.
function excerpt(text) {
  const clean = text.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '22px Arial';
  const chars = Array.from(clean);
  const fit = (v) => ctx.measureText(v).width <= 315 && Array.from(v).length <= 24;
  if (fit(clean)) return clean;
  let out = '';
  for (const ch of chars) {
    if (!fit(out + ch + '...')) break;
    out += ch;
  }
  return out.trimEnd() + '...';
}
function showNote() {
  const m = s.memory[s.note];
  return (
    back('tab:memory', 'Memory') +
    '<h2 class="block">' +
    esc(m.title) +
    '</h2><p class="small space">' +
    esc(m.from) +
    ' · ' +
    m.when +
    ' · Home Hub</p>' +
    '<p class="fullNote">' +
    esc(m.body) +
    '</p>' +
    info('G2 preview', '<span id="preview">' + esc(excerpt(m.body)) + '</span>') +
    btn('recall', icon('glasses') + 'Recall once on G2', 'primary block') +
    btn('pin', s.pinned === s.note ? 'Unpin from G2' : 'Pin for this session', 'secondary block') +
    (s.pinned === s.note ? line('go', 'go', 'Walk to West Hall', 'Try recall during guidance') : '') +
    '<p class="small space">No agent gets this note. Menu → Recall shows a pinned excerpt until you exit or disconnect.</p>' +
    btn('forget', 'Forget this note', 'link block')
  );
}
const steps = ['Turn left in 80 m', 'Continue for 120 m', 'West Hall entrance'];
function phone() {
  if (!s.online && !['today', 'privacy', 'pair', 'edit'].includes(s.view)) return offline();
  switch (s.view) {
    case 'today':
      return today();
    case 'chats':
      return chats();
    case 'picker':
      return picker();
    case 'thread':
      return thread();
    case 'memory':
      return memories();
    case 'detail':
      return showNote();
    case 'edit':
      return (
        back('tab:today', 'Edit checklist') +
        '<h2 class="block">Heading out</h2><p class="space">Up to eight items, each up to 24 characters. Clear an item to remove it.</p><div id="fields">' +
        s.editDraft.map(field).join('') +
        '</div>' +
        btn('addfield', '+ Add item', 'link') +
        btn('update', 'Save checklist', 'primary block') +
        '<p role="status" id="error"></p>'
      );
    case 'terminal':
      return (
        back('tab:chats', 'Even OS') +
        '<h2 class="block">Even Terminal</h2><p class="space">For a live coding session, open Terminal on your computer, pair through Even and choose Terminal on G2.</p>' +
        info(
          'Separate sessions',
          'Companion only lists conversations shared by Hub adapters. Even’s own Terminal sessions and approvals stay in Even.',
        ) +
        btn('tab:chats', 'Back to chats', 'secondary')
      );
    case 'pair':
      return (
        back('tab:today', 'Pair a Hub') +
        '<h2 class="block">Choose your Hubs</h2><p class="space">In the app, Portal would verify your account and devices. Here you can try it with sample data.</p>' +
        info(
          'Home + Studio',
          'Speech runs on Home. The selected model or agent can run on either Hub. No cloud fallback. Memory is separate.',
        ) +
        btn('connect', 'Connect sample Hubs', 'primary block') +
        btn('tab:today', 'Keep using this phone', 'secondary block')
      );
    case 'privacy':
      return (
        back('tab:' + s.tab, 'Privacy') +
        '<h2 class="block">' +
        (s.online ? 'My Hubs' : 'Phone only') +
        '</h2>' +
        (s.online
          ? '<p class="space">Sample verified route for the next hold. Only these two Hubs are allowed.</p>' +
            info(
              'Speech → Home',
              'G2 to Even on your phone, then Home for transcription. Hold only. Audio is discarded after use.',
            ) +
            info(
              'Text → ' + dest().name + ' on ' + dest().host,
              'Only this thread. No external tools or fallback. The sample keeps chats in this tab until reset.',
            ) +
            info(
              'Memory → Home',
              'Recall and save each need a separate action. The checklist never joins a prompt.',
            ) +
            btn('disconnect', 'Switch to phone only', 'warn') +
            btn('fault', 'Test a missing audio frame', 'link block')
          : '<p class="space">Only local checklist data. Voice is off.</p>' +
            btn('pair', 'Pair a Hub', 'primary'))
      );
    case 'review':
      return (
        back('chat:' + s.active, 'Review on phone') +
        '<h2 class="block">Add a walk?</h2>' +
        info(
          'Hermes · Home',
          'Create one event on your Home calendar. Tomorrow, 8:00–8:30 AM. Morning walk, West Hall. No guests. No reminders.',
        ) +
        '<p class="small space">Simulated phone approval. This will only update the sample.</p>' +
        btn('allow', 'Add once', 'primary') +
        btn('deny', 'Decline', 'secondary block')
      );
    case 'compose':
      return (
        back(s.fromChat ? 'chat:' + s.active : 'tab:memory', 'Review note') +
        '<h2 class="block">Save to Memory?</h2><p class="space">Only the text below goes to Home. You can forget it later. Original chats and scans stay separate.</p><label for="noteText">From ' +
        s.origin +
        '</label><textarea id="noteText" maxlength="180" rows="4" placeholder="Write a short note">' +
        esc(s.noteText) +
        '</textarea>' +
        btn('confirm', 'Save to Home', 'primary block') +
        btn(s.fromChat ? 'chat:' + s.active : 'tab:memory', 'Discard', 'secondary block') +
        '<p id="error" role="status"></p>'
      );
    case 'forget':
      return (
        back('memory:' + s.note, 'Memory') +
        '<h2 class="block">Forget this note?</h2>' +
        info(
          esc(s.memory[s.note].title),
          'Removes the Memory copy from this demo. The original source stays where it was.',
        ) +
        btn('remove', 'Forget', 'warn') +
        btn('memory:' + s.note, 'Cancel', 'secondary block')
      );
    case 'route':
      return (
        back('tab:today', 'Compass') +
        '<h2 class="block">West Hall</h2><p class="space">Walking · 6 min · Sample route from your phone</p>' +
        steps
          .map((step, i) =>
            line(
              'step:' + i,
              'go',
              step,
              i === s.step ? 'Current route step' : 'Step ' + (i + 1),
              i === s.step ? flag('Now') : '',
            ),
          )
          .join('') +
        (s.pinned >= 0
          ? btn('pinned', icon('memory') + 'Recall pinned note', 'primary block')
          : '') +
        btn('tab:today', 'End guidance', 'secondary block')
      );
    case 'blocked':
      return (
        back('new', 'Unavailable') +
        '<h2 class="block">' +
        s.reason +
        '</h2>' +
        info(
          'Nothing sent',
          'Your current conversation is unchanged. Choose an available model or agent on a verified Hub.',
        ) +
        btn('new', 'Choose another', 'primary')
      );
  }
}
const field = (v, i) => '<label>Item ' + (i + 1) + '<input maxlength="24" value="' + esc(v) + '"></label>';
const menu = () => (s.online ? ['Today', 'Chats', 'Ask', 'Recall', 'Go'] : ['Today', 'Pair on phone']);
function renderLens() {
  const view = s.lens,
    m = s.memory[s.note];
  let t = ['', '', ''],
    art = 'orbit';
  const selection = (head, labels) => {
    const x = s.choice;
    return [
      head + '   ' + (x + 1) + '/' + labels.length,
      '▶  ' + short(labels[x], 21),
      labels.length > 1 ? short(labels[(x + 1) % labels.length], 23) : '',
    ];
  };
  switch (view) {
    case 'routine': {
      art = 'ridge';
      const next = nextItem();
      const done = allDone() && !s.review;
      t = [
        'Heading out     ' + count() + '/' + s.labels.length,
        done ? 'All set' : (s.done[s.pos] ? '■  ' : '□  ') + s.labels[s.pos],
        done
          ? 'Tap to review'
          : next === undefined
            ? s.done[s.pos]
              ? 'Tap to undo'
              : 'Last item'
            : 'Next   ' + s.labels[next],
      ];
      break;
    }
    case 'menu':
      t = selection('Menu', menu());
      art = '━ ─ ─';
      break;
    case 'switch': {
      const c = s.chats[s.choice],
        r = routes[c.r];
      t = [
        r.name + '    ·    ' + r.host,
        '▶  ' + short(c.title, 22),
        c.status === 'Review'
          ? 'Review on phone'
          : c.status + '    ·    ' + (s.choice + 1) + '/' + s.chats.length,
      ];
      art = '━━━───';
      break;
    }
    case 'thread':
      t = [
        routeName(),
        chat().title,
        chat().status === 'Review'
          ? 'Review on phone'
          : chat().status === 'Ready'
            ? 'Hold to ask'
            : chat().status,
      ];
      art = '━━━───';
      break;
    case 'go':
      t = ['Compass', steps[s.step], 'West Hall'];
      art = ['◀────', '▲', '●'][s.step];
      break;
    case 'recall':
      t = [
        'Memory    ·    ' + (m.when === 'Yesterday' ? 'Yesterday' : 'Today'),
        excerpt(m.body),
        'From ' + m.from + '    ·    ' + m.when,
      ];
      art = '○  ●  ○';
      break;
    case 'memory':
      t = ['Memory', 'Choose on phone', 'Tap to go back'];
      art = '○  ●  ○';
      break;
    case 'record':
      t = [routeName(), 'Listening', 'G2 mic to Home · Release'];
      art = '▂▆▄█▇▃▂';
      break;
    case 'speech':
      t = ['Speech    ·    Home', 'Transcribing', 'Mic off'];
      art = '──━──';
      break;
    case 'thinking':
      t = [routeName(), 'Thinking', 'Mic off'];
      art = '─━━─';
      break;
    case 'answer':
      t = [routeName(), s.answer, 'Tap to return'];
      art = '○  ●  ○';
      break;
    case 'ask':
      t = [routeName(), 'Hold to ask', 'G2 mic to Home'];
      break;
    case 'error':
      t = ['Mic off', s.issue, 'Tap to return'];
      art = '─   ─';
      break;
    case 'exit':
      t = ['Even OS   ·   Sample', 'Close Companion?', s.choice ? 'Tap to close' : 'Tap to cancel'];
      art = '○  ○';
      break;
    case 'closed':
      t = ['', 'Display cleared', 'Tap to reopen'];
      art = '';
      break;
  }
  const wide =
    Array.from(t[1]).length > 24 ||
    Array.from(t[1]).filter((ch) => 'MW'.includes(ch)).length > 10 ||
    t[2].length > 25 ||
    (/[^\x00-\x7F]/.test(t[1].slice(3)) && t[1].length > 14);
  const image = wide
    ? ''
    : ['ridge', 'orbit'].includes(art)
      ? '<div class="art ' + art + '"></div>'
      : '<div class="mark">' + art + '</div>';
  $('frame').innerHTML =
    image +
    '<div class="hud ' +
    (wide ? 'wide' : '') +
    '">' +
    t
      .map(
        (v, i) => '<div class="' + (i === 1 ? '' : 'dim') + '">' + esc(short(v, wide ? 30 : 26)) + '</div>',
      )
      .join('') +
    '</div>';
  $('signal').innerHTML =
    icon(view === 'record' ? 'mic' : 'mute', 18) +
    (view === 'record' ? 'Sample input' : s.online ? 'Mic off' : 'Phone only');
  $('controls')
    .querySelector('.mic')
    .classList.toggle('speaking', view === 'record');
}
const controls = [
  ['prev', 'up', 'Swipe up'],
  ['tap', 'tap', 'Tap'],
  ['next', 'down', 'Swipe down'],
  ['record', 'mic', 'Hold to ask'],
  ['menu', 'menu', 'Menu'],
  ['exit', 'exit', 'Double-tap'],
];
$('controls').innerHTML = controls
  .map(([act, im, title]) => btn(act, icon(im) + title, im === 'mic' ? 'mic' : ''))
  .join('');
function render() {
  renderLens();
  $('phone').innerHTML = phone();
  $('phone').scrollTop = 0;
  $('tabs').innerHTML = ['today', 'chats', 'memory']
    .map(
      (v) =>
        '<button data-do="tab:' +
        v +
        '" aria-current="' +
        (s.tab === v) +
        '">' +
        icon(v) +
        v[0].toUpperCase() +
        v.slice(1) +
        '</button>',
    )
    .join('');
  $('scenes').innerHTML = Object.keys(scenes)
    .map((v) => '<button data-do="scene:' + v + '" aria-pressed="' + (v === s.scene) + '">' + v + '</button>')
    .join('');
  $('hint').textContent = s.feedback || scenes[s.scene];
}
function expire() {
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    if (['answer', 'recall'].includes(s.lens)) {
      s.lens = s.base;
      s.answer = '';
      renderLens();
      $('hint').textContent = 'Sensitive detail cleared. The last task is available again.';
    }
  }, 12000);
}
function interrupt() {
  clearTimers();
  s.answer = '';
  s.lens = s.base;
  s.feedback = '';
}
function fail(message) {
  interrupt();
  s.lens = 'error';
  s.issue = message;
  s.feedback = message + '. Nothing sent. Tap to return.';
  render();
}
function start() {
  if (!s.online) {
    fail('Pair a Hub on phone');
    return;
  }
  if (s.lens === 'closed' || s.lens === 'exit' || s.lens === 'menu' || s.lens === 'switch') return;
  if (chat().status === 'Review') {
    s.view = 'review';
    s.tab = 'chats';
    s.feedback = 'Review or decline the request on the phone first.';
    render();
    return;
  }
  if (['record', 'speech', 'thinking'].includes(s.lens)) return;
  interrupt();
  if (s.fault === 'audio') {
    s.fault = 'None';
    fail('No audio. Try again');
    return;
  }
  held = true;
  s.lens = 'record';
  renderLens();
  $('hint').textContent =
    'G2 mic to Home for speech. Release to send text to ' +
    dest().name +
    ' on ' +
    dest().host +
    '. Sample only. Escape discards.';
  longPress = setTimeout(() => fail('Time limit reached'), 15000);
}
function release() {
  if (!held || s.lens !== 'record') return;
  held = false;
  clearTimeout(longPress);
  s.lens = 'speech';
  renderLens();
  $('hint').textContent = 'Microphone stopped. Tap to cancel the sample.';
  task = setTimeout(() => {
    s.lens = 'thinking';
    renderLens();
    task = setTimeout(
      () => answer(dest().kind === 'Models' ? 'What’s six plus seven?' : 'What’s the latest?'),
      400,
    );
  }, 350);
}
function answer(q) {
  const c = chat();
  if (!s.online || !q.trim() || c.status === 'Review') return;
  const reply = /6\s*\+\s*7|six plus seven/i.test(q)
    ? '13'
    : /france/i.test(q)
      ? 'Paris'
      : c.title === 'Demo build'
        ? 'Display tests running'
        : c.title === 'Venue setup'
          ? 'Spare battery charged'
          : c.title === 'Lens layout'
            ? 'Three lines fit'
            : c.title === 'Travel plans'
              ? 'West Hall at 8 AM'
              : 'Sample reply on ' + dest().host;
  c.turns.push([q, reply]);
  if (c.turns.length > 12) c.turns.shift();
  // Prompt text must never become a glanceable title.
  s.answer = reply;
  s.lens = 'answer';
  s.draft = '';
  s.feedback =
    'Sample reply from ' +
    dest().name +
    ' on ' +
    dest().host +
    '. Tap back or let the lenses clear in 12 seconds. No Memory write.';
  render();
  expire();
  if (s.view === 'thread') $('phone').scrollTop = $('phone').scrollHeight;
}
function openChat(i) {
  interrupt();
  s.active = i;
  s.tab = 'chats';
  s.view = s.lens = 'thread';
  s.scene = 'Chats';
  s.draft = '';
  s.base = 'thread';
  s.query = '';
}
function tab(v) {
  s.view = s.tab = v;
  s.lens = s.base = 'routine';
  s.scene = s.online ? { today: 'Today', chats: 'Chats', memory: 'Recall' }[v] : 'Offline';
  s.filter = 'All';
  s.query = '';
  s.draft = '';
}
function disconnect() {
  s.online = false;
  s.active = 0;
  s.pinned = -1;
  s.chats = structuredClone(defaultChats);
  s.noteText = '';
  s.fault = 'None';
  tab('today');
  s.feedback =
    'Session cleared. Checklist preserved. Voice off. Connect sample Hubs to try the other features.';
}
function scene(v) {
  if (v === 'Offline') {
    disconnect();
    return;
  }
  if (!s.online && v !== 'Today') {
    s.view = 'pair';
    s.feedback = 'Try a sample pairing to use this feature. The checklist works without a Hub.';
    return;
  }
  if (s.base === 'go' && v === 'Recall' && s.pinned >= 0) {
    showPinned();
    return;
  }
  if (s.base === 'go' && v === 'Ask') {
    s.lens = 'ask';
    s.feedback = 'Hold to ask ' + dest().name + '. Tap to resume guidance.';
    return;
  }
  tab('today');
  s.scene = v;
  if (v === 'Ask') {
    s.lens = 'ask';
    s.feedback =
      'Hold to ask ' + dest().name + ' on ' + dest().host + '. Tap to return. Use Chats to switch.';
  }
  if (v === 'Go') {
    s.lens = s.base = 'go';
    s.tab = 'today';
    s.view = 'route';
  }
  if (v === 'Recall') {
    s.tab = 'memory';
    s.view = 'memory';
    s.lens = 'memory';
    if (s.memory.length) {
      s.note = s.pinned >= 0 ? s.pinned : 0;
      s.view = 'detail';
    }
  }
  if (v === 'Chats') {
    tab('chats');
    s.lens = 'switch';
    s.choice = s.active;
  }
}
function showPinned() {
  if (!s.online || s.pinned < 0) return;
  s.note = s.pinned;
  s.lens = 'recall';
  s.feedback = 'Direct from Memory. Tap to return or wait 12 seconds. No agent received this note.';
  expire();
}
function swipe(d) {
  const len = s.labels.length;
  if (s.lens === 'routine') {
    s.pos = (s.pos + d + len) % len;
    s.review = true;
  }
  if (s.lens === 'go') s.step = Math.max(0, Math.min(steps.length - 1, s.step + d));
  if (s.lens === 'exit') s.choice = 1 - s.choice;
  if (s.lens === 'thread') {
    s.lens = 'switch';
    s.choice = s.active;
  }
  if (['menu', 'switch'].includes(s.lens)) {
    const n = s.lens === 'menu' ? menu().length : s.chats.length;
    s.choice = (s.choice + d + n) % n;
  }
}
function tap() {
  switch (s.lens) {
    case 'routine':
      if (allDone() && !s.review) {
        s.review = true;
        s.pos = 0;
      } else check(s.pos);
      break;
    case 'menu': {
      const v = menu()[s.choice];
      if (v === 'Pair on phone') {
        s.view = 'pair';
        s.lens = 'routine';
      } else if (v === 'Ask') {
        s.lens = 'ask';
        s.feedback = 'Hold to ask ' + dest().name + '. Tap back to your current task.';
      } else if (v === 'Recall' && s.pinned >= 0) {
        showPinned();
      } else scene(v);
      break;
    }
    case 'switch':
      openChat(s.choice);
      break;
    case 'thread':
      if (chat().status === 'Review') {
        s.view = 'review';
      } else {
        s.lens = s.base = 'routine';
      }
      break;
    case 'exit':
      s.lens = s.choice ? 'closed' : s.base;
      if (s.choice) {
        s.pinned = -1;
        s.noteText = '';
        s.editDraft = [];
        tab('today');
        s.lens = 'closed';
      }
      break;
    case 'go':
      tab('today');
      break;
    case 'ask':
    case 'error':
    case 'closed':
    case 'memory':
    case 'answer':
    case 'recall':
      interrupt();
      break;
    default:
      interrupt();
      s.feedback = 'Sample cancelled.';
      break;
  }
}
function act(full) {
  const [a, val] = full.split(':');
  const i = Number(val);
  if (a === 'guide') {
    suspend();
    $('help').showModal();
    return;
  }
  if (a === 'close') {
    $('help').close();
    return;
  }
  if (a === 'reset') {
    reset();
    return;
  }
  if (a === 'record') {
    start();
    if (held) task = setTimeout(release, 650);
    return;
  }
  if (a === 'addfield') {
    const n = $('fields').childElementCount;
    if (n < 8) {
      s.editDraft.push('');
      $('fields').insertAdjacentHTML('beforeend', field('', n));
      $('fields').lastElementChild.querySelector('input').focus();
    }
    if (n >= 7) document.querySelector('[data-do="addfield"]').disabled = true;
    return;
  }
  if (a === 'update') {
    const fields = [...$('fields').querySelectorAll('input')].map((v) => v.value.trim());
    const keep = fields.map((v, j) => !!s.done[j] && v === s.labels[j]).filter((_, j) => fields[j]);
    const names = fields.filter(Boolean);
    if (!names.length) {
      $('error').textContent = 'Keep at least one item.';
      return;
    }
    s.labels = names;
    s.done = keep;
    s.pos = Math.max(0, s.done.indexOf(false));
    s.review = false;
  }
  if (a === 'confirm') {
    const body = $('noteText').value.trim();
    if (!body) {
      $('error').textContent = 'Write something to keep.';
      return;
    }
    s.memory.unshift({ title: short(body, 24), body, from: s.origin, when: 'Just now' });
  }
  if (a === 'send') {
    const q = $('draft').value.trim();
    if (!q) return;
    if (chat().status === 'Review') {
      s.feedback = 'Review or decline on the phone before continuing.';
      render();
      return;
    }
    interrupt();
    answer(q);
    return;
  }
  s.feedback = '';
  if (!['prev', 'next', 'tap', 'exit', 'menu'].includes(a)) interrupt();
  switch (a) {
    case 'tab':
      tab(val);
      break;
    case 'scene':
      scene(val);
      break;
    case 'check':
      check(i);
      break;
    case 'edit':
      s.editDraft = [...s.labels];
      s.view = a;
      break;
    case 'terminal':
    case 'pair':
    case 'privacy':
    case 'forget':
      s.view = a;
      break;
    case 'update':
      tab('today');
      break;
    case 'connect':
      s.online = true;
      tab('today');
      s.feedback = 'Home and Studio paired in this simulation. Hold for a sample question.';
      break;
    case 'disconnect':
      disconnect();
      break;
    case 'fault':
      tab('today');
      s.fault = 'audio';
      s.feedback = 'Try Hold to ask. The simulated mic will return no frames on the next attempt.';
      break;
    case 'switch':
      scene('Chats');
      break;
    case 'new':
      s.view = 'picker';
      s.kind = 'All';
      s.targetQuery = '';
      break;
    case 'kind':
      s.kind = val;
      break;
    case 'filter':
      s.filter = val;
      break;
    case 'chat':
      openChat(i);
      break;
    case 'newchat':
      if (routes[i].blocked) {
        s.reason = routes[i].blocked;
        s.view = 'blocked';
        break;
      }
      const serial = s.chats.filter((c) => c.r === i).length + 1;
      s.chats.push({
        r: i,
        title: (routes[i].kind === 'Models' ? 'Direct chat ' : 'Task ') + serial,
        status: 'Ready',
        turns: [],
      });
      openChat(s.chats.length - 1);
      break;
    case 'review':
      if (chat().status === 'Review') s.view = 'review';
      break;
    case 'allow':
    case 'deny':
      if (s.view === 'review' && chat().status === 'Review') {
        chat().status = 'Done';
        chat().turns.push([
          a === 'allow' ? 'Add once' : 'Decline',
          a === 'allow' ? 'Sample event added.' : 'No event added.',
        ]);
        openChat(s.active);
      }
      break;
    case 'memory':
      s.note = i;
      s.view = 'detail';
      s.lens = 'memory';
      break;
    case 'recall':
      s.lens = 'recall';
      s.feedback = 'Only on your lenses for 12 seconds. Tap to clear sooner. No model call.';
      expire();
      break;
    case 'scan':
    case 'note':
    case 'save':
      s.fromChat = a === 'save';
      s.origin = a === 'scan' ? 'Scan' : a === 'save' ? dest().name : 'Phone';
      s.noteText = a === 'scan' ? 'Booth 412 · West Hall' : a === 'save' ? chat().turns.at(-1)[1] : '';
      s.view = 'compose';
      break;
    case 'pinned':
      showPinned();
      break;
    case 'pin':
      s.pinned = s.pinned === s.note ? -1 : s.note;
      s.feedback = s.pinned >= 0 ? 'Menu → Recall can now show this note without the phone.' : 'Pin removed.';
      break;
    case 'confirm':
      if (s.pinned >= 0) s.pinned++;
      s.note = 0;
      s.tab = 'memory';
      s.view = 'detail';
      s.noteText = '';
      s.feedback = 'Saved to the sample Home Hub. This note stays separate from your chats.';
      break;
    case 'remove':
      if (s.pinned === s.note) s.pinned = -1;
      else if (s.pinned > s.note) s.pinned--;
      s.memory.splice(s.note, 1);
      s.note = 0;
      tab('memory');
      s.feedback = 'Memory copy removed from the sample.';
      break;
    case 'go':
      s.step = 0;
      scene('Go');
      break;
    case 'step':
      s.step = i;
      s.lens = s.base = 'go';
      break;
    case 'prev':
    case 'next':
      if (['record', 'speech', 'thinking'].includes(s.lens)) {
        interrupt();
        s.feedback = 'Sample cancelled.';
      } else swipe(a === 'prev' ? -1 : 1);
      break;
    case 'tap':
      tap();
      break;
    case 'menu':
      interrupt();
      s.lens = 'menu';
      s.choice = 0;
      s.feedback = 'Swipe to choose an action, tap to open it. This simulates the Even contextual menu.';
      break;
    case 'exit':
      interrupt();
      s.lens = 'exit';
      s.choice = 0;
      s.feedback =
        'Simulated Even exit. Swipe to change the choice, then tap. This gesture can never approve an agent action.';
      break;
  }
  render();
}
let pointer = null;
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('[data-do="record"]');
  if (!b || !e.isPrimary || e.button !== 0) return;
  pointer = e.pointerId;
  b.setPointerCapture(pointer);
  start();
});
document.addEventListener('pointerup', (e) => {
  if (pointer === e.pointerId) {
    pointer = null;
    release();
  }
});
document.addEventListener('pointercancel', (e) => {
  if (pointer === e.pointerId) {
    pointer = null;
    interrupt();
    render();
  }
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (!b) return;
  if (b.dataset.do === 'record' && e.detail > 0) return;
  act(b.dataset.do);
});
document.addEventListener('input', (e) => {
  if (e.target.matches('#fields input')) {
    s.editDraft = [...$('fields').querySelectorAll('input')].map((v) => v.value);
  }
  if (e.target.id === 'find') {
    s.query = e.target.value;
    $('results').innerHTML = chatList();
  }
  if (e.target.id === 'targets') {
    s.targetQuery = e.target.value;
    $('routes').innerHTML = targets();
  }
  if (e.target.id === 'draft') s.draft = e.target.value;
  if (e.target.id === 'noteText') s.noteText = e.target.value;
});
document.addEventListener('keydown', (e) => {
  if ($('help').open || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (e.key === 'Escape') {
    interrupt();
    render();
    return;
  }
  if (e.target.matches('input,textarea')) {
    if (e.key === 'Enter' && e.target.id === 'draft') act('send');
    return;
  }
  if (e.key === ' ' && (!e.target.closest('button') || e.target.closest('[data-do="record"]'))) {
    e.preventDefault();
    start();
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    act(e.key === 'ArrowUp' ? 'prev' : 'next');
  }
  if (e.key === 'Enter' && !e.target.closest('button')) act('tap');
});
document.addEventListener('keyup', (e) => {
  if (e.key === ' ' && held) release();
});
function suspend() {
  if (['record', 'speech', 'thinking', 'recall', 'answer'].includes(s.lens)) {
    interrupt();
    renderLens();
    $('hint').textContent = 'Display cleared. Microphone off.';
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend();
});
window.addEventListener('blur', suspend);
reset();
