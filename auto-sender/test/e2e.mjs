// End to end: a real Chromium with the extension in it, against stand-ins for WhatsApp Web, Google and Meta's API
// (test/world.mjs). No real traffic leaves the machine.
//   node auto-sender/test/e2e.mjs [--shots <dir>]        all parts, side by side
//   node auto-sender/test/e2e.mjs --part replies          one part, each has its own browser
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
const PARTS = ['replies', 'followups', 'stops', 'trouble', 'setup'];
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
    await ctx.pages().find((p) => p.url().startsWith('https://web.whatsapp.com')).goto('https://web.whatsapp.com/');
  };
  const sentToday = async () => ((await get('run')).sent || {})[await sw.evaluate(() => today())] || 0;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { days: [0, 1, 2, 3, 4, 5, 6], from: '00:00', to: '23:59', gapMin: 0, gapMax: 0, followUps: 1 } }));

  if (PART === 'replies') {
  /* From nothing to the first messages: found on Google, checked, messaged */
  await shot('empty');
  chats['971501111112'] = [{ mine: true, text: 'Hi, spoke last week' }]; // you know Fit Lab already
  world.notOnWhatsapp.add('971501111113');
  await page.click('[data-act=toggle]');
  await waitFor('the first message', async () => ((await person('971501111111')) || {}).status === 'waiting');
  assert.match(world.searches[0], /site:instagram\.com "ladies salon" "Dubai"/);
  assert.equal(chats['971501111111'].length, 1);
  assert.match(chats['971501111111'][0].text, /^Hi there it's Samil from RizcoReach\s+Came across Glow Salon on Instagram/);
  ok('one press on Start finds, writes and sends');
  await waitFor('the other two', async () => ((await person('971501111113')) || {}).status === 'nowhatsapp');
  assert.equal((await person('971501111112')).status, 'talked');
  assert.equal(chats['971501111112'].length, 1);
  assert.equal(await person('971501111114'), undefined, 'a spa is left out');
  assert.equal(await sentToday(), 1, 'only real messages count');
  ok('nobody you already talk to is messaged, and numbers not on WhatsApp are skipped');

  /* Replies */
  chats['971501111111'].push({ mine: false, text: 'Thank you for contacting Glow Salon! How can we help you?' });
  await waitFor('the greeting to be read', async () => (await person('971501111111')).peek);
  await waitFor('no job', async () => !(await get('run')).job);
  assert.equal((await person('971501111111')).status, 'waiting');
  assert.equal(chats['971501111111'].length, 2);
  chats['971501111111'].push({ mine: false, text: 'Yes please' });
  await waitFor('the answer', async () => (await person('971501111111')).status === 'answered');
  assert.match(chats['971501111111'].at(-1).text, /here's how it works[\s\S]*rizcoreach\.ae\/book/);
  chats['971501111111'].push({ mine: false, text: 'How much is it?' });
  await waitFor('the price', async () => (await person('971501111111')).answers.length === 2);
  assert.match(chats['971501111111'].at(-1).text, /850 AED/);
  chats['971501111111'].push({ mine: false, text: 'My partner Ahmed handles this' });
  await waitFor('it to be left for you', async () => (await person('971501111111')).status === 'replied');
  const n = chats['971501111111'].length;
  chats['971501111111'].push({ mine: true, text: 'Great, what is his number?' }, { mine: false, text: 'yes one moment' });
  await waitFor('it to see that you took over', async () => (await person('971501111111')).human);
  assert.equal(chats['971501111111'].length, n + 2);
  ok('replies are answered with the booking link, unclear ones left for you, and it goes quiet once you write');

  await page.click('.people li:nth-child(1) summary');
  await page.waitForSelector('.more .bubble.them');
  await shot('person');
  }

  if (PART === 'followups') {
  /* Follow ups, on a version of WhatsApp's page with message ids */
  world.ids = true;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { find: false } }));
  await start();
  await page.click('.box summary');
  await page.fill('[data-list]', 'Nine Cafe, 052 222 2221\nDental One, 052 222 2222\n052 222 2221\nnot a number');
  await page.click('[data-act=add]');
  await page.waitForFunction(() => /2 added, 1 .*here already, 1 with no usable/.test(document.querySelector('[data-added]').textContent));
  world.greets['971522222221'] = 'Welcome to Nine Cafe';
  await waitFor('both messages', async () => (await person('971522222221')).status === 'waiting' && (await person('971522222222')).status === 'waiting');
  chats['971522222222'].push({ mine: false, text: 'not interested' });
  await waitFor('the no', async () => (await person('971522222222')).status === 'no');
  await change('971522222221', { dueAt: 1 });
  await change('971522222222', { dueAt: 1 });
  await waitFor('the follow up', async () => (await person('971522222221')).status === 'done');
  assert.equal(chats['971522222221'].filter((m) => m.mine).length, 2);
  assert.match(chats['971522222221'].filter((m) => m.mine)[1].text, /full refund/);
  assert.equal(chats['971522222222'].filter((m) => m.mine).length, 1, 'a no is never messaged again');
  ok('a follow up goes past an automatic greeting, and never to someone who said no');

  }

  if (PART === 'stops') {
  /* Your limit, then Stop */
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { perDay: 1, find: false } }));
  await add([{ phone: '0533333330', business: 'First One' }, { phone: '0533333331', business: 'Limit Test' }]);
  await start();
  await waitFor('the limit', async () => /Today's 1 are sent/.test((await get('run')).note));
  assert.equal(await sentToday(), 1);
  assert.equal(chats['971533333331'], undefined);
  ok('the daily limit holds');
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { perDay: 50 } }));
  await waitFor('it to open the chat', async () => ((await get('run')).job || {}).phase === 'opening');
  await page.click('[data-act=toggle]');
  await new Promise((r) => setTimeout(r, 7000));
  assert.equal(chats['971533333331'], undefined);
  assert.equal((await person('971533333331')).status, 'queued');
  ok('Stop stops a message that is about to go');

  }

  if (PART === 'trouble') {
  /* Things only you can sort out */
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { find: false } }));
  await add([{ phone: '0533333331', business: 'Limit Test' }]);
  world.warning = "Your account is restricted right now. You can't start new chats for 24 hours";
  await start();
  await waitFor('the warning', async () => /restricted/.test((await get('run')).alert));
  assert.equal((await get('run')).on, false);
  assert.equal(chats['971533333331'], undefined);
  await page.waitForFunction(() => /restricted/.test(document.querySelector('[data-note]').textContent));
  await shot('warning');
  await start();
  await waitFor('it to stop again', async () => /restricted/.test((await get('run')).alert));
  world.warning = '';
  await closeIt();
  ok('a WhatsApp warning stops everything');

  world.deaf = true;
  await start();
  await waitFor('the unconfirmed one', async () => (await person('971533333331')).status === 'check', 60000);
  assert.equal((await get('run')).on, false);
  world.deaf = false;
  await start();
  await new Promise((r) => setTimeout(r, 6000));
  assert.equal(chats['971533333331'].length, 1);
  ok('a message that could not be confirmed is never sent twice');

  world.loggedOut = true;
  await add([{ phone: '0544444441', business: 'Login Test' }]);
  await start();
  await waitFor('the login', async () => /logged out/.test((await get('run')).alert));
  world.loggedOut = false;
  await closeIt();
  ok('a logged out WhatsApp stops it and says so');

  /* Google's wall pauses the finding, not the sending */
  world.googleWall = true;
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { find: true } }));
  await patchRun({ nextAt: Date.now() + 15000 }); // a wait between messages is when it searches
  await start();
  await waitFor('the wall', async () => /robot|captcha|traffic/.test((await get('find')).alert));
  assert.equal((await get('run')).on, true);
  await waitFor('sending to go on', async () => (await person('971544444441')).status === 'waiting');
  const searches = world.searches.length;
  await sw.evaluate(() => tick());
  assert.equal(world.searches.length, searches);
  world.googleWall = false;
  ok('a Google captcha pauses finding only');
  }

  if (PART === 'setup') {
  /* Meta's API: only active businesses, numbers from the bio */
  let r = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'instagram:connect', token: 'bad-token' }));
  assert.match(r.error, /Invalid OAuth/);
  r = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'instagram:connect', token: 'good-token' }));
  assert.equal(r.username, 'me');
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'settings:save', patch: { offer: 'auto' } }));
  await start();
  await waitFor('the checked businesses', async () => (await person('971501111115')) && (await get('people')));
  const got = Object.values(await get('people')).map((p) => [p.instagram, p.offer]).sort();
  assert.deepEqual(got, [['glow.ae', 'website'], ['nonumber', 'ads']], 'the quiet one and the unknown one are left out');
  ok("with Meta's API only active businesses go in, and those with no website get the website offer");

  /* A test to yourself works while it is off */
  await page.click('[data-act=toggle]');
  await waitFor('no job', async () => !(await get('run')).job);
  await page.click('[data-tab=settings]');
  await page.fill('[data-test-phone]', '055 999 9999');
  await page.click('[data-act=test]');
  await page.waitForFunction(() => /Sent\. Check your phone/.test(document.querySelector('[data-test]').textContent), null, { timeout: 30000 });
  assert.equal(chats['971559999999'].length, 1);
  await shot('settings');
  await page.fill('[name=gapMin]', '5');
  await page.fill('[name=gapMax]', '8');
  await page.fill('[name=perDay]', '35');
  await page.click('.save button');
  await waitFor('the settings', async () => (await get('settings')).perDay === 35);
  await page.click('[data-tab=messages]');
  await page.fill('[data-messages] article:nth-child(1) textarea', 'Hello {nmae}');
  await page.click('h1');
  await page.waitForSelector('.problem:text("nmae")');
  assert.ok(!((await get('settings')).messages.ads || {}).first);
  await page.fill('[data-messages] article:nth-child(1) textarea', 'Hello {business}');
  await page.click('h1');
  await waitFor('your wording', async () => ((await get('settings')).messages.ads || {}).first === 'Hello {business}');
  await page.click('text=Back to the original >> visible=true');
  await waitFor('the original', async () => !((await get('settings')).messages.ads || {}).first);
  await shot('messages');
  ok('the test message, settings and your own wording');
  }
  assert.deepEqual(errors, []);
  await done(0);
} catch (e) {
  console.error(`E2E FAILED (${PART}):`, e);
  await done(1);
}
