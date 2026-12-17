// node catalog.mjs <output_html> — reads the adjacent studies and AI project notes.
// Font files from an existing app install are optional. No package install required.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const output = process.argv[2];
if (!output?.endsWith('.html')) throw Error('Usage: node catalog.mjs <output_html>');
const file = name => new URL(name, import.meta.url);
const read = name => readFileSync(file(name), 'utf8');
const even = read('even-apps.md');
const other = read('other-glasses.md');
const matrix = read('even-ai-matrix.md');
const catalogue = existsSync(file('even-catalogue.md')) ? read('even-catalogue.md') : null;
const catalogueIntro = catalogue?.split(/^## /m, 1)[0].replace(/^# .+$/m, '').trim();
const catalogueDate = catalogueIntro?.match(/\d+ [A-Z][a-z]+ \d{4}|\d{4}-\d{2}-\d{2}/)?.[0];
const date = even.match(/\d+ [A-Z][a-z]+ \d{4}/)?.[0];
if (!date || !other.includes(date)) throw Error('Check source dates before combining these reports.');

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const link = /\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g;
function inline(markdown) {
  return escape(markdown).replace(link, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
}
function sections(md, level) {
  return md.split(new RegExp('^#{' + level + '} ', 'm')).slice(1).map(text => {
    const [title, ...body] = text.trim().split('\n');
    return [title, body.join('\n').trim()];
  });
}
const report = Object.fromEntries(sections(even, 2));
const groups = [];
const sources = {
  all: 'All entries', native: 'Native Even',
  ...(catalogue !== null ? { live: 'Live catalogue' } : {}), store: 'Store & publishers',
  review: 'G2 project reviews', other: 'Other glasses', index: 'Community links', ai: 'AI project notes',
};
const compactSources = { ...sources, store: 'Store guides', review: 'G2 reviews', index: 'Community', ai: 'AI notes' };
const table = md => md.split('\n').filter(line => line.startsWith('|')).slice(2)
  .map(line => line.slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|')));
function group(source, title, rows, expected, notes = false) {
  const width = notes ? 4 : source === 'index' ? 1 : 3;
  if (!rows.length || (expected && rows.length !== Number(expected)) ||
    rows.some(cells => cells.length !== width || cells.some(cell => !cell))) {
    throw Error('Check the source table or list for ' + title);
  }
  groups.push({ source, title, rows, notes });
}
group('native', sources.native, table(report['Native Even experiences']));
const listings = new Set();
if (catalogue !== null) {
  for (const [heading, body] of sections(catalogue, 2)) {
    const rows = table(body);
    group('live', heading, rows);
    for (const [name] of rows) {
      const href = [...name.matchAll(link)][0]?.[2];
      if (!href || !/^https:\/\/hub\.evenrealities\.com\/catalogue\/[^/?#]+\/?$/.test(href)) {
        throw Error('Check the Even Hub catalogue URL for ' + name);
      }
      const id = new URL(href).pathname.split('/')[2];
      if (listings.has(id)) throw Error('Duplicate catalogue entry ' + id);
      listings.add(id);
    }
  }
  if (!listings.size || !catalogueIntro) throw Error('Missing catalogue coverage or listings.');
}
group('store', sources.store, table(report['Store and publisher references']));
group('review', sources.review, table(report['Projects worth reading before implementation']));
for (const [heading, body] of sections(other, 2)) {
  if (!body.includes('| ---')) continue;
  const [title, expected] = heading.split(' · ');
  group('other', title, table(body), expected);
}
// Join by the first evidence URL. A mention in a comparison is not another
// index entry. Fail on stale or duplicate rows rather than silently dropping data.
const profiles = new Map();
for (const [heading, body] of sections(matrix, 2)) {
  for (const row of table(body)) {
    const url = [...row[0].matchAll(link)][0]?.[2];
    if (!url || profiles.has(url)) throw Error('Missing or repeated project in ' + heading + ': ' + row[0]);
    profiles.set(url, row);
  }
}
const projects = new Set();
const indexGroups = sections(report['Community project index'], 3);
for (const [index, [heading, body]] of indexGroups.entries()) {
  const notes = index < 4; // The four AI sections in the community list.
  const rows = [...body.matchAll(link)].map(([full, , url]) => {
    if (projects.has(url)) throw Error('Duplicate index entry ' + url);
    if (notes !== profiles.has(url)) throw Error('Check AI project coverage for ' + url);
    projects.add(url);
    return profiles.get(url) ?? [full];
  });
  group('index', heading.replace(/ \(\d+\)$/, ''), rows, heading.match(/\((\d+)\)$/)?.[1], notes);
}
for (const url of profiles.keys()) if (!projects.has(url)) throw Error('Unmatched AI project ' + url);
const reviews = groups.filter(g => !['index', 'live'].includes(g.source)).reduce((n, g) => n + g.rows.length, 0);
const liveScope = listings.size ? '<h3>Live catalogue · ' + listings.size + ' listings</h3><p>'
  + inline(catalogueIntro) + '</p><p>This snapshot covers selected listings. Some also appear in other sources. Versions and availability can change.</p>' : '';
const scope = table(report.Scope).map(([name, details]) =>
  '<h3>' + inline(name) + '</h3><p>' + inline(details) + '</p>').join('');
const projectScope = sections(matrix, 2)[0][1].split('\n\n').map(p => '<p>' + inline(p) + '</p>').join('');
const limits = Object.fromEntries(sections(other, 2))['Coverage limits'].split(' See [')[0];
const groupPages = groups.map(renderGroup);
const firstProject = groups.findIndex(g => g.source === 'index');
const font = '../../ci-glasses-app/node_modules/@fontsource-variable/manrope/';
const woff = file(font + 'files/manrope-latin-wght-normal.woff2');
const embedded = existsSync(woff) && existsSync(file(font + 'LICENSE'))
  ? '/* ' + read(font + 'LICENSE') + ' */\n@font-face{font-family:Manrope;font-weight:200 800;src:url(data:font/woff2;base64,'
    + readFileSync(woff).toString('base64') + ') format("woff2");font-display:swap}' : '';

function renderGroup({ source, title, rows, notes }, index) {
  const isIndex = source === 'index';
  const content = rows.map(([name, feature, third, fourth]) => {
    if (isIndex && !notes) {
      const url = new URL(name.match(/\]\((.+)\)$/)[1]);
      return '<li class="entry">' + inline(name) + '<small>' + escape(url.pathname.split('/')[1]) + '</small></li>';
    }
    const label = name.replace(link, '$1');
    const project = notes || source === 'live' ? [...name.matchAll(link)][0][0] : name;
    const evidence = name.slice(project.length).replace(/^ · /, '');
    const heading = inline(project) + (evidence ? '<small>' + inline(evidence) + '</small>' : '');
    const boundary = notes ? '<small>Processing</small><p class="boundary">' + inline(third) + '</p>' : '';
    return '<li class="entry row ' + (notes ? 'profile' : 'review')
      + '"><div class="name"><button class="pin" aria-pressed="false" aria-label="Compare '
      + escape(label) + '" title="Add to comparison"></button><h3>' + heading
      + '</h3></div><div><p class="observed">' + inline(feature) + '</p>' + boundary
      + '</div><p class="decision">' + inline(fourth ?? third) + '</p></li>';
  }).join('\n');
  return '<section class="group" data-source="' + source + '" data-id="' + index + '"' + (notes ? ' data-notes' : '') + '><h2>'
    + (['live', 'other', 'index'].includes(source) ? '<small>' + sources[notes ? 'ai' : source]
      + (source === 'live' && catalogueDate ? ' · ' + catalogueDate : '') + '</small>' : '')
    + escape(title) + ' <span>' + rows.length + '</span></h2><ul class="'
    + (isIndex && !notes ? 'projects' : 'reviews') + '">' + content + '</ul></section>';
}

// Everything below runs locally inside the generated file.
function guide() {
  const el = id => document.getElementById(id);
  const q = el('query');
  const source = el('source');
  const section = el('section');
  const privacy = el('privacy');
  const buttons = [...document.querySelectorAll('[data-filter]')];
  const normalize = s => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[-_]/g, ' ');
  const topics = /\b(privac\w*|private|permissions?|retention|retain\w*|audio|record\w*|captur\w*|listening|mic|microphone|voiceprints?|consent|opt[- ]in|personaliz\w*|cloud|memory|offline|local|shar\w*|backup|deletion|storage|transcripts?|on.device|context|remote|credentials?)\b/i;
  const groups = [...document.querySelectorAll('.group')].map(node => ({
    node, source: node.dataset.source, notes: node.hasAttribute('data-notes'),
    rows: [...node.querySelectorAll('.entry')].map(item => ({
      item, text: normalize(item.textContent + ' ' + [...item.querySelectorAll('a')].map(a => a.href).join(' ')),
      data: item.classList.contains('profile') || (item.classList.contains('review') &&
        topics.test(item.querySelector('.observed').textContent + ' ' + item.querySelector('.decision').textContent)),
    })),
  }));
  function update() {
    const terms = normalize(q.value).trim().split(/\s+/);
    const count = { all: 0 };
    let reviews = 0, listings = 0, links = 0;
    for (const group of groups) {
      const active = source.value === 'all' || source.value === group.source || (source.value === 'ai' && group.notes);
      const option = section.querySelector('[value="' + group.node.dataset.id + '"]');
      option.hidden = !active;
      option.disabled = !active;
      let hits = 0;
      for (const row of group.rows) {
        const match = (!privacy.checked || row.data) && terms.every(t => row.text.includes(t));
        row.item.hidden = !match;
        if (match) hits++;
      }
      count[group.source] = (count[group.source] || 0) + hits;
      if (group.notes) count.ai = (count.ai || 0) + hits;
      count.all += hits;
      group.node.hidden = !active || !hits || (section.value !== '' && section.value !== option.value);
      group.node.querySelector('h2 span').textContent = hits;
      if (!group.node.hidden) {
        if (group.source === 'index') links += hits;
        else if (group.source === 'live') listings += hits;
        else reviews += hits;
      }
    }
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', String(source.value === btn.dataset.filter));
      btn.querySelector('span').textContent = count[btn.dataset.filter] || 0;
    }
    const plural = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
    el('count').textContent = [reviews && plural(reviews, 'comparison'),
      listings && plural(listings, 'live listing'), links && plural(links, 'project link')]
      .filter(Boolean).join('  ·  ') || 'No matches';
    el('empty').hidden = !!(reviews || listings || links);
    el('labels').hidden = !(reviews || listings);
    el('reset').hidden = !(q.value || source.value !== 'all' || section.value || privacy.checked);
  }
  function selectSource(id) {
    source.value = id;
    section.value = '';
    update();
  }
  const reset = () => {
    q.value = '';
    privacy.checked = false;
    selectSource('all');
    q.focus();
  };
  for (const btn of buttons) btn.onclick = () => selectSource(btn.dataset.filter);
  source.onchange = () => selectSource(source.value);
  section.onchange = privacy.onchange = q.oninput = update;
  el('reset').onclick = el('again').onclick = reset;
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.altKey && !event.metaKey && !document.querySelector('dialog[open]') && document.activeElement !== q) {
      event.preventDefault();
      q.focus();
    }
  });
  const picks = new Set();
  function showPicks() {
    for (const btn of document.querySelectorAll('.pin')) {
      const active = picks.has(btn);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = !active && picks.size === 2;
      btn.title = active ? 'Remove from comparison' : 'Add to comparison';
    }
    el('tray').hidden = !picks.size;
    el('compare').disabled = picks.size !== 2;
    el('pickCount').textContent = picks.size === 2 ? '2 selected' : 'Choose one more';
  }
  for (const btn of document.querySelectorAll('.pin')) {
    btn.onclick = () => {
      if (picks.has(btn)) picks.delete(btn);
      else if (picks.size < 2) picks.add(btn);
      showPicks();
    };
  }
  el('clear').onclick = () => { picks.clear(); showPicks(); };
  el('compare').onclick = () => {
    const columns = [...picks].map(btn => {
      const article = document.createElement('article');
      const row = btn.closest('.entry');
      for (const [key, label] of [['h3', 'Source'], ['.observed', 'Interaction'], ['.boundary', 'Processing'], ['.decision', 'Limit & G2 lesson']]) {
        const details = row.querySelector(key);
        if (!details) continue;
        const title = document.createElement('small');
        title.textContent = key === 'h3' && row.closest('.group').dataset.source === 'live' ? 'Live catalogue' : label;
        article.append(title, details.cloneNode(true));
      }
      return article;
    });
    el('pair').replaceChildren(...columns);
    el('comparison').showModal();
  };
  el('about').onclick = () => el('scope').showModal();
  for (const btn of document.querySelectorAll('.close')) btn.onclick = () => btn.closest('dialog').close();
  update();
}
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Smart glasses field guide · Companion</title>
<style>
${embedded}
*{box-sizing:border-box}
[hidden]{display:none!important}
:root{--paper:#f1f5f0;--ink:#0a2626;--accent:#0a6358;--sub:#45615c;--rule:#c7d8cf;--wash:#deede4;--heat:#ff561e}
body{margin:auto;background:var(--paper);color:var(--ink);font:530 15px/1.52 Manrope,system-ui,sans-serif;max-width:1440px;padding:0 clamp(20px,5vw,74px) 84px}
h1,h2,h3,p,ul{margin:0}
h1,h2,h3{line-height:1.2;text-wrap:pretty}
h1{font-weight:730;letter-spacing:-.059em;font-size:clamp(38px,4.65vw,70px);line-height:1.05}
h2{font-size:23px;letter-spacing:-.04em}
h3,.name{font-size:16px;font-weight:720;line-height:1.4;letter-spacing:-.018em}
p,li,h3{overflow-wrap:anywhere}
a{color:var(--accent);text-underline-offset:.17em;text-decoration-color:#80aca5}
a:hover{text-decoration-thickness:2px;color:var(--ink)}
a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
a:after{content:'↗';font:640 .78em/1 system-ui;margin-left:.15em;display:inline-block}
button,input,select{font:inherit;color:inherit;min-width:0}
button,select{background:none;border:none;cursor:pointer;min-height:40px;font-weight:720;touch-action:manipulation}
button{padding:0}
button:hover{color:var(--accent)}
button:disabled{opacity:.48;cursor:default}
button svg{vertical-align:middle}
small,#labels{display:block;color:var(--sub);font-size:11px;letter-spacing:.105em;text-transform:uppercase;font-weight:790;line-height:1.45}
header,.brand,.mast,.search,.summary,.flex,.group h2,dialog header,#tray,.scope-btn{display:flex;align-items:center;gap:12px}
header,.mast,.summary,dialog header{justify-content:space-between}
header{padding:17px 0;border-bottom:1px solid var(--rule)}
.brand{font-size:20px;letter-spacing:-.05em;font-weight:800;gap:8px}
.brand span{border-left:1px solid var(--rule);padding-left:17px;margin-left:9px;color:var(--sub);font-size:15px;letter-spacing:-.02em;font-weight:650}
.scope-btn{font-size:14px;color:var(--accent);gap:8px}
.mast{margin:clamp(26px,4vw,56px) 0 34px}
.mast small{margin-bottom:13px}
.mast small:before{content:'';display:inline-block;width:7px;height:7px;background:var(--heat);border-radius:50%;margin-right:8px}
.mast p{margin-top:16px;max-width:62ch;color:var(--sub);font-size:clamp(15px,1.28vw,18px);line-height:1.53}
.drawing{width:28%;max-width:330px;flex:none}
main{display:grid;grid-template-columns:clamp(185px,18.8vw,248px) minmax(0,1fr);gap:clamp(25px,4.1vw,60px)}
aside{align-self:start;position:sticky;top:16px;padding-top:15px;font-size:14px}
nav{margin:10px 0 20px}
nav button{display:flex;width:100%;justify-content:space-between;align-items:center;gap:6px;text-align:left;margin:2px -10px;padding:6px 10px;color:var(--sub);border-radius:7px}
nav button[aria-pressed=false]:hover{background:var(--wash)}
nav span{font-variant-numeric:tabular-nums;font-size:13px}
nav [data-filter=ai]{padding-left:24px;font-size:13px}
nav [data-filter=ai]:before{content:'↳';font-size:16px}
nav [data-filter=ai] span{margin-left:auto}
nav [aria-pressed=true]{background:var(--ink);color:var(--paper)}
#source{display:none}
select{border:1px solid #9cb9b0;border-radius:8px;padding:8px 9px;width:100%;margin:9px 0}
.privacy{display:flex;align-items:center;gap:8px;min-height:44px;font-weight:710;cursor:pointer}
.privacy input{width:18px;height:18px;accent-color:var(--accent);margin:0}
.tips{color:var(--sub);font-size:13px;line-height:1.55;margin:8px 12px 0 0}
.search{padding:0 17px;background:#fbfdfa;border:1px solid #92b2a8;border-radius:11px;color:var(--sub)}
.search:focus-within{box-shadow:0 0 0 2px var(--accent)}
.search input{flex:1;border:none;background:none;outline:none;font-size:16px;color:var(--ink);height:53px}
.search input::placeholder{color:var(--sub)}
kbd{border:1px solid var(--rule);padding:2px 8px;border-radius:5px;font:600 14px Manrope,system-ui}
.tools{background:var(--paper);position:sticky;top:0;z-index:2;padding-top:6px}
.summary{min-height:49px;color:var(--sub);font-size:14px;font-weight:650}
#reset{flex:none}
#reset,#again{color:var(--accent);text-decoration:underline;text-underline-offset:3px}
.row,#labels{display:grid;grid-template-columns:1.02fr 1.4fr 1.45fr;gap:clamp(16px,2.4vw,36px)}
#labels{position:sticky;top:109px;background:var(--ink);padding:12px 14px;color:#e2efe8;letter-spacing:.08em}
.group h2{padding:21px 14px 17px;border-bottom:1px solid var(--rule);display:grid;grid-template-columns:minmax(0,max-content) auto;gap:6px 12px}
.group h2 span{font-size:15px;color:var(--sub);font-weight:610;letter-spacing:0}
.group h2 small{grid-column:1/-1;color:var(--accent)}
ul{padding:0;list-style:none}
.row{font-size:14px;padding:19px 14px 22px;border-bottom:1px solid var(--rule)}
.row:has(.pin[aria-pressed=true]){background:var(--wash)}
.row small,#pair h3 small{margin:9px 0 2px}
.profile .decision:before{content:'For Companion';display:block;font-size:11px;text-transform:uppercase;letter-spacing:.09em;font-weight:790;margin-bottom:3px}
.boundary{color:var(--sub)}
.name{display:flex;flex-direction:column;align-items:start;gap:12px}
.name h3{order:-1;min-width:0;max-width:100%}
.pin{font-size:12px;display:flex;align-items:center;gap:6px;color:var(--sub);min-height:27px}
.pin:before{display:inline-grid;place-items:center;content:'+';font:500 16px/1 system-ui;border:1px solid #9bb8af;border-radius:50%;width:19px;height:19px}
.pin:after{content:'Compare'}
.pin[aria-pressed=true]:before{content:'✓';background:var(--accent);color:var(--paper);border-color:var(--accent)}
.pin[aria-pressed=true]:after{content:'Selected'}
.decision{color:var(--accent)}
.projects{display:grid;grid-template-columns:1fr 1fr;gap:0 30px}
.projects li{padding:13px 14px;border-bottom:1px solid var(--rule)}
.projects a{font-weight:720}
.projects small{font-size:12px;letter-spacing:0;text-transform:none;font-weight:530;margin-top:2px}
.directory{background:var(--ink);color:var(--paper);font-size:14px;padding:13px 14px}
#index:not(:has(.group:not([hidden]))){display:none}
li{scroll-margin-top:164px}
#empty{padding:32px 0;line-height:2}
#tray{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:3;max-width:calc(100% - 20px);background:var(--ink);color:var(--paper);padding:10px 16px;border-radius:12px;font-size:14px;white-space:nowrap}
#tray button{color:inherit}
#tray #compare{background:var(--paper);color:var(--ink);padding:6px 14px;border-radius:7px}
#clear{text-decoration:underline;text-underline-offset:3px}
dialog{width:min(700px,93vw);max-height:88svh;overflow:auto;border:none;background:var(--paper);color:var(--ink);border-radius:16px;padding:0 clamp(20px,3vw,40px) 34px}
dialog::backdrop{background:#092825a8}
dialog header{position:sticky;top:0;background:var(--paper);margin-bottom:20px}
dialog h3{margin:20px 0 6px}
.close{font:500 26px/1 system-ui;width:40px;flex:none}
#comparison{width:min(880px,93vw)}
#pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px}
#pair h3{margin:0}
#pair small{margin:22px 0 6px}
#pair small:first-child{margin-top:0}
@media(max-height:550px){aside{position:static}}
@media(max-width:930px){
main{display:flex;flex-direction:column;gap:14px}
aside{position:static;padding:0;display:grid;align-items:center;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:10px;width:100%}
nav,aside small,.tips,kbd{display:none}
#source{display:block}select{margin:0}
.mast{margin-bottom:23px}
.row,#labels{gap:19px}
}
@media(max-width:680px){
body{padding-inline:18px}
header{padding:12px 0}
.brand{font-size:17px}.brand span,.drawing,#labels,.scope-btn svg{display:none}
aside{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 9px}
.privacy{grid-column:1/-1;min-height:35px}
main{gap:0}
.search input{height:44px}
.summary{font-size:13px;min-height:43px}
.tools{border-bottom:1px solid var(--rule)}
.group h2{font-size:20px;padding:17px 0 13px}
.row{display:flex;flex-direction:column;gap:10px;padding:18px 0}
.name{flex-direction:row;justify-content:space-between}
.pin{min-height:36px}
.decision:before{content:'G2 consideration';display:block;font-size:11px;text-transform:uppercase;letter-spacing:.09em;font-weight:790;margin-bottom:3px}
.projects,#pair{grid-template-columns:minmax(0,1fr)}
.projects li{padding-inline:0}
#tray{font-size:13px;gap:10px;padding:8px 12px}
}
@media(prefers-reduced-motion:no-preference){dialog[open]{animation:show .18s ease-out}@keyframes show{from{opacity:.3;transform:translateY(8px)}}}
</style>
</head><body>
<header>
<div class="brand"><svg viewBox="0 0 40 40" width="35" height="35" fill="none" stroke="currentColor" stroke-width="2.8" aria-hidden="true"><circle cx="20" cy="20" r="15"/><ellipse cx="20" cy="20" rx="8" ry="15" transform="rotate(37 20 20)"/><circle fill="currentColor" cx="31" cy="10" r="3"/></svg>Companion <span>Even G2</span></div>
<button class="scope-btn" id="about"><svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="9" cy="9" r="7.5"/><path d="M9 8v5M9 5v1.5"/></svg>About the research</button>
</header>
<div class="mast">
<div><small>Field notes · ${date}</small>
<h1>Smart glasses field guide</h1>
<p>Explore how wearers choose an agent, follow a task and control what they share. Compare two entries to see what could work on G2.</p></div>
<svg class="drawing" viewBox="0 0 356 145" fill="none" stroke="#0a6358" aria-hidden="true">
<g stroke-width="1.2" opacity=".34" stroke-dasharray="2 5"><path d="M4 70H350M94 20V135M253 20V135"/><circle cx="94" cy="70" r="59"/><circle cx="253" cy="70" r="59"/></g>
<g stroke-width="3.5" stroke-linejoin="round">
<path d="M22 45Q82 24 155 43Q162 45 160 60L154 86Q149 112 119 115L79 117Q45 116 40 87L35 63L23 59Z"/>
<path d="M334 45Q274 24 201 43Q194 45 196 60L202 86Q207 112 237 115L277 117Q311 116 316 87L321 63L333 59Z"/>
<path d="M160 56Q178 42 196 56M158 66Q178 51 198 66"/>
</g>
<path d="M47 54Q85 42 146 53M309 54Q271 42 210 53" stroke-width="1.2"/>
<circle cx="286" cy="69" r="4.5" fill="#ff561e" stroke="none"/>
<path d="M229 69h43m-43 9h32m-32 9h20" stroke-width="3.5" stroke-linecap="round"/>
</svg></div>
<main>
<aside aria-label="Filters">
<small>Browse by source</small>
<nav aria-label="Sources">${Object.entries(sources).map(([id, name]) => '<button data-filter="' + id + '">' + name + '<span></span></button>').join('')}</nav>
<select id="source" aria-label="Source">${Object.entries(compactSources).map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('')}</select>
<small>Group</small>
<select id="section" aria-label="Group"><option value="">All groups</option>${groups.map((g, i) => '<option value="' + i + '">' + escape(g.title) + '</option>').join('')}</select>
<label class="privacy"><input id="privacy" type="checkbox">Data &amp; privacy</label>
<p class="tips">Find privacy terms in comparisons and show AI notes, including gaps in processing details.</p>
<p class="tips">The ${profiles.size} AI projects are part of the ${projects.size} community links. Sources can overlap. Source links open online.</p>
</aside>
<div>
<div class="tools">
<label class="search"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg><input type="search" autocomplete="off" id="query" aria-label="Search guide" placeholder="Find an app, task or agent"><kbd>/</kbd></label>
<div class="summary"><output id="count" aria-live="polite"></output><button id="reset" hidden>Reset filters</button></div>
</div>
<div id="empty" hidden><h2>No results in this selection</h2><p>Try a shorter name or broaden the source.</p><button id="again">Show all entries</button></div>
<div><div id="labels"><span>Reference</span><span>Interaction</span><span>Limit &amp; G2 lesson</span></div>
${groupPages.slice(0, firstProject).join('\n')}</div>
<div id="index">
<p class="directory">Of ${projects.size} project links, ${profiles.size} include AI notes. Check the evidence under each project name. A local bridge can still call a remote model.</p>
${groupPages.slice(firstProject).join('\n')}</div>
</div></main>
<div id="tray" hidden><span id="pickCount" role="status"></span><button id="clear">Clear</button><button id="compare">Compare</button></div>
<dialog id="comparison" aria-labelledby="compareTitle"><header><h2 id="compareTitle">Side by side</h2><button class="close" aria-label="Close comparison">×</button></header><div id="pair"></div></dialog>
<dialog id="scope" aria-labelledby="scopeTitle">
<header><h2 id="scopeTitle">About the research</h2><button class="close" aria-label="Close details">×</button></header>
<p>${inline(even.split('\n')[2])} The same app may appear in several comparisons. The community appendix is a separate discovery list. Links point to external sources. Searches and selections stay in this page, with no network requests or saved history.</p>
${liveScope}
${scope}
<h3>AI project notes</h3>${projectScope}
<h3>Other glasses</h3><p>${inline(other.split('\n')[2])}</p>
<h3>Coverage limits</h3><p>${inline(limits)}</p>
<h3>G2 interaction constraints</h3><p>${inline(report['Rendering and controls'])}</p>
<h3>Data and privacy</h3><p>The filter includes all ${profiles.size} AI project notes because each describes processing or identifies missing information. It also matches terms about recording, sharing, permissions, transcripts, memory and processing in the ${reviews} comparisons${listings.size ? ' and ' + listings.size + ' live listings' : ''}. Absence of a match tells you nothing about a product’s privacy. Verify the selected provider, storage and retention before using personal data.</p>
</dialog>
<script>(${guide.toString()})();</script>
</body></html>`;
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, html);
console.log('Generated', output, 'with', reviews, 'comparisons,', listings.size, 'live listings and', projects.size, 'project links including', profiles.size, 'AI notes.');
