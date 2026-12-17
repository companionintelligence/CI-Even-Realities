// node check.cjs /path/to/Companion-G2.html [optional proof directory]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');
const input = process.argv[2],
  dest = process.argv[3];
async function main() {
  const browser = await chromium.launch({ timeout: 120000 });
  try {
    const p = await browser.newPage({ viewport: { width: 1380, height: 920 } });
    const errors = [],
      external = [];
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 150));
    });
    p.on('request', (r) => {
      if (!/^(data|file):/.test(r.url())) external.push(r.url());
    });
    await p.context().setOffline(true);
    p.setDefaultTimeout(30000);
    await p.goto(pathToFileURL(input).href);
    await p.evaluate(() => document.fonts.ready);
    const click = async (a) =>
      p
        .locator('[data-do="' + a + '"]')
        .first()
        .click();
    const run = async (...arr) => {
      for (const a of arr) await click(a);
    };
    const has = async (txt, id = 'frame') =>
      assert.ok(
        (await p.locator('#' + id).innerText()).includes(txt),
        'Expected ' + txt + ' in ' + id + ' / ' + (await p.locator('#' + id).innerText()),
      );
    const snap = async (n) => {
      if (dest) await p.screenshot({ path: join(dest, n + '.png'), fullPage: true });
    };
    const verify = async () =>
      assert.deepEqual(
        await p.evaluate(() =>
          [
            document.documentElement,
            document.querySelector('#phone'),
            ...document.querySelectorAll('#frame .hud div'),
          ]
            .filter(
              (el) =>
                el.scrollWidth > el.clientWidth + 1 ||
                (el.closest('#frame') && el.scrollHeight > el.clientHeight + 1),
            )
            .map((el) => el.tagName + ' ' + el.className + ' ' + el.innerText.slice(0, 35)),
        ),
        [],
      );
    await has('Wallet');
    await verify();
    await snap('today');
    await run('tap', 'tap');
    await has('All set');
    await run('tap', 'tap');
    await has('Keys');
    await run('scene:Offline', 'tap', 'record');
    await has('Pair a Hub');
    await run('tap', 'edit', 'addfield');
    await p.locator('#fields input').last().fill('Passport');
    await click('next');
    assert.equal(await p.locator('#fields input').last().inputValue(), 'Passport');
    await run('update');
    await has('Passport', 'phone');
    await run('pair', 'connect');
    await has('Passport', 'phone');
    await run('reset', 'scene:Go');
    await has('Turn left');
    await p.keyboard.down('Space');
    await has('Listening');
    await p.keyboard.up('Space');
    await p.locator('#frame').getByText('13', { exact: true }).waitFor();
    await click('tap');
    await has('Turn left');
    await click('next');
    await has('120 m');
    await run('menu', 'next', 'next', 'tap');
    await has('Hold to ask');
    await click('tap');
    await has('120 m');
    await run('scene:Today', 'privacy', 'fault', 'record');
    await has('No audio');
    await run('tap', 'scene:Chats');
    await verify();
    await snap('chats');
    await run('next', 'tap');
    await has('OpenCode');
    await has('Demo build');
    await click('tab:chats');
    await p.locator('#find').fill('Lens');
    await has('Lens layout', 'results');
    assert.ok(!(await p.locator('#results').innerText()).includes('Demo build'));
    await run('chat:4', 'new', 'kind:Agents', 'newchat:6');
    await has('Unverified', 'phone');
    await run('new', 'kind:Models');
    await p.locator('#targets').fill('Studio');
    await has('Gemma', 'routes');
    assert.ok(!(await p.locator('#routes').innerText()).includes('Qwen'));
    await click('newchat:4');
    await has('Gemma');
    await p.keyboard.down('Space');
    await has('G2 mic to Home');
    await has('Studio');
    await p.keyboard.press('Escape');
    await p.keyboard.up('Space');
    await has('Fresh chat', 'phone');
    assert.ok(!(await p.locator('#phone').innerText()).includes('Three lines fit'));
    await p.locator('#draft').fill('France');
    await click('send');
    await has('Paris');
    await run('save', 'confirm');
    await has('Paris', 'phone');
    await run('forget', 'remove');
    assert.ok(!(await p.locator('#phone').innerText()).includes('Paris'));
    await run('tab:chats', 'filter:Review', 'chat:2', 'exit', 'tap');
    await has('Review on phone');
    await run('review', 'deny');
    await has('No event added.', 'phone');
    await run('tab:memory', 'scan', 'confirm', 'pin', 'tab:today', 'menu', 'next', 'next', 'next', 'tap');
    await has('Booth 412');
    await run('tap', 'scene:Recall', 'recall');
    await has('Booth 412');
    await run('exit', 'tap', 'menu', 'next', 'next', 'next', 'tap');
    await has('Booth 412');
    await run('exit', 'next', 'tap', 'tap', 'menu', 'next', 'next', 'next', 'tap');
    await has('Choose on phone');
    await has('Booth 412', 'phone');
    await run('tab:memory', 'note');
    await p.locator('#noteText').fill('Multiline\n' + 'W'.repeat(100));
    await run('confirm');
    const preview = await p.locator('#preview').innerText();
    assert.ok(preview.endsWith('...') && !preview.includes('\n'));
    await click('recall');
    assert.equal(await p.locator('#frame .hud div').nth(1).innerText(), preview);
    await verify();
    await run('reset', 'scene:Recall', 'recall');
    await has('Level 2');
    await snap('recall');
    await p.clock.install();
    await run('tap', 'recall');
    await p.clock.fastForward(12500);
    await has('Wallet');
    await run('pin', 'go', 'next', 'pinned');
    await has('Level 2');
    await has('Continue for 120 m', 'phone');
    await snap('compass-recall');
    await run('tap');
    await has('120 m');
    await run('scene:Recall');
    await has('Level 2');
    await p.clock.fastForward(12500);
    await has('120 m');
    await run('scene:Ask', 'record');
    await p.clock.fastForward(450);
    await p.clock.fastForward(500);
    await has('13');
    await click('tap');
    await has('120 m');
    await run('tab:chats', 'chat:0');
    await has('six plus seven', 'phone');
    assert.ok(!(await p.locator('#phone').innerText()).includes('B12'), 'Pinned note escaped into chat');
    await run('tab:today');
    await p.keyboard.down('Space');
    await has('Listening');
    await run('scene:Offline');
    await p.keyboard.up('Space');
    await p.clock.fastForward(2000);
    await has('Wallet');
    await has('Phone only', 'signal');
    await run('reset', 'exit', 'next', 'tap');
    await has('Display cleared');
    await run('tap');
    await has('Wallet');
    console.log(
      'Routine, edit, offline, pairing, manual voice, no frames, return, search, switch, blocked route, direct model, save, forget, approval, pin, expiry, disconnect, exit OK',
    );
    for (const width of [320, 390, 768, 930, 1280]) {
      await p.setViewportSize({ width, height: 810 });
      await click('reset');
      await verify();
      if (width === 390) await snap('mobile');
      for (const a of [
        'scene:Chats',
        'new',
        'newchat:1',
        'scene:Recall',
        'recall',
        'scene:Go',
        'scene:Offline',
      ]) {
        await click(a);
        await verify();
      }
      console.log('Layout OK', width);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    assert.deepEqual(await p.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
    console.log('No console errors, external requests or storage entries');
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
