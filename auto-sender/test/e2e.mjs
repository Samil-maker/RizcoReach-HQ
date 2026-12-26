// End to end: a real Chromium with the extension in it, against stand-ins for WhatsApp Web, Google and Meta's API
// (test/world.mjs). No real traffic leaves the machine.
//   node auto-sender/test/e2e.mjs [--shots <dir>]        all parts, side by side
//   node auto-sender/test/e2e.mjs --part sending          one part, each has its own browser
// Needs Playwright (global or local) and openssl.
import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chats, world, handler } from './world.mjs';

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const PARTS = ['sending', 'list', 'confirming', 'covered', 'typing', 'yours', 'trouble', 'walls', 'setup'];
const PART = arg('--part');
if (!PART) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((r) => spawn(process.execPath, [...process.argv.slice(1), '--part', p], { stdio: 'inherit' }).on('close', r))));
  console.log(codes.some(Boolean) ? 'FAILED' : 'ALL PASSED');
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const EXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = arg('--shots');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'as-e2e-'));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${tmp}/key.pem -out ${tmp}/cert.pem -days 2 -subj "/CN=localhost" 2>/dev/null`);
const server = https.createServer({ key: fs.readFileSync(`${tmp}/key.pem`), cert: fs.readFileSync(`${tmp}/cert.pem`) }, handler);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const ctx = await pw.chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP * 127.0.0.1:${PORT}`, '--ignore-certificate-errors', '--no-proxy-server'],
});
const done = async (code) => {
  await ctx.close().catch(() => {});
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(code);
};

try {
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`chrome-extension://${new URL(sw.url()).host}/dashboard/dashboard.html`);
  const get = async (key) => (await sw.evaluate((k) => chrome.storage.local.get(k), key))[key];
  const person = async (n) => ((await get('people')) || {})[`+${n}`];
  const change = (n, patch) => sw.evaluate(([n, patch]) => locked(async () => { const s = await load(); Object.assign(s.people['+' + n], patch); await save(s, 'people'); }), [n, patch]);
  const patchRun = (patch) => sw.evaluate((patch) => locked(async () => { const s = await load(); Object.assign(s.run, patch); await save(s, 'run'); }), patch);
  const waitFor = async (what, fn, ms = 40000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
      const v = await fn();
      if (v) return v;
      await sw.evaluate(() => void tick()); // the half minute alarm, sooner
    }
    throw new Error(`Timed out: ${what}. ${JSON.stringify({ run: await get('run'), find: await get('find') })}`);
  };
  const ok = (t) => console.log('ok', t);
  const shot = async (name) => SHOTS && (await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }));
  const add = (list) => page.evaluate((list) => chrome.runtime.sendMessage({ type: 'people:add', list }), list);
  const start = () => page.evaluate(() => chrome.runtime.sendMessage({ type: 'start' }));
  /** What you do in the WhatsApp window: close the warning, or log in. */
  const closeIt = async () => {
    await wa().goto('https://web.whatsapp.com/');
  };
  const sentToday = async () => ((await get('run')).sent || {})[await sw.evaluate(() => today())] || 0;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { days: [0, 1, 2, 3, 4, 5, 6], gapMin: 0, gapMax: 0, minPosts: 5 } }));
  const save = (patch) => page.evaluate((patch) => chrome.runtime.sendMessage({ type: 'settings:save', patch }), patch);
  const wa = () => ctx.pages().find((p) => p.url().startsWith('https://web.whatsapp.com'));
  const texts = (n) => (chats[n] || []).filter((m) => m.mine).map((m) => m.text);

  if (PART === 'sending') {
    /* From nothing to the messages: found on Google, checked, messaged */
    await shot('empty');
    chats['971501111112'] = [{ mine: true, text: 'Hi, spoke last week' }]; // you know Fit Lab already
    world.notOnWhatsapp.add('971501111113');
    world.greets['971501111111'] = 'Thank you for contacting Glow Salon! How can we help you?';
    await page.click('[data-act=toggle]');
    await waitFor('the three messages', async () => ((await person('971501111111')) || {}).status === 'done', 60000);
    assert.match(world.searches[0], /site:instagram\.com "ladies salon" "Dubai"/);
    const got = texts('971501111111');
    assert.equal(got.length, 3);
    assert.match(got[0], /^Hello, good (morning|afternoon|evening)$/);
    assert.match(got[1], /^It's Samil from RizcoReach\s+Came across Glow Salon on Instagram[\s\S]*ready to book$/);
    assert.match(got[2], /^Let me know if you'd like/);
    ok('one press on Start finds a business and sends hello, the message and the question');

    await waitFor('the one not on WhatsApp', async () => (await person('971501111113')).status === 'nowhatsapp');
    assert.equal(await wa().locator('[role=dialog]').count(), 0, 'the pop up is closed');
    assert.deepEqual([(await get('run')).on, (await get('run')).alert], [true, '']);
    ok("a number that isn't on WhatsApp is skipped, its pop up closed, and it goes on");
    await waitFor('the one you know', async () => (await person('971501111112')).status === 'talked');
    assert.equal(chats['971501111112'].length, 1);
    assert.ok(!world.typed.includes('971501111112'), 'nothing is typed, so no draft is left');
    ok('someone you already talk to gets nothing, not even a draft');
    const people = Object.values(await get('people')).map((p) => p.instagram).sort();
    assert.deepEqual(people, ['fitlab.dxb', 'glow.ae', 'quiet.cafe'], 'no spa, no office number, no page with 4 posts');
    assert.equal(await sentToday(), 1, 'a business counts once, and only when it got something');
    ok('businesses with only an office number are never added');
    await page.click('.people li:nth-child(1) summary');
    await shot('person');
  }

  if (PART === 'list') {
    /* Your own list, the limit, Stop, and taking people off */
    await save({ perDay: 1, find: false });
    await page.click('.box summary');
    await page.fill('[data-list]', 'First One, 053 333 3330\nSecond One, 053 333 3331\nOffice, 04 333 3332\nSharjah Office, 06 333 3333\nCall Centre, 800 3334\nBoth, 04 333 3335 / 053 333 3335\nFirst Again, 053 333 3330');
    await page.click('[data-act=add]');
    await page.waitForFunction(() => /^3 added, 1 .*here already, 2 left out \(not a UAE mobile\), 1 with no number$/.test(document.querySelector('[data-added]').textContent));
    assert.deepEqual(Object.keys(await get('people')).sort(), ['+971533333330', '+971533333331', '+971533333335']);
    await change('971533333335', { phone: '+97143333335' }); // however it got there
    await start();
    await waitFor('the limit', async () => /Today's 1 are sent/.test((await get('run')).note));
    assert.deepEqual([texts('971533333330').length, texts('971533333331').length], [3, 0]);
    ok('the daily limit counts businesses, and holds');

    await save({ perDay: 100 });
    await waitFor('the chat to open', async () => ((await get('run')).job || {}).phase === 'opening');
    await page.click('[data-act=toggle]');
    await new Promise((r) => setTimeout(r, 7000));
    assert.equal(chats['971533333331'], undefined);
    assert.equal((await person('971533333331')).status, 'queued');
    ok('Stop stops a business that has had nothing yet');

    await start();
    await waitFor('the hello', async () => texts('971533333331').length === 1);
    await page.click('[data-act=toggle]');
    await waitFor('the rest', async () => (await person('971533333331')).status === 'done');
    assert.equal((await get('run')).on, false);
    ok('Stop lets a business that got the hello have the rest');

    await start();
    await waitFor('the end', async () => /Finished/.test((await get('run')).note));
    assert.equal((await get('run')).on, false);
    assert.ok(!world.opened.some((o) => /^971[^5]/.test(o.phone)), 'an office number is never opened');
    ok('it switches itself off when the list is finished, and never opens an office number');

    await add([{ phone: '0533333336', business: 'Changed My Mind' }, { phone: '0533333337', business: 'Me Too' }]);
    await page.waitForSelector('text=Changed My Mind');
    await shot('list');
    await page.click('[aria-label="Remove Me Too"]');
    await waitFor('one gone', async () => !(await person('971533333337')));
    page.once('dialog', (d) => d.accept());
    await page.click('[data-act=remove]');
    await waitFor('all gone', async () => !Object.keys(await get('people')).length);
    const again = await add([{ phone: '0533333330' }, { phone: '0533333336' }]);
    assert.deepEqual([again.added, again.known], [1, 1], 'you can add back who got nothing. Who was messaged stays out');
    ok('people come off one by one or all at once');
  }

  if (PART === 'confirming') {
    /* What WhatsApp shows, or doesn't, after Send */
    await save({ find: false });
    world.shows = 'nothing';
    await add([{ phone: '0533333342', business: 'No Sign' }]);
    await start();
    await waitFor('the hello', async () => texts('971533333342').length === 1);
    await waitFor('it to look again', async () => ((await get('run')).job || {}).doubt, 45000);
    world.shows = '';
    await waitFor('the rest', async () => (await person('971533333342')).status === 'done');
    assert.equal(texts('971533333342').length, 3);
    assert.equal(new Set(texts('971533333342')).size, 3);
    assert.equal((await get('run')).alert, '');
    ok('with no sign of it, the chat is opened again, the message is found there and the rest follows');
  }

  if (PART === 'covered') {
    await save({ find: false });
    world.shows = 'covered';
    await add([{ phone: '0533333341', business: 'Covered' }]);
    await start();
    await waitFor('the covered one', async () => (await person('971533333341')).status === 'done');
    assert.equal(texts('971533333341').length, 3);
    ok('a message counts as sent when WhatsApp takes it, also when it is not drawn');
  }

  if (PART === 'typing') {
    /* A page that ignores a paste, on a version with message ids */
    await save({ find: false });
    Object.assign(world, { ids: true, noPaste: true });
    await add([{ phone: '0533333351', business: 'No Paste' }]);
    await start();
    await waitFor('the three', async () => (await person('971533333351')).status === 'done', 90000);
    assert.equal(texts('971533333351').length, 3);
    assert.match(texts('971533333351')[1], /No Paste/);
    ok("when a message can't be typed in, WhatsApp's own link fills it in");
  }

  if (PART === 'yours') {
    /* You click in the window halfway */
    await save({ find: false });
    await add([{ phone: '0533333352', business: 'Halfway' }]);
    await start();
    await waitFor('the hello', async () => texts('971533333352').length === 1);
    await wa().mouse.click(300, 300);
    await waitFor('it to step back', async () => (await get('run')).pauseUntil > Date.now());
    assert.equal(texts('971533333352').length, 1);
    await patchRun({ pauseUntil: 0 });
    await waitFor('the rest', async () => (await person('971533333352')).status === 'done');
    assert.equal(new Set(texts('971533333352')).size, 3);
    assert.equal(texts('971533333352').length, 3);
    ok('it steps back when you use the window, then sends what was left');

    await wa().focus('footer [contenteditable]');
    await wa().keyboard.type('my own words');
    await add([{ phone: '0533333353', business: 'Wait For Me' }]);
    await start();
    await waitFor('it to wait', async () => /You're typing/.test((await get('run')).note));
    assert.ok(!world.opened.some((o) => o.phone === '971533333353'));
    ok('it waits while you are typing');
  }

  if (PART === 'trouble') {
    /* Things only you can sort out */
    await save({ find: false });
    await add([{ phone: '0533333361', business: 'Warned' }]);
    world.warning = "Your account is restricted right now. You can't start new chats for 24 hours";
    await start();
    await waitFor('the warning', async () => /restricted/.test((await get('run')).alert));
    assert.equal((await get('run')).on, false);
    assert.equal(chats['971533333361'], undefined);
    await page.waitForFunction(() => /restricted/.test(document.querySelector('[data-note]').textContent));
    await shot('warning');
    world.warning = '';
    await closeIt();
    ok('a WhatsApp warning stops everything');

    /* Send pressed, and the message is nowhere */
    world.shows = 'lost';
    await start();
    await waitFor('the lost one', async () => (await person('971533333361')).status === 'check', 60000);
    world.shows = '';
    assert.equal(chats['971533333361'], undefined, 'Send was pressed once');
    assert.equal((await get('run')).alert, '', 'one like that does not stop it');
    ok('a message that is nowhere to be seen is left for you, never sent again');
  }

  if (PART === 'walls') {
    await save({ find: false });
    world.loggedOut = true;
    await add([{ phone: '0544444441', business: 'Login Test' }]);
    await start();
    await waitFor('the login', async () => /logged out/.test((await get('run')).alert));
    world.loggedOut = false;
    await closeIt();
    ok('a logged out WhatsApp stops it and says so');

    /* Google's wall pauses the finding, not the sending */
    world.googleWall = true;
    await save({ find: true });
    await patchRun({ nextAt: Date.now() + 15000 }); // a wait between two businesses is when it searches
    await start();
    await waitFor('the wall', async () => /robot|captcha|traffic/.test(((await get('find')) || {}).alert));
    assert.equal((await get('run')).on, true);
    const searches = world.searches.length;
    await waitFor('sending to go on', async () => (await person('971544444441')).out);
    assert.equal(world.searches.length, searches);
    ok('a Google captcha pauses finding only');
  }

  if (PART === 'setup') {
    /* What version 1 left behind */
    const old = { status: 'queued', step: 0, dueAt: 1, addedAt: 1, sent: [], answers: [], instagram: '', firstName: '', offer: 'ads', source: 'list', website: null };
    const at = (n, patch) => ({ [`+${n}`]: { ...old, id: `+${n}`, phone: `+${n}`, business: `B${n}`, ...patch } });
    await sw.evaluate(async (people) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set({ people, seen: {}, run: { on: true, sent: {} }, settings: { perDay: 20, from: '09:00', to: '18:00', followUps: 1, offer: 'auto', messages: {} } });
    }, { ...at('971533333371'), ...at('97143333372'), ...at('971533333373', { status: 'check', sent: [{ at: 1, key: 'first', text: 'x' }] }) });
    await sw.evaluate(() => locked(upgrade)); // what it does when the new version starts
    const store = get;
    const until = waitFor;
    const say = (msg) => page.evaluate((msg) => chrome.runtime.sendMessage(msg), msg);
    await until('the new version', async () => (await store('version')) === 2);
    assert.deepEqual(Object.values(await store('people')).map((p) => p.status).sort(), ['done', 'landline', 'queued']);
    assert.deepEqual([(await store('settings')).perDay, (await store('settings')).from, (await store('run')).on], [100, undefined, false]);
    ok('your list from version 1 comes along, with the office numbers and old limits taken out');

    /* A test to yourself works while it is off */
    await page.click('[data-tab=settings]');
    await page.fill('[data-test-phone]', '055 999 9999');
    await page.click('[data-act=test]');
    await page.waitForFunction(() => /Sent\. Check your phone/.test(document.querySelector('[data-test]').textContent), null, { timeout: 40000 });
    assert.equal(texts('971559999999').length, 3);
    await page.fill('[name=gapMin]', '5');
    await page.fill('[name=gapMax]', '8');
    await page.fill('[name=perDay]', '35');
    await page.click('.save button');
    await until('the settings', async () => (await store('settings')).perDay === 35);
    await page.click('[data-tab=messages]');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'messages.png'), fullPage: true });
    const own = async () => ((await store('settings')).messages.ads || {}).main;
    await page.fill('[data-messages] article:nth-child(2) textarea', 'Hello {nmae}');
    await page.click('h1');
    await page.waitForSelector('.problem:text("nmae")');
    assert.ok(!(await own()));
    await page.fill('[data-messages] article:nth-child(2) textarea', 'We help {business}');
    await page.click('h1');
    await until('your wording', async () => (await own()) === 'We help {business}');
    await page.click('text=Back to the original >> visible=true');
    await until('the original', async () => !(await own()));
    ok('the test message, settings and your own wording');

    /* Meta's API: only active businesses, numbers from the bio */
    assert.match((await say({ type: 'instagram:connect', token: 'bad-token' })).error, /Invalid OAuth/);
    await page.click('[data-tab=settings]');
    for (const [k, v] of [['token', 'short'], ['appId', '123'], ['appSecret', 'abc']]) await page.fill(`[data-ig=${k}]`, v);
    await page.click('[data-act=ig-connect]');
    await page.waitForFunction(() => /Connected as @me/.test(document.querySelector('[data-ig-state]').textContent));
    assert.ok((await store('settings')).igUntil > Date.now() + 50 * 86400000);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'settings.png'), fullPage: true });
    await say({ type: 'people:remove', ids: Object.keys(await store('people')) });
    await say({ type: 'settings:save', patch: { minPosts: 30, gapMin: 240, gapMax: 240, days: [0, 1, 2, 3, 4, 5, 6] } });
    await say({ type: 'start' });
    await until('the checked businesses', async () => ((await store('people')) || {})['+971501111115']);
    const got = Object.values(await store('people')).map((p) => [p.instagram, p.offer]).sort();
    assert.deepEqual(got, [['glow.ae', 'website'], ['nonumber', 'ads']], 'not the quiet one, nor the one with 12 posts');
    ok("with Meta's API only active pages go in, with their mobile from the bio");
  }
  assert.deepEqual(errors, []);
  await done(0);
} catch (e) {
  console.error(`E2E FAILED (${PART}):`, e);
  await done(1);
}
