export const esc = (v: unknown) =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const icons: Record<string, string> = {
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
export const icon = (name: string, w = 22) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="' +
  w +
  '" height="' +
  w +
  '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[name] +
  '"/></svg>';
export const btn = (action: string, html: string, cls = '', label = '') =>
  '<button data-do="' +
  action +
  '" class="' +
  cls +
  '"' +
  (label ? ' aria-label="' + esc(label) + '"' : '') +
  '>' +
  html +
  '</button>';
export const info = (head: string, body: string) =>
  '<div class="notice"><strong>' + head + '</strong><p>' + body + '</p></div>';
export const short = (v: string, n = 25) =>
  Array.from(v).length > n
    ? Array.from(v)
        .slice(0, n - 3)
        .join('') + '...'
    : v;
const iconBox = (name: string) => '<span class="iconbox">' + icon(name, 20) + '</span>';
export const line = (action: string, im: string, head: string, sub = '', tag = '') =>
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
export const flag = (v: string) =>
  '<span class="flag ' + (v === 'Review' ? 'caution' : '') + '">' + esc(v) + '</span>';
export const back = (action: string, title: string) =>
  '<div class="split header">' +
  btn(action, icon('back', 19), 'back', 'Back') +
  '<b>' +
  title +
  '</b><span class="spacer"></span></div>';
export const cap = (v: string) => '<div class="kicker caption">' + v + '</div>';
export const toggle = (values: string[], key: string, action: string) =>
  '<div class="filter">' +
  values
    .map(
      (v) =>
        '<button data-do="' + action + ':' + v + '" aria-pressed="' + (key === v) + '">' + v + '</button>',
    )
    .join('') +
  '</div>';
export function panorama(n: number, done: number) {
  // A topographic sunrise. The sun rises with checklist progress.

  const sun = (done / n) * 36;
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
