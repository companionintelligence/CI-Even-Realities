// npm run build:routines && node scripts/check-routines-browser.mjs
// Use a local Playwright installation (1.48 or newer) and
// its Chromium binary (NODE_PATH can point to an external node_modules).
// Optional ROUTINES_SCREENSHOTS points to the destination for synthetic PNGs.
// The host, storage and G2 gestures are simulated. No HTTP listener is opened.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventSourceType as Source, OsEventTypeList as OS } from '@evenrealities/even_hub_sdk';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../routines/dist/', import.meta.url));
const origin = 'http://127.0.0.1';
const screenshots = process.env.ROUTINES_SCREENSHOTS;
assert.ok(existsSync(resolve(root, 'index.html')), 'Run npm run build:routines first');

function installHost() {
  window.lens = {};
  window.flutter_inappwebview = {
    async callHandler(name, request) {
      const { method, data } = JSON.parse(request);
      if (name === 'evenAppMessage') {
        switch (method) {
          case 'getLocalStorage': return sessionStorage.getItem(data.key) ?? '';
          case 'setLocalStorage':
            sessionStorage.setItem(data.key, data.value);
            return true;
          case 'createStartUpPageContainer':
          case 'rebuildPageContainer':
            window.lens = Object.fromEntries(data.textObject.map(t => [t.containerName, t.content]));
            return method === 'createStartUpPageContainer' ? 0 : true;
          case 'textContainerUpgrade':
            window.lens[data.containerName] = data.content;
            return true;
          case 'shutDownPageContainer':
            window.exitMode = data.exitMode;
            return true;
        }
      }
      console.error('Unexpected Even call', name, method);
      return false;
    },
  };
}

async function testRoutine(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 320 ? 568 : 844 },
    deviceScaleFactor: width === 320 ? 2 : 3,
    serviceWorkers: 'block', timezoneId: 'America/Los_Angeles',
  });
  const errors = [];
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const file = resolve(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1)));
    if (url.origin !== origin || request.method() !== 'GET' || !file.startsWith(root)) {
      errors.push('Unexpected request to ' + url.origin);
      return route.abort();
    }
    await route.fulfill({ path: file }).catch(async () => {
      errors.push('Missing bundled resource ' + url.pathname);
      await route.abort();
    });
  });
  await context.routeWebSocket('**/*', socket => {
    errors.push('Unexpected WebSocket');
    return socket.close();
  });
  await context.addInitScript(installHost);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const buttons = page.locator('#list button');
  const fields = page.locator('#editor input');
  const tap = selector => page.locator(selector).click();
  const event = detail => page.evaluate(data => {
    window.dispatchEvent(new CustomEvent('evenHubEvent', { detail: data }));
  }, detail);
  const lens = (slot, part) => page.waitForFunction(
    ([key, text]) => window.lens[key]?.includes(text), [slot, part],
  );
  const heading = async text => {
    await page.locator('#title').filter({ hasText: text }).waitFor();
    await lens('heading', text);
  };
  const capture = async name => {
    if (screenshots) await page.screenshot({
      path: resolve(screenshots, `routines-${width}-${name}.png`), animations: 'disabled',
      caret: 'hide', fullPage: true,
    });
  };
  const layout = async stage => {
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      return Array.from(document.querySelectorAll('html, body, #list, #editor, #list button'))
        .filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
        .map(node => node.id || node.tagName);
    });
    assert.deepEqual(overflow, [], `Horizontal overflow at ${width}px during ${stage}`);
    assert.deepEqual(errors, []);
  };

  try {
    await page.clock.setFixedTime(new Date('2026-12-17T07:59:00Z'));
    await page.goto(origin);
    await heading('Heading out');
    await lens('progress', '0/3');
    assert.equal(await buttons.count(), 3);
    await layout('launch');
    await capture('01-start');

    await event({ textEvent: { eventType: OS.SCROLL_BOTTOM_EVENT } });
    await lens('item-1', '◀');
    assert.equal(await buttons.nth(1).getAttribute('aria-current'), 'true');
    await event({ sysEvent: { eventType: OS.CLICK_EVENT, eventSource: Source.TOUCH_EVENT_FROM_RING } });
    await lens('progress', '1/3');
    assert.equal(await buttons.nth(1).getAttribute('aria-checked'), 'true');
    await buttons.first().click();
    await lens('progress', '2/3');
    await capture('02-packing');
    await event({ sysEvent: { eventType: OS.CLICK_EVENT, eventSource: Source.TOUCH_EVENT_FROM_GLASSES_R } });
    await heading('All set');
    await lens('progress', '3/3');
    await layout('completed list');
    await capture('03-finished');
    // Simulate a fresh WebView origin with only the Even host's copy.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await heading('All set');
    assert.equal(await page.locator('#list [aria-checked=true]').count(), 3);
    await buttons.last().click();
    await heading('Heading out');

    await tap('#edit');
    await fields.first().fill('Discard this');
    await page.getByRole('button', { name: 'Remove item 3' }).click();
    assert.equal(await fields.count(), 2);
    await tap('#cancel');
    assert.equal(await buttons.count(), 3);
    assert.match(await buttons.first().innerText(), /Keys/);
    await tap('#edit');
    await fields.nth(2).fill('Backpack');
    await tap('#add');
    await fields.nth(3).fill('Water bottle');
    await capture('04-edit');
    for (const invalid of [' ', 'KEYS', '🍎']) {
      await fields.nth(3).fill(invalid);
      await tap('#save');
      await page.locator('#invalid').waitFor();
      assert.ok((await page.locator('#invalid').innerText()).trim());
    }
    const longName = 'W'.repeat(24);
    await fields.nth(3).fill(longName);
    await layout('editing');
    await tap('#save');
    await lens('progress', '2/4');
    // Simulate a host without saved values, relying on the phone's local copy.
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await lens('progress', '2/4');
    assert.equal(await page.locator('#list [aria-checked=true]').count(), 2);
    assert.match(await buttons.nth(2).innerText(), /Backpack/);
    assert.ok((await buttons.last().innerText()).includes(longName));
    await layout('custom list after reload');

    await page.clock.setFixedTime(new Date('2026-12-17T08:01:00Z'));
    await page.reload();
    await lens('progress', '0/4');
    assert.equal(await page.locator('#list [aria-checked=true]').count(), 0);
    assert.match(await buttons.nth(2).innerText(), /Backpack/);
    await event({ sysEvent: { eventType: OS.DOUBLE_CLICK_EVENT } });
    await page.waitForFunction(() => window.exitMode === 1);
    if (await page.locator('#exit').count()) {
      await page.getByText('Exit requested on G2', { exact: true }).waitFor();
      await event({ sysEvent: { eventType: OS.FOREGROUND_ENTER_EVENT } });
      await event({ sysEvent: { eventType: OS.FOREGROUND_EXIT_EVENT } });
      await page.getByText('Double-tap to exit', { exact: true }).waitFor();
      assert.equal(await page.locator('#list [aria-checked=true]').count(), 0);
    }
    await layout('new day');
    console.log(`Passed at ${width}px with simulated Even gestures and local storage`);
  } catch (error) {
    console.error({ width, errors, lens: await page.evaluate(() => window.lens) });
    throw error;
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true });
try {
  for (const width of [320, 390]) await testRoutine(browser, width);
} finally {
  await browser.close();
}
