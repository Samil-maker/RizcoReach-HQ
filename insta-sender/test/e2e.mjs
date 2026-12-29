// End to end: a real Chromium with the extension in it, against stand-ins for Instagram, Google, Bing and Meta's API
// (test/world.mjs). No real traffic leaves the machine.
//   node insta-sender/test/e2e.mjs [--shots <dir>]        all parts, side by side
//   node insta-sender/test/e2e.mjs --part sending          one part, each has its own browser
// Needs Playwright (global or local) and openssl.
import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { account, chats, world, handler } from './world.mjs';

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
const PARTS = ['sending', 'opens', 'oneonly', 'accounts', 'together', 'ways', 'skips', 'after', 'refused', 'limits', 'yours', 'finding', 'setup'];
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'is-e2e-'));
execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${tmp}/key.pem -out ${tmp}/cert.pem -days 2 -subj "/CN=localhost" 2>/dev/null`);
const open = [];
/** A Chrome profile with the extension in it. `me`: the account logged in there, when there are two. */
async function openChrome(profile, me) {
  const server = https.createServer({ key: fs.readFileSync(`${tmp}/key.pem`), cert: fs.readFileSync(`${tmp}/cert.pem`) }, (q, r) => (me ? account.run(me, handler, q, r) : handler(q, r)));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await pw.chromium.launchPersistentContext(path.join(tmp, profile), {
    channel: 'chromium',
    headless: true,
    viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`, '--ignore-certificate-errors', '--no-proxy-server'],
  });
  open.push([ctx, server]);
  return ctx;
}
const ctx = await openChrome('profile');
const done = async (code) => {
  for (const [c, server] of open) await c.close().catch(() => {}), server.close();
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
  const person = async (h) => ((await get('people')) || {})[h];
  const patchRun = (patch) => sw.evaluate((patch) => locked(async () => { const s = await load(); Object.assign(s.run, patch); await save(s, 'run'); }), patch);
  const waitFor = async (what, fn, ms = 40000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
      const v = await fn();
      if (v) return v;
      await sw.evaluate(() => void tick()); // the half minute alarm, sooner
    }
    throw new Error(`Timed out: ${what}. ${JSON.stringify({ run: await get('run'), find: await get('find'), people: await get('people') }).slice(0, 3000)}`);
  };
  const ok = (t) => console.log('ok', t);
  const shot = async (name) => SHOTS && (await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }));
  const say = (msg) => page.evaluate((msg) => chrome.runtime.sendMessage(msg), msg);
  const save = (patch) => say({ type: 'settings:save', patch });
  const add = (...names) => say({ type: 'people:add', list: names.map((n) => ({ instagram: n, business: n.split('.').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') })) });
  const start = () => say({ type: 'start' });
  const now = () => patchRun({ nextAt: 0, pauseUntil: 0 }); // without the wait between two
  const status = (h, want, ms) => waitFor(`${h} to be ${want}`, async () => (await now(), ((await person(h)) || {}).status === want), ms);
  const stopped = (re) => waitFor(`it to stop: ${re}`, async () => { const r = await get('run'); return !r.on && re.test(r.alert); }, 60000);
  const ig = () => ctx.pages().find((p) => p.url().startsWith('https://www.instagram.com'));
  const texts = (h) => (chats[h] || []).filter((m) => m.mine).map((m) => m.text);
  await save({ accounts: ['second.account'], days: [0, 1, 2, 3, 4, 5, 6], gapMin: 200, gapMax: 200, find: false });

  if (PART === 'sending') {
    /* From one press on Start to the message */
    await page.click('[data-tab=people]');
    assert.equal(await page.locator('[data-steps]').isVisible(), true);
    await shot('empty');
    await add('glow.interiors', 'next.villa');
    await page.click('[data-act=toggle]');
    await waitFor('the message', async () => ((await person('glow.interiors')) || {}).status === 'done');
    const got = texts('glow.interiors');
    assert.equal(got.length, 3, 'three separate messages');
    assert.match(got[0], /^Hello, good (morning|afternoon|evening)$/);
    assert.match(got[1], /^It's Samil from RizcoReach\s+Came across Glow Interiors and had[\s\S]*ready to book$/);
    assert.match(got[2], /^Let me know[\s\S]*won't message again$/);
    assert.equal(await ig().locator('#ask').count(), 0, 'the pop up about notifications is answered with Not Now');
    let run = await get('run');
    assert.equal(run.sent[await sw.evaluate(() => today())], 1);
    assert.ok(run.nextAt > Date.now() + 190 * 60000, 'then the wait');
    assert.equal(run.me, 'second.account');
    await new Promise((r) => setTimeout(r, 3000));
    assert.deepEqual(world.opened, ['glow.interiors'], 'nobody else is opened before the wait is over');
    ok('one press on Start opens their page, their chat, and sends the three messages');
    await page.click('.people li:has-text("Glow Interiors") summary');
    await page.click('text=They replied');
    await page.waitForFunction(() => /Replied\s*1 100%, 0 calls/.test(document.querySelector('[data-counts]').textContent));
    await page.click('text=Call booked >> visible=true');
    await waitFor('the call', async () => (await person('glow.interiors')).reply === 'booked');
    await shot('people');
    ok('you mark who replied and who booked, and see the rate');

  }

  if (PART === 'opens') {
    world.opens = 'spa';
    await add('next.villa');
    await start();
    await status('next.villa', 'done');
    assert.equal(texts('next.villa').length, 3);
    await waitFor('the end', async () => /Finished/.test((await get('run')).note));
    ok('also when the chat opens without a new page, and it switches off when the list is finished');

    world.opens = 'popup';
    await save({ perDay: 1 });
    await add('pop.up');
    await start();
    await waitFor('the limit', async () => /Today's 1 are sent/.test((await get('run')).note));
    assert.equal(texts('pop.up').length, 0);
    await save({ perDay: 50 });
    await status('pop.up', 'done');
    assert.equal(texts('pop.up').length, 3);
    ok('the daily limit holds, and a chat that opens on top of their page works too');
  }

  if (PART === 'oneonly') {
    /* Where Instagram lets a stranger send one message until they accept */
    world.allows = 'before';
    await add('says.so', 'locks.up', 'next.one');
    await start();
    await status('says.so', 'done');
    assert.equal(texts('says.so').length, 1);
    assert.match(texts('says.so')[0], /^Hello, good \w+\s+It's Samil[\s\S]*Came across Says So[\s\S]*won't message again$/);
    assert.equal((await get('settings')).blocks, 'three');
    ok('when Instagram says so before the first, all three go in that one');
    world.allows = 'after';
    await status('locks.up', 'half');
    assert.equal(texts('locks.up').length, 1);
    assert.equal((await get('settings')).blocks, 'one');
    await page.waitForFunction(() => /only the first message to Locks Up/.test(document.querySelector('[data-tip]').innerText));
    await shot('one-only');
    await status('next.one', 'done');
    assert.equal(texts('next.one').length, 1);
    assert.match(texts('next.one')[0], /^Hello[\s\S]*Came across Next One[\s\S]*won't message again$/);
    await page.click('[data-act=tip]');
    await page.waitForFunction(() => document.querySelector('[data-tip]').hidden);
    ok('when it finds out after the first, everyone after that gets all of it in one, and you are told');
  }

  if (PART === 'accounts') {
    /* Never from an account that isn't on the list */
    await save({ accounts: [] });
    await add('glow.interiors');
    await start();
    await stopped(/First write the Instagram accounts/);
    await save({ accounts: ['@Second.Account', 'https://www.instagram.com/third.account/', ''] });
    assert.deepEqual((await get('settings')).accounts, ['second.account', 'third.account']);
    world.me = 'main.account';
    await start();
    await stopped(/logged in as @main\.account, which is not one of your accounts/);
    assert.deepEqual([world.opened, world.typed], [[], []]);
    await page.click('[data-tab=settings]');
    await page.waitForFunction(() => /Stopped/.test(document.querySelector('[data-state]').textContent));
    await shot('wrong-account');
    ok('your main account is never used: it stops before opening anyone');
    world.me = '';
    await ig().goto('https://www.instagram.com/direct/inbox/');
    await start();
    await waitFor('it to look on the home page', async () => new URL(ig().url()).pathname === '/');
    await patchRun({ blind: 1 });
    await stopped(/can't see which Instagram account/);
    assert.deepEqual(world.opened, []);
    ok("nor when it can't see who is logged in");
    /* The page checks it once more, for a test too */
    world.me = 'main.account';
    await page.fill('[data-test-handle]', 'a.friend');
    await page.click('[data-act=test]');
    await page.waitForFunction(() => /not one of your accounts/.test(document.querySelector('[data-test]').textContent), null, { timeout: 30000 });
    assert.deepEqual(world.typed, []);
    Object.assign(world, { me: 'third.account', noMenu: true });
    await page.click('[data-act=test]');
    await page.waitForFunction(() => /^Sent\./.test(document.querySelector('[data-test]').textContent), null, { timeout: 40000 });
    assert.equal(texts('a.friend').length, 3);
    await page.waitForFunction(() => document.querySelector('[data-steps]').hidden); // accounts and test done
    ok('a test goes out only from an account on the list');
  }

  if (PART === 'together') {
    /* Two Chrome profiles open at once, each with its own account and the same list of accounts, both finding and sending */
    const accounts = ['second.account', 'third.account'];
    const ctx2 = await openChrome('profile2', 'third.account');
    const sw2 = ctx2.serviceWorkers()[0] || (await ctx2.waitForEvent('serviceworker'));
    const page2 = await ctx2.newPage();
    await page2.goto(`chrome-extension://${new URL(sw2.url()).host}/dashboard/dashboard.html`);
    const names = ['blue.pools', 'green.gardens.ae', 'stone.house', 'oak.joinery'];
    const both = [[page, sw], [page2, sw2]];
    await Promise.all(both.map(async ([p]) => {
      await p.evaluate((patch) => chrome.runtime.sendMessage({ type: 'settings:save', patch }), { accounts, find: true, gapMin: 0, gapMax: 0, days: [0, 1, 2, 3, 4, 5, 6] });
      await p.evaluate(() => chrome.runtime.sendMessage({ type: 'start' }));
    }));
    await waitFor('everyone to have all three', async () => {
      await sw2.evaluate(() => void tick());
      return names.every((n) => texts(n).length >= 3);
    }, 90000);
    const by = accounts.map((a) => world.sent.filter((m) => m.by === a));
    assert.ok(by.every((l) => l.length), 'both send');
    assert.ok(by[0][0].at < by[1].at(-1).at && by[1][0].at < by[0].at(-1).at, 'at the same time');
    for (const n of names) {
      assert.equal(texts(n).length, 3);
      assert.equal(new Set(world.sent.filter((m) => m.to === n).map((m) => m.by)).size, 1, `${n} heard from two`);
    }
    assert.deepEqual([...world.opened].sort(), [...names].sort(), 'and nobody is even opened by both');
    ok(`two accounts in two Chrome profiles send at the same time, ${by[0].length / 3} and ${by[1].length / 3} businesses, nobody twice`);
  }

  if (PART === 'ways') {
    /* No Message button, somebody else's chat, a page that ignores a paste */
    world.noButton.add('no.button');
    world.noPaste = true;
    await add('no.button');
    await start();
    await status('no.button', 'done', 60000);
    assert.equal(texts('no.button').length, 3);
    ok("without a Message button, Meta's own chat link is used. Without paste, the text still goes in");
    world.noPaste = false;
    world.wrongChat = true;
    for (const h of ['a.wrong', 'b.wrong', 'c.wrong']) world.noLink.add(h);
    await add('a.wrong', 'b.wrong', 'c.wrong');
    await sw.evaluate(() => (globalThis.quick = true));
    await start();
    await waitFor('it to open the wrong chat', async () => ig().url().includes('/direct/t/someone.else'));
    await new Promise((r) => setTimeout(r, 4000));
    assert.ok(!world.typed.includes('someone.else') && !chats['someone.else'], 'nothing is typed in a chat with someone else');
    ok('nothing is ever typed in a chat with somebody else');
  }

  if (PART === 'skips') {
    /* Who doesn't get one */
    chats['old.friend'] = [{ mine: false, text: 'Hi, thanks for the call' }];
    world.gone.add('gone.page');
    world.closed.add('closed.page');
    Object.assign(world.posts, { 'quiet.page': [300, 90], 'small.page': [9, 1], 'busy.page': [300, 1] });
    await add('old.friend', 'gone.page', 'closed.page');
    await start();
    await status('old.friend', 'talked');
    await status('gone.page', 'closed');
    await status('closed.page', 'closed');
    assert.equal(texts('old.friend').length, 0);
    assert.ok(!world.typed.includes('old.friend'), 'no draft is left either');
    assert.deepEqual((await get('run')).sent, {}, 'none of them counts');
    ok('someone you already talk to, a page that is gone and one that takes no messages are skipped');
    const found = (id) => ({ id, instagram: id, business: 'X Pools', firstName: '', website: null, offer: 'ads', source: 'found', status: 'queued', addedAt: Date.now(), sent: [], doubt: false });
    await sw.evaluate((list) => locked(async () => { const s = await load(); for (const p of list) s.people[p.id] = p; await save(s, 'people'); }), ['quiet.page', 'small.page', 'busy.page'].map(found));
    await start();
    await status('quiet.page', 'quiet');
    await status('small.page', 'quiet');
    await status('busy.page', 'done');
    assert.deepEqual([texts('quiet.page').length, texts('small.page').length, texts('busy.page').length], [0, 0, 3]);
    ok('a found page that stopped posting, or has few posts, gets nothing');
    await say({ type: 'people:skip', list: [{ instagram: 'Glow.ae' }] });
    assert.equal((await add('glow.ae', 'busy.page')).known, 2);
    ok('names you rule out, and everyone messaged before, never get in again');
  }

  if (PART === 'after') {
    /* What Instagram shows, or doesn't, after Send */
    world.shows = 'nothing';
    await add('no.sign');
    await start();
    await waitFor('the first', async () => texts('no.sign').length === 1);
    await waitFor('it to look again', async () => ((await get('run')).job || {}).doubt, 60000);
    world.shows = '';
    await status('no.sign', 'done');
    assert.equal(texts('no.sign').length, 3);
    assert.equal(new Set(texts('no.sign')).size, 3);
    ok('with no sign of it, the chat is opened again and the message found there. The rest follows and nothing goes twice');
  }

  if (PART === 'refused') {
    world.shows = 'failed';
    await add('fail.one', 'fail.two', 'fail.three');
    await start();
    await waitFor('the first', async () => ((await person('fail.one')) || {}).status === 'check');
    await now();
    await stopped(/didn't let the last two messages through/);
    assert.deepEqual([(await person('fail.one')).status, (await person('fail.two')).status, (await person('fail.three')).status], ['check', 'check', 'queued']);
    assert.ok(!world.opened.includes('fail.three'));
    ok('two messages that Instagram refuses stop it');
  }

  if (PART === 'limits') {
    /* Things only you can sort out */
    world.shows = 'limit';
    await add('limit.one', 'limit.two');
    await start();
    await stopped(/Instagram shows a warning: "Try Again Later/);
    assert.equal(texts('limit.one').length, 0);
    assert.ok(!world.opened.includes('limit.two'));
    await page.waitForFunction(() => /Try Again Later/.test(document.querySelector('[data-note]').textContent));
    ok('a limit after Send stops everything');
    world.shows = '';
    await ig().goto('https://www.instagram.com/');
    await start();
    await status('limit.one', 'check');
    assert.equal(texts('limit.one').length, 0, 'it was pressed once');
    ok('the one it was at is left for you, never sent again');
    world.challenge = true;
    await ig().goto('https://www.instagram.com/');
    await start();
    await stopped(/suspect automated behavior/);
    world.challenge = false;
    world.loggedOut = true;
    await ig().goto('https://www.instagram.com/');
    await start();
    await stopped(/logged out/);
    ok('so do an account check and a login page');
  }

  if (PART === 'yours') {
    await add('step.back');
    await start();
    await waitFor('the page', async () => world.opened.includes('step.back'));
    await ig().mouse.click(500, 500);
    await waitFor('it to step back', async () => (await get('run')).pauseUntil > Date.now());
    assert.equal(texts('step.back').length, 0);
    await status('step.back', 'done');
    assert.equal(texts('step.back').length, 3);
    ok('it steps back when you use the window, and goes on later');
    await add('half.way');
    await start();
    await now();
    await waitFor('the hello', async () => texts('half.way').length === 1);
    await ig().mouse.click(500, 500);
    await waitFor('it to step back', async () => (await get('run')).pauseUntil > Date.now());
    assert.ok(texts('half.way').length < 3);
    await status('half.way', 'done');
    assert.equal(new Set(texts('half.way')).size, 3);
    assert.equal(texts('half.way').length, 3);
    ok('halfway too: then only what was left goes out');
    await add('one.more', 'two.more');
    await start();
    await waitFor('the page', async () => (await now(), ((await get('run')).job || {}).phase === 'opening'));
    await page.click('[data-act=toggle]');
    await new Promise((r) => setTimeout(r, 9000));
    assert.equal(texts('one.more').length, 0);
    ok('Stop stops the one it was opening');
    page.once('dialog', (d) => d.accept());
    await page.click('[data-act=remove]');
    await waitFor('all gone', async () => !Object.keys(await get('people')).length);
    assert.deepEqual([(await add('one.more')).added, (await add('step.back')).known], [1, 1]);
    ok('you can take people off, and who was messaged stays out');
  }

  if (PART === 'finding') {
    /* With nobody on the list and nothing changed in Settings but the accounts */
    const names = ['blue.pools', 'green.gardens.ae', 'stone.house', 'oak.joinery'];
    await page.evaluate(() => chrome.storage.local.clear());
    await save({ accounts: ['second.account'], days: [0, 1, 2, 3, 4, 5, 6], gapMin: 200, gapMax: 200 });
    world.googleWall = true;
    await start();
    await waitFor('the first ones', async () => (await person('blue.pools')));
    assert.deepEqual(world.searches.slice(0, 2), ['site:instagram.com interior design company Dubai', 'bing site:instagram.com interior design company Dubai']);
    assert.match((await get('find')).alert, /^Google asked if you're a robot\. It searches with Bing meanwhile/);
    assert.deepEqual(Object.keys(await get('people')).sort(), [...names].sort(), 'no page from abroad, property ad, private person or page with 4 posts');
    await page.waitForFunction(() => /4 seen, 4 added/.test(document.querySelector('[data-find-log]').textContent));
    assert.deepEqual(Object.values(await get('people')).map((p) => p.looking), ['', '', '', ''], 'their pages say nothing about interior design, so the message does not either');
    ok('from an empty list it finds home improvement businesses in the UAE, with Bing when Google asks for a captcha');
    await waitFor('the first message', async () => names.some((n) => texts(n).length));
    await page.click('[data-tab=people]');
    await shot('finding');
    ok('and messages them');

    /* Three accounts, each in its own Chrome profile with the same list */
    const accounts = ['second.account', 'third.account', 'fourth.account'];
    world.googleWall = false;
    const got = [];
    for (const me of accounts) {
      await page.evaluate(() => chrome.storage.local.clear());
      world.me = me;
      await ig().goto('https://www.instagram.com/');
      await save({ accounts, days: [0, 1, 2, 3, 4, 5, 6], gapMin: 200, gapMax: 200 });
      await start();
      await waitFor(`a search on ${me}`, async () => (await get('find')).log?.length);
      await say({ type: 'stop' });
      got.push(...Object.keys(await get('people')));
    }
    assert.deepEqual(got.sort(), [...names].sort(), 'together they have everyone, and nobody twice');
    ok('three accounts share the businesses out, nobody twice');
  }

  if (PART === 'setup') {
    await page.click('[data-tab=messages]');
    await shot('messages');
    const own = async () => ((await get('settings')).messages.ads || {}).main;
    await page.fill('[data-messages] article:nth-child(2) textarea', 'Hello {nmae}');
    await page.click('h1');
    await page.waitForSelector('.problem:text("nmae")');
    assert.ok(!(await own()));
    await page.fill('[data-messages] article:nth-child(2) textarea', 'We help {business}');
    await page.click('h1');
    await waitFor('your wording', async () => (await own()) === 'We help {business}');
    await page.click('text=Back to the original >> visible=true');
    await waitFor('the original', async () => !(await own()));
    await page.click('[data-tab=settings]');
    await page.fill('[name=accounts]', '@second.account\n@third.account');
    await page.fill('[name=perDay]', '35');
    await page.click('.save button');
    await waitFor('the settings', async () => (await get('settings')).perDay === 35);
    assert.deepEqual((await get('settings')).accounts, ['second.account', 'third.account']);
    await shot('settings');
    await page.click('[data-tab=people]');
    await page.click('.box summary');
    await page.fill('[data-list]', 'Glow Interiors, @glow.ae\nhttps://www.instagram.com/fit.out/\nno name here at all\nGlow Again, @Glow.ae');
    await page.click('[data-act=add]');
    await page.waitForFunction(() => /^2 added, 1 .*here already, 1 with no Instagram name$/.test(document.querySelector('[data-added]').textContent));
    await page.fill('[data-list]', 'business,phone,instagram,status\nFit Out,971501234567,fit.out,Sent');
    await page.click('[data-act=skip]');
    await page.waitForFunction(() => /^1 will never be messaged/.test(document.querySelector('[data-added]').textContent));
    assert.equal((await person('fit.out')).status, 'stopped');
    ok("your wording, your settings, your own list, and Auto Sender's list to leave out");

    /* Meta's API: only active pages are added */
    await page.click('[data-tab=settings]');
    await page.click('[data-ig-box] summary').catch(() => {});
    for (const [k, v] of [['token', 'short'], ['appId', '123'], ['appSecret', 'abc']]) await page.fill(`[data-ig=${k}]`, v);
    await page.click('[data-act=ig-connect]');
    await page.waitForFunction(() => /Connected as @me/.test(document.querySelector('[data-ig-state]').textContent));
    assert.ok(!JSON.stringify(await sw.evaluate(() => chrome.storage.local.get())).includes('"abc"'), 'the app secret is not kept');
    await say({ type: 'people:remove', ids: Object.keys(await get('people')) });
    await save({ accounts: ['second.account'], find: true, offer: 'auto' });
    await start();
    await waitFor('the checked ones', async () => (await person('blue.pools')) && (await person('green.gardens.ae')));
    assert.deepEqual(Object.values(await get('people')).map((p) => [p.instagram, p.business, p.offer]).sort(), [['blue.pools', 'Blue Pools', 'website'], ['green.gardens.ae', 'Green Gardens', 'ads']], 'not the one that stopped posting, nor the one with 12 posts');
    ok("with Meta's API only active pages go in");
  }
  assert.deepEqual(errors, []);
  await done(0);
} catch (e) {
  console.error(`E2E FAILED (${PART}):`, e);
  await done(1);
}
