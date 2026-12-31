#!/usr/bin/env node
/**
 * Build-time checks for er-connect/dist. Runs at the end of `npm run build`, so a
 * deploy that would ship a broken page fails before it gets anywhere near
 * Cloudflare. Also runnable on its own: `npm run check:dist`.
 *
 * What it guards (each one has regressed, or was found missing, before):
 *   - the cross-links to ci.computer (home, BUY /core, DOWNLOAD /download) and the
 *     matching docs page exist as real <a href> elements in the static HTML, in the
 *     404 page and in the JS bundle, and open in the same tab; the Buy / Download
 *     callouts on the 404 carry the same labels and button classes as the hero
 *   - no links to the private GitHub repo, no Google Fonts, no legacy Even Hub host
 *   - SEO and metadata: one title / canonical / og:image, valid JSON-LD, robots.txt,
 *     sitemap.xml, web manifest, 1200x630 OG image, icons
 *   - GA4 is emitted exactly once per page when the build was given a valid G-… ID
 *     (from the environment or a Vite .env file; the output is the source of truth),
 *     and not at all when it was not (idempotent: rebuilding never duplicates tags);
 *     the emitted init never sends the OAuth callback code/state to Google
 *   - the static first-paint shell uses the same button classes as the kit
 *   - the CSP stays strict and bundle output stays under a size budget
 */
import { darkTokens } from '@companionintelligence/tokens';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');

const failures = [];
const fail = (message) => failures.push(message);
const check = (condition, message) => {
  if (!condition) fail(message);
};

function read(path) {
  return readFileSync(path, 'utf8');
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function count(haystack, needle) {
  return haystack.split(needle).length - 1;
}

if (!existsSync(dist)) {
  console.error('check-dist: dist/ does not exist. Run `npm run build` first.');
  process.exit(1);
}

// --- constants from src/links.ts (single source of truth for every URL) -------------
const linksSource = read(join(root, 'src/links.ts'));
const links = Object.fromEntries(
  [...linksSource.matchAll(/^export const (\w+) = '([^']+)';$/gm)].map((m) => [m[1], m[2]]),
);
for (const key of ['CI_SITE_URL', 'BUY_URL', 'DOWNLOAD_URL', 'DOCS_URL', 'SUPPORT_URL', 'PRIVACY_URL', 'TERMS_URL', 'BUY_LABEL', 'DOWNLOAD_LABEL']) {
  check(links[key], `src/links.ts: missing export ${key}`);
}
check(links.BUY_URL === 'https://ci.computer/core', `BUY_URL must be exactly https://ci.computer/core (got ${links.BUY_URL})`);
check(links.DOWNLOAD_URL === 'https://ci.computer/download', `DOWNLOAD_URL must be exactly https://ci.computer/download (got ${links.DOWNLOAD_URL})`);
check(links.CI_SITE_URL === 'https://ci.computer', `CI_SITE_URL must be https://ci.computer (got ${links.CI_SITE_URL})`);

// --- the files that must ship --------------------------------------------------------
const required = [
  'index.html',
  '404.html',
  '_headers',
  'robots.txt',
  'sitemap.xml',
  'site.webmanifest',
  'favicon.ico',
  'assets/favicon.svg',
  'assets/favicon-32.png',
  'assets/apple-touch-icon.png',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/og-image.png',
  'assets/screenshot-chat.webp',
  'assets/screenshot-settings.webp',
];
for (const file of required) check(existsSync(join(dist, file)), `dist/${file} is missing`);
if (failures.length) finish();

const indexHtml = read(join(dist, 'index.html'));
const notFoundHtml = read(join(dist, '404.html'));
const headers = read(join(dist, '_headers'));
const staticFiles = walk(dist).filter((f) => relative(dist, f).startsWith('static'));
const jsFiles = staticFiles.filter((f) => f.endsWith('.js'));
const jsText = jsFiles.map(read).join('\n');
const textAssets = walk(dist).filter((f) => /\.(html|js|css|json|webmanifest|xml|txt)$/.test(f) || f.endsWith('_headers'));
const allText = textAssets.map((f) => `${relative(dist, f)}\n${read(f)}`).join('\n');

// --- cross-links ---------------------------------------------------------------------
const anchorFor = (html, href) =>
  [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]).filter((tag) => tag.includes(`href="${href}"`));

for (const [name, html] of [
  ['index.html', indexHtml],
  ['404.html', notFoundHtml],
]) {
  const home = anchorFor(html, links.CI_SITE_URL);
  check(home.length > 0, `${name}: no <a href="${links.CI_SITE_URL}"> link back to the main site`);
  // BUY and DOWNLOAD on every user-facing page, with the shared labels.
  check(html.includes(`>${links.BUY_LABEL}</a>`), `${name}: BUY link text must be "${links.BUY_LABEL}"`);
  check(html.includes(`>${links.DOWNLOAD_LABEL}</a>`), `${name}: DOWNLOAD link text must be "${links.DOWNLOAD_LABEL}"`);
  for (const key of ['BUY_URL', 'DOWNLOAD_URL', 'DOCS_URL', 'SUPPORT_URL']) {
    check(anchorFor(html, links[key]).length > 0, `${name}: missing <a href="${links[key]}"> (${key})`);
  }
}
for (const key of ['CI_SITE_URL', 'BUY_URL', 'DOWNLOAD_URL', 'DOCS_URL', 'SUPPORT_URL', 'PRIVACY_URL', 'TERMS_URL']) {
  check(anchorFor(indexHtml, links[key]).length > 0, `index.html static shell: missing <a href="${links[key]}"> (${key})`);
  check(jsText.includes(links[key]), `JS bundle: ${links[key]} (${key}) is not in the app`);
}
// BUY and DOWNLOAD must appear at least twice in the static shell: hero callout + footer.
check(anchorFor(indexHtml, links.BUY_URL).length >= 2, 'index.html: expected the BUY callout in both the hero and the footer');
check(anchorFor(indexHtml, links.DOWNLOAD_URL).length >= 2, 'index.html: expected the DOWNLOAD callout in both the hero and the footer');
check(jsText.includes(links.BUY_LABEL) && jsText.includes(links.DOWNLOAD_LABEL), 'JS bundle: callout labels missing');
for (const [name, html] of [
  ['index.html', indexHtml],
  ['404.html', notFoundHtml],
]) {
  for (const tag of [...html.matchAll(/<a\b[^>]*>/g)].map((m) => m[0])) {
    const href = (tag.match(/href="([^"]+)"/) ?? [])[1] ?? '';
    if (/target="_blank"/.test(tag)) {
      check(/rel="[^"]*noopener/.test(tag), `${name}: target=_blank link without rel=noopener: ${tag}`);
      check(!href.startsWith(links.CI_SITE_URL), `${name}: ci.computer links must open in the same tab: ${tag}`);
    }
  }
}

// --- things that must NOT be in the output -------------------------------------------
check(!/github\.com\/companionintelligence/i.test(allText), 'dist links to the private companionintelligence GitHub org (404s for visitors)');
check(!/fonts\.(googleapis|gstatic)\.com/.test(allText), 'dist still references Google Fonts (self-host Manrope instead)');
check(!/evenhub\.evenrealities\.com/.test(allText), 'dist uses the legacy evenhub.evenrealities.com host (use hub.evenrealities.com)');
check(!/Sideload latest|Get on Even Hub|connected to your CI-Hub/.test(allText), 'dist still promises an Even Hub install that does not exist yet');

// --- metadata and SEO ----------------------------------------------------------------
const one = (re, label, html = indexHtml) => {
  const matches = html.match(re) ?? [];
  check(matches.length === 1, `index.html: expected exactly one ${label}, found ${matches.length}`);
  return matches[0];
};
one(/<title>[^<]+<\/title>/g, '<title>');
one(/<link rel="canonical" href="https:\/\/er\.ci\.computer\/"/g, 'canonical');
one(/<meta name="description"/g, 'meta description');
one(/<meta property="og:image" content="https:\/\/er\.ci\.computer\/assets\/og-image\.png"/g, 'og:image');
one(/<meta name="twitter:image" content="https:\/\/er\.ci\.computer\/assets\/og-image\.png"/g, 'twitter:image');
one(/<meta name="twitter:card" content="summary_large_image"/g, 'twitter:card');
one(/<link rel="manifest"/g, 'manifest link');
one(/<script type="application\/ld\+json">/g, 'JSON-LD block');
check(/<meta name="robots" content="noindex"/.test(notFoundHtml), '404.html must be noindex');
check(/<h1\b/.test(indexHtml), 'index.html: static shell must contain an <h1> for crawlers and no-JS visitors');

for (const html of [indexHtml, notFoundHtml]) {
  check(html.includes(`<meta name="theme-color" content="${darkTokens.background.hex}"`),
    'theme-color should use the shared dark background');
  check(!html.includes('<!-- setup-page -->') && !html.includes('<!-- product-links -->'),
    'static page component was not rendered');
}
check(indexHtml.includes(`href="${links.DOCS_INSTALL_URL}"`),
  'index.html: script-blocked visitors need a link to the installation steps');

const jsonLd = (indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) ?? [])[1];
try {
  const doc = JSON.parse(jsonLd);
  const graph = doc['@graph'] ?? [];
  const org = graph.find((n) => n['@type'] === 'Organization');
  check(org && org.logo && Array.isArray(org.sameAs) && org.sameAs.length > 0, 'JSON-LD: Organization needs a logo and sameAs');
  check(graph.some((n) => n['@type'] === 'WebPage'), 'JSON-LD: expected a WebPage node');
  check(!graph.some((n) => n['@type'] === 'SoftwareApplication'), 'JSON-LD: do not declare a SoftwareApplication until there is a public listing');
} catch (error) {
  fail(`JSON-LD does not parse: ${error.message}`);
}

const robots = read(join(dist, 'robots.txt'));
check(/Sitemap:\s*https:\/\/er\.ci\.computer\/sitemap\.xml/.test(robots), 'robots.txt: Sitemap line missing');
const sitemap = read(join(dist, 'sitemap.xml'));
check(sitemap.includes('<loc>https://er.ci.computer/</loc>'), 'sitemap.xml: the home URL is missing');

try {
  const manifest = JSON.parse(read(join(dist, 'site.webmanifest')));
  check(manifest.theme_color === darkTokens.background.hex && manifest.background_color === darkTokens.background.hex,
    'site.webmanifest should match the shared dark background');
  check(manifest.name && manifest.icons?.length >= 2, 'site.webmanifest: needs a name and icons');
  for (const icon of manifest.icons ?? []) check(existsSync(join(dist, icon.src)), `site.webmanifest: icon ${icon.src} does not exist`);
} catch (error) {
  fail(`site.webmanifest does not parse: ${error.message}`);
}

const png = readFileSync(join(dist, 'assets/og-image.png'));
const ogW = png.readUInt32BE(16);
const ogH = png.readUInt32BE(20);
check(ogW === 1200 && ogH === 630, `assets/og-image.png must be 1200x630 (is ${ogW}x${ogH})`);

// --- every root-relative reference resolves to a file --------------------------------
for (const [name, html] of [
  ['index.html', indexHtml],
  ['404.html', notFoundHtml],
]) {
  for (const m of html.matchAll(/\b(?:href|src)="(\/[^"#?]*)/g)) {
    const path = m[1];
    if (path === '/') continue;
    check(existsSync(join(dist, path)), `${name}: ${path} does not exist in dist`);
  }
}
for (const m of jsText.matchAll(/["'`](\/assets\/[\w.-]+\.(?:png|webp|svg))["'`]/g)) {
  check(existsSync(join(dist, m[1])), `JS bundle: ${m[1]} does not exist in dist`);
}

// --- GA4: exactly once per page when the build had a valid ID, not at all when not ----
// The dist output is the source of truth for "was GA configured?": vite.config.ts reads
// GA_MEASUREMENT_ID from the environment AND from .env / .env.local / .env.<mode>, and
// this script must not disagree with it. An explicit GA_MEASUREMENT_ID in the
// environment (CI, the deploy workflow) is additionally cross-checked, so a deploy that
// was meant to ship analytics cannot silently ship without it.
const gaIdRe = /^G-[A-Z0-9]+$/;
const envGaId = process.env.GA_MEASUREMENT_ID ?? '';
const gaLoaderRe = /googletagmanager\.com\/gtag\/js\?id=([^"&]*)"/;
const builtGaId = (indexHtml.match(gaLoaderRe) ?? [])[1] ?? '';
const gaInitPath = join(dist, 'ga-init.js');
const gaBuilt = builtGaId !== '' || existsSync(gaInitPath) || count(indexHtml, 'src="/ga-init.js"') > 0;
const gaExpected = envGaId !== '' ? gaIdRe.test(envGaId) : gaBuilt;
const gaPages = [
  ['index.html', indexHtml],
  ['404.html', notFoundHtml],
];

if (envGaId !== '' && gaIdRe.test(envGaId)) {
  check(builtGaId === envGaId, `GA_MEASUREMENT_ID=${envGaId} is set but index.html ${builtGaId ? `loads ${builtGaId}` : 'has no GA tags'}`);
} else if (envGaId !== '') {
  check(!gaBuilt, `GA_MEASUREMENT_ID is set but is not a valid G-… ID; GA tags must not be emitted`);
}

if (gaExpected) {
  check(gaIdRe.test(builtGaId), `index.html: GA tags present but the measurement ID "${builtGaId}" is not a valid G-… ID`);
  for (const [name, html] of gaPages) {
    const loaders = count(html, 'googletagmanager.com/gtag/js');
    const inits = count(html, 'src="/ga-init.js"');
    check(loaders === 1, `${name}: expected exactly one gtag loader, found ${loaders}`);
    check(inits === 1, `${name}: expected exactly one ga-init.js tag, found ${inits}`);
    check(html.includes(`gtag/js?id=${builtGaId}"`), `${name}: gtag loader does not use ${builtGaId}`);
  }
  check(existsSync(gaInitPath), 'ga-init.js was not emitted');
  if (existsSync(gaInitPath)) {
    const gaInit = read(gaInitPath);
    check(count(gaInit, `gtag('config','${builtGaId}'`) === 1, 'ga-init.js: expected exactly one gtag config call for the built ID');
    checkGaInitPrivacy(gaInit);
  }
  check(jsText.includes('uses Google Analytics'), 'JS bundle: the footer must disclose Google Analytics when GA is enabled');
} else {
  for (const [name, html] of gaPages) {
    check(count(html, 'googletagmanager.com/gtag/js') === 0 && count(html, 'src="/ga-init.js"') === 0, `${name}: GA tags emitted without a valid GA_MEASUREMENT_ID`);
  }
  check(!existsSync(gaInitPath), 'ga-init.js emitted without a valid GA_MEASUREMENT_ID');
  check(!jsText.includes('uses Google Analytics'), 'JS bundle: the footer discloses Google Analytics but GA is not enabled');
}

/**
 * The OAuth redirect lands on /?code=…&state=… and ga-init.js runs before the app can
 * scrub the address bar, so the config call must set a page_location without them.
 * Run the real emitted file against such a URL and inspect what it queues for gtag.js.
 */
function checkGaInitPrivacy(source) {
  const run = (href) => {
    const url = new URL(href);
    const sandbox = {
      location: { href: url.href, origin: url.origin, pathname: url.pathname },
      URL,
      Date,
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(source, sandbox);
    const config = [...sandbox.dataLayer].map((args) => [...args]).find((args) => args[0] === 'config');
    return config?.[2]?.page_location;
  };
  const secret = 'SECRETCODE123';
  const callbacks = [
    `https://er.ci.computer/?code=${secret}&state=STATE456`,
    `https://er.ci.computer/?state=STATE456&error=access_denied&error_description=${secret}`,
    `https://er.ci.computer/?iss=https%3A%2F%2Fhub.ci.computer&code=${secret}&state=STATE456#frag`,
  ];
  for (const callback of callbacks) {
    const sent = run(callback);
    check(typeof sent === 'string', `ga-init.js: config call has no page_location, so GA would read the raw URL (${callback})`);
    if (typeof sent !== 'string') continue;
    check(!/[?&](code|state|error|error_description|iss)=/.test(sent) && !sent.includes(secret), `ga-init.js: page_location still carries OAuth callback parameters: ${sent}`);
    check(sent.startsWith('https://er.ci.computer/'), `ga-init.js: page_location lost the page address: ${sent}`);
  }
  const campaign = run('https://er.ci.computer/?utm_source=ci&utm_medium=site&code=SECRETCODE123');
  check(campaign === 'https://er.ci.computer/?utm_source=ci&utm_medium=site', `ga-init.js: should keep utm_* parameters for campaign attribution and drop code (got ${campaign})`);
  check(run('https://er.ci.computer/') === 'https://er.ci.computer/', 'ga-init.js: a plain URL must be reported unchanged');
}

// --- headers / CSP -------------------------------------------------------------------
const csp = (headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m) ?? [])[1] ?? '';
check(csp.length > 0, '_headers: no Content-Security-Policy');
const directive = (name) => (csp.match(new RegExp(`(?:^|;)\\s*${name}\\s+([^;]+)`)) ?? [])[1] ?? '';
const scriptSrc = directive('script-src');
check(scriptSrc.length > 0, "_headers: CSP has no script-src");
check(!/'unsafe-inline'|'unsafe-eval'/.test(scriptSrc), "_headers: script-src must not allow 'unsafe-inline' or 'unsafe-eval'");
check(/https:\/\/www\.googletagmanager\.com/.test(scriptSrc), '_headers: script-src must allow googletagmanager (GA4)');
check(/https:\/\/www\.google-analytics\.com/.test(directive('img-src')), '_headers: img-src must allow google-analytics (GA4 beacons)');
check(/frame-ancestors 'none'/.test(csp) && /base-uri 'none'/.test(csp), "_headers: CSP must keep frame-ancestors 'none' and base-uri 'none'");
check(/^\s*Strict-Transport-Security:\s*max-age=\d{7,}/m.test(headers), '_headers: Strict-Transport-Security missing');
check(/\/static\/\*\s*\n\s*Cache-Control:[^\n]*immutable/.test(headers), '_headers: /static/* must be cached as immutable');

// --- bundle budget -------------------------------------------------------------------
// The CI icons package re-exports all of lucide-react unless vite.config.ts strips that
// statement; without it the JS is ~1.2 MB. Keep a hard budget so a regression is loud.
const jsBytes = jsFiles.reduce((sum, f) => sum + statSync(f).size, 0);
const budget = 650 * 1024;
check(jsBytes <= budget, `JS bundle is ${(jsBytes / 1024).toFixed(0)} KB, over the ${(budget / 1024).toFixed(0)} KB budget (see slimIconsPackage in vite.config.ts)`);
for (const file of staticFiles.filter((f) => f.endsWith('.woff2'))) {
  check(statSync(file).size < 60 * 1024, `${relative(dist, file)} is larger than expected for a Latin subset`);
}
const assetBytes = (name) => statSync(join(dist, 'assets', name)).size;
for (const name of ['screenshot-chat.webp', 'screenshot-settings.webp']) {
  check(assetBytes(name) < 100 * 1024, `assets/${name} should stay under 100 KB`);
}

// --- static shell uses the kit's own button classes ----------------------------------
try {
  const { buttonVariants } = await import('@companionintelligence/ui');
  // React escapes characters in Tailwind selectors such as [&>svg]. Compare
  // the serialized attribute on the actual destination, including those escapes.
  function checkButton(html, href, options, label) {
    const sample = renderToStaticMarkup(createElement('a', { className: buttonVariants(options) }));
    const [attribute] = sample.match(/class="[^"]+"/);
    check(anchorFor(html, href).some((tag) => tag.includes(attribute)),
      `${label} classes drifted from the kit's buttonVariants`);
  }
  for (const [name, html] of [['index.html', indexHtml], ['404.html', notFoundHtml]]) {
    checkButton(html, links.BUY_URL, { variant: 'default' }, `${name}: BUY`);
    checkButton(html, links.DOWNLOAD_URL, { variant: 'outline' }, `${name}: DOWNLOAD`);
  }
  checkButton(indexHtml, links.DOCS_URL, { variant: 'default', size: 'sm' }, 'index.html: header Docs');
} catch (error) {
  fail(`could not load @companionintelligence/ui to compare button classes: ${error.message}`);
}

finish();

function finish() {
  if (failures.length) {
    console.error(`\ncheck-dist: ${failures.length} problem(s)\n`);
    for (const message of failures) console.error(`  x ${message}`);
    console.error('');
    process.exit(1);
  }
  console.log(`check-dist: ok (${jsFiles.length} JS files, ${(jsFiles.reduce((s, f) => s + statSync(f).size, 0) / 1024).toFixed(0)} KB; GA4 ${gaExpected ? `enabled (${builtGaId})` : 'off'})`);
}
