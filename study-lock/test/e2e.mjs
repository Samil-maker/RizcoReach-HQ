// End-to-end test: real Chromium with the unpacked extension, against a fake YouTube (watch pages, oEmbed,
// channel pages, search, Shorts) and a fake website, all served on this machine. No real traffic leaves it.
//   node study-lock/test/e2e.mjs [--shots <dir>]
// Needs Playwright (global or local) and openssl.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw;
try {
  pw = require('playwright');
} catch {
  pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const EXT = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > -1 ? path.resolve(process.argv[shotsArg + 1]) : null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-e2e-'));

/* ------------------------------------------------------------------ the fake YouTube */
const VIDEOS = {
  ALLOWED1aaa: { name: 'Rajat Arora', handle: 'RajatAroraOfficial', title: 'Partnership Accounts One Shot' },
  PWVIDEO1aaa: { name: 'PW Commerce Wallah Class 12', handle: 'PWCommerceWallahClass12', title: 'Business Studies Marathon' },
  BLOCKED1aaa: { name: 'Some Gaming Channel', handle: 'somegaming', title: 'Funniest moments' },
  NOEMBEDaaa1: { name: 'Rajat Arora', handle: 'rajataroraofficial', title: 'Embedding off', oembed: 401 },
  NOEMBEDbbb2: { name: 'Some Gaming Channel', handle: 'somegaming', title: 'Embedding off too', oembed: 401 },
  UNKNOWN1aaa: { title: 'Nobody knows', oembed: 404 },
};
const LISTS = {
  PLOK: { name: 'Rajat Arora', handle: 'rajataroraofficial' },
  PLBAD: { name: 'Some Gaming Channel', handle: 'somegaming' },
};
const oembedCalls = {};

// One second of silence, so <video> elements really play in headless Chromium.
const WAV = (() => {
  const n = 8000;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  b.fill(128, 44);
  return b;
})();

const page = (title, body, script = '') =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="margin:0;font:16px sans-serif">${body}` +
  `<script>window.keys = 0; document.addEventListener('keydown', () => window.keys++);${script}</script></body></html>`;

function watchPage(id) {
  const v = VIDEOS[id] || { title: 'Missing' };
  const owner = v.handle ? `<a href="/@${v.handle}">${v.name}</a>` : '';
  return page(
    v.title,
    `<ytd-app><ytd-page-manager><ytd-watch-flexy video-id="${id}" style="display:flex;gap:24px;padding:24px">
      <div id="primary"><video id="player" src="/test.wav" loop width="640" height="360" style="background:#000"></video>
        <h1 id="title">${v.title}</h1>
        <ytd-watch-metadata><div id="owner"><ytd-video-owner-renderer>${owner}</ytd-video-owner-renderer></div></ytd-watch-metadata>
        <ytd-comments id="comments">Comments: first!</ytd-comments></div>
      <div id="secondary"><div id="related">Recommended: 10 hours of cat videos</div></div>
    </ytd-watch-flexy></ytd-page-manager></ytd-app>`,
    // How YouTube changes videos without a reload: new address, then the page updates, then an event.
    `const VIDEOS = ${JSON.stringify(VIDEOS)};
     window.spaGo = (p) => {
       history.pushState({}, '', p);
       const id = new URL(location.href).searchParams.get('v');
       const v = VIDEOS[id] || {};
       document.querySelector('ytd-watch-flexy').setAttribute('video-id', id);
       document.querySelector('#title').textContent = v.title;
       document.querySelector('ytd-video-owner-renderer').innerHTML = v.handle ? '<a href="/@' + v.handle + '">' + v.name + '</a>' : '';
       document.dispatchEvent(new CustomEvent('yt-navigate-finish'));
     };`,
  );
}

function youtube(req, res, url) {
  const send = (status, body, type = 'text/html; charset=utf-8') => {
    res.writeHead(status, { 'content-type': type });
    res.end(body);
  };
  const p = url.pathname;
  if (p === '/test.wav') return send(200, WAV, 'audio/wav');
  if (p === '/oembed') {
    const target = new URL(url.searchParams.get('url'));
    const id = target.searchParams.get('v');
    const list = target.searchParams.get('list');
    const key = id || list;
    oembedCalls[key] = (oembedCalls[key] || 0) + 1;
    const item = id ? VIDEOS[id] : LISTS[list];
    if (!item || item.oembed) return send(item ? item.oembed : 404, item && item.oembed === 401 ? 'Unauthorized' : 'Not Found', 'text/plain');
    return send(200, JSON.stringify({ type: 'video', title: item.title || 'Playlist', author_name: item.name, author_url: 'https://www.youtube.com/@' + item.handle }), 'application/json');
  }
  if (p === '/watch') return send(200, watchPage(url.searchParams.get('v')));
  if (p === '/') return send(200, page('YouTube', '<ytd-app><ytd-browse page-subtype="home"><h1>Home feed full of distractions</h1></ytd-browse></ytd-app>'));
  if (p === '/playlist') return send(200, page('Playlist', `<ytd-browse page-subtype="playlist"><h1>Playlist ${url.searchParams.get('list')}</h1></ytd-browse>`));
  return send(200, page('YouTube page', `<h1>YouTube page ${p}</h1>`));
}

function website(req, res, url) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(page('Example', `<h1 id="site">Example site ${url.pathname}</h1><video src="https://www.youtube.com/test.wav" loop></video>`));
}

function handler(req, res) {
  const host = (req.headers.host || '').split(':')[0];
  const url = new URL(req.url, `https://${host}`);
  if (host.endsWith('youtube.com')) return youtube(req, res, url);
  return website(req, res, url);
}

execSync(`openssl req -x509 -newkey rsa:2048 -nodes -keyout ${tmp}/key.pem -out ${tmp}/cert.pem -days 2 -subj "/CN=localhost" 2>/dev/null`);
const httpsServer = https.createServer({ key: fs.readFileSync(`${tmp}/key.pem`), cert: fs.readFileSync(`${tmp}/cert.pem`) }, handler);
const httpServer = http.createServer(handler);
// One port for both schemes: peek at the first byte (0x16 = TLS handshake).
const mux = net.createServer((sock) =>
  sock.once('data', (buf) => {
    sock.pause();
    sock.unshift(buf);
    (buf[0] === 0x16 ? httpsServer : httpServer).emit('connection', sock);
    process.nextTick(() => sock.resume());
  }),
);
await new Promise((r) => mux.listen(0, '127.0.0.1', r));
const PORT = mux.address().port;
const HOSTS = ['www.youtube.com', 'm.youtube.com', 'example.com', 'news.example.com'];

/* ------------------------------------------------------------------ the browser */
const ctx = await pw.chromium.launchPersistentContext(path.join(tmp, 'profile'), {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: SHOTS ? 2 : 1,
  args: [
    `--disable-extensions-except=${EXT}`,
    `--load-extension=${EXT}`,
    `--host-resolver-rules=${HOSTS.map((h) => `MAP ${h} 127.0.0.1:${PORT}`).join(', ')}`,
    '--ignore-certificate-errors',
    '--no-proxy-server',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
ctx.on('page', (pg) => pg.on('pageerror', (e) => console.log('[page error]', pg.url().slice(0, 80), e.message)));

/** Chromium names an unpacked extension after its folder: SHA-256 of the path, first 32 hex digits, 0-f → a-p. */
const extId = [...crypto.createHash('sha256').update(EXT).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const extUrl = (p) => `chrome-extension://${extId}/${p}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label, ms = 6000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    last = await fn();
    if (last) return last;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
}
/** The text of the Study Lock screen on the page, or null when no screen covers it. */
const screenText = (pg) =>
  pg.evaluate(() => {
    const el = document.querySelector('study-lock-screen');
    return el && el.isConnected ? el.shadowRoot.querySelector('.wrap').innerText.replace(/\s+/g, ' ').trim() : null;
  });
const screenSays = (pg, text) => waitFor(async () => ((await screenText(pg)) || '').includes(text), `screen saying "${text}"`, 12000);
const noScreen = async (pg, settle = 700) => {
  await sleep(settle);
  assert.equal(await screenText(pg), null, `no screen on ${pg.url()}`);
};
/** Starts the page's video from the page itself and reports whether it is still playing a moment later. */
const tryToPlay = (pg) =>
  pg.evaluate(async () => {
    const v = document.querySelector('video');
    v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 400));
    return !v.paused;
  });
const shot = async (pg, name) => SHOTS && (await pg.screenshot({ path: path.join(SHOTS, name + '.png') }));
const yt = (p) => 'https://www.youtube.com' + p;

let failed = false;
const steps = [];
async function step(name, fn) {
  try {
    await fn();
    steps.push('ok   ' + name);
  } catch (e) {
    failed = true;
    steps.push('FAIL ' + name + '\n     ' + (e && e.message));
  }
}

try {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const tab = await ctx.newPage();
  await tab.goto(extUrl('popup.html'));
  assert.equal(await tab.title(), 'Study Lock', 'extension pages open (extension ID worked out right)');

  await step('a video from a study channel plays, without recommendations or comments', async () => {
    await tab.goto(yt('/watch?v=ALLOWED1aaa'));
    await noScreen(tab);
    assert.equal(await tryToPlay(tab), true);
    const hidden = await tab.evaluate(() => ['#related', '#comments'].map((s) => getComputedStyle(document.querySelector(s)).display));
    assert.deepEqual(hidden, ['none', 'none']);
    await tab.keyboard.press('k');
    assert.equal(await tab.evaluate(() => window.keys), 1, 'keys reach an open page');
  });

  await step('a video from any other channel is closed and can’t play', async () => {
    await tab.goto(yt('/watch?v=BLOCKED1aaa'));
    await screenSays(tab, 'Not on your study list');
    assert.match(await screenText(tab), /This video is from Some Gaming Channel/);
    assert.equal(await tryToPlay(tab), false);
    await tab.keyboard.press('k');
    assert.equal(await tab.evaluate(() => window.keys), 0, 'keys never reach a closed page');
    await shot(tab, 'blocked-video');
  });

  await step('changing videos without a reload is checked too, and answers are remembered', async () => {
    await tab.goto(yt('/watch?v=ALLOWED1aaa'));
    await noScreen(tab);
    const before = oembedCalls.ALLOWED1aaa;
    await tab.evaluate(() => window.spaGo('/watch?v=BLOCKED1aaa'));
    await screenSays(tab, 'Some Gaming Channel');
    await tab.evaluate(() => window.spaGo('/watch?v=PWVIDEO1aaa'));
    await waitFor(async () => (await screenText(tab)) === null, 'the PW video to open');
    await tab.evaluate(() => window.spaGo('/watch?v=ALLOWED1aaa'));
    await noScreen(tab, 400);
    assert.equal(oembedCalls.ALLOWED1aaa, before, 'no second oEmbed call for a video already checked');
  });

  await step('when oEmbed won’t say, the channel link on the page decides', async () => {
    await tab.goto(yt('/watch?v=NOEMBEDaaa1'));
    await noScreen(tab, 1200);
    await tab.goto(yt('/watch?v=NOEMBEDbbb2'));
    await screenSays(tab, 'This video is from Some Gaming Channel');
  });

  await step('when nothing says who made a video, it stays closed', async () => {
    await tab.goto(yt('/watch?v=UNKNOWN1aaa'));
    await screenSays(tab, 'Couldn’t check this video');
    assert.equal(await tryToPlay(tab), false);
  });

  await step('the home page is the study home, and its search stays inside the channel', async () => {
    await tab.goto(yt('/'));
    await screenSays(tab, 'Your study channels');
    const text = await screenText(tab);
    assert.match(text, /Rajat Arora.*@rajataroraofficial.*PW Commerce Wallah Class 12.*@pwcommercewallahclass12/);
    assert.ok(await tab.locator('study-lock-screen a[href="/@rajataroraofficial/videos"]').count());
    await shot(tab, 'study-home');
    const box = tab.locator('study-lock-screen input[aria-label="Search Rajat Arora"]');
    await box.fill('journal entries');
    await box.press('Enter');
    await tab.waitForURL(/\/@rajataroraofficial\/search\?query=journal%20entries$/);
    await noScreen(tab);
  });

  await step('YouTube search points into the study channels', async () => {
    await tab.goto(yt('/results?search_query=partnership'));
    await screenSays(tab, 'YouTube search is closed');
    assert.equal(await tab.locator('study-lock-screen input[aria-label="Search PW Commerce Wallah Class 12"]').inputValue(), 'partnership');
  });

  await step('Shorts open in the normal player, where the channel check runs', async () => {
    await tab.goto(yt('/shorts/BLOCKED1aaa'));
    await tab.waitForURL(/\/watch\?v=BLOCKED1aaa$/);
    await screenSays(tab, 'Not on your study list');
  });

  await step('feeds and other parts of YouTube are closed', async () => {
    for (const p of ['/feed/subscriptions', '/feed/trending', '/gaming']) {
      await tab.goto(yt(p));
      await screenSays(tab, 'This part of YouTube is closed');
    }
  });

  await step('channel pages and playlists open only for study channels', async () => {
    await tab.goto(yt('/@rajataroraofficial/videos'));
    await noScreen(tab);
    await tab.goto(yt('/@somegaming'));
    await screenSays(tab, '@somegaming isn’t one of your study channels');
    await tab.goto(yt('/playlist?list=PLOK'));
    await noScreen(tab);
    await tab.goto(yt('/playlist?list=PLBAD'));
    await screenSays(tab, 'This playlist is from Some Gaming Channel');
  });

  const site = await ctx.newPage();
  await step('other websites are untouched outside a study session', async () => {
    await site.goto('https://example.com/');
    await noScreen(site);
    assert.equal(await site.locator('#site').count(), 1);
  });

  const popup = await ctx.newPage();
  await step('the popup starts a session after one confirmation', async () => {
    await popup.setViewportSize({ width: 320, height: 440 });
    await popup.goto(extUrl('popup.html'));
    await popup.locator('[data-incognito]').waitFor(); // Incognito isn't allowed in a fresh profile
    assert.equal(await popup.getByRole('button', { name: 'Open the setting' }).count(), 1);
    await shot(popup, 'popup-start');
    await popup.click('[data-minutes="90"]');
    await popup.getByText('Lock for 1 hour 30 min?').waitFor();
    await shot(popup, 'popup-confirm');
    await popup.click('[data-start]');
    await popup.getByText('Study session').waitFor();
    assert.match(await popup.locator('[data-left]').textContent(), /^1:(29:5\d|30:00)$/);
    await shot(popup, 'popup-running');
  });

  await step('a running session covers websites that are already open, and new ones', async () => {
    await screenSays(site, 'example.com is closed until');
    assert.match(await screenText(site), /Study session 1:(29:5\d|30:00)/i);
    assert.equal(await tryToPlay(site), false);
    await shot(site, 'session-other-site');
    const other = await ctx.newPage();
    await other.goto('https://news.example.com/today');
    await screenSays(other, 'news.example.com is closed until');
    await other.close();
  });

  await step('study channels still open during a session', async () => {
    await tab.goto(yt('/watch?v=PWVIDEO1aaa'));
    await noScreen(tab);
    await tab.goto(yt('/'));
    await screenSays(tab, 'Study session until');
  });

  await step('the popup has no way to stop a session, and the channel list is locked', async () => {
    await popup.reload();
    await popup.getByText('Study session').waitFor();
    assert.equal(await popup.locator('[data-minutes]').count(), 0);
    assert.equal(await popup.getByRole('button', { name: 'Edit' }).count(), 0);
    const opts = await ctx.newPage();
    await opts.goto(extUrl('options.html'));
    await opts.locator('[data-locked]').waitFor();
    assert.equal(await opts.getByRole('button', { name: 'Add channel' }).isDisabled(), true);
    assert.equal(await opts.getByRole('button', { name: 'Remove Rajat Arora' }).isDisabled(), true);
    await shot(opts, 'settings-locked');
    await opts.close();
  });

  await step('when the timer runs out, websites open again by themselves', async () => {
    await popup.evaluate(async () => {
      const { session } = await chrome.storage.local.get('session');
      await chrome.storage.local.set({ session: { ...session, endsAt: Date.now() + 2000 } });
    });
    await screenSays(site, 'example.com is closed until');
    await waitFor(async () => (await screenText(site)) === null, 'the site to open again', 6000);
    assert.equal(await site.locator('#site').count(), 1);
    const fresh = await ctx.newPage();
    await fresh.goto('https://news.example.com/later');
    await noScreen(fresh);
    await fresh.close();
  });

  await step('the settings page adds and removes channels', async () => {
    const opts = await ctx.newPage();
    await opts.goto(extUrl('options.html'));
    await opts.getByText('Add a channel').waitFor();
    assert.ok(!/\bnull\b|undefined/.test(await opts.locator('body').innerText()), 'no stray null or undefined on the page');
    await opts.getByLabel('Channel link or @handle').fill('hello there');
    await opts.getByRole('button', { name: 'Add channel' }).click();
    await opts.getByText('That doesn’t look like a YouTube channel').waitFor();
    await opts.getByLabel('Channel link or @handle').fill('https://www.youtube.com/@SomeGaming/videos');
    await opts.getByLabel('Name (optional)').fill('Some Gaming');
    await opts.getByRole('button', { name: 'Add channel' }).click();
    await opts.getByRole('button', { name: 'Remove Some Gaming' }).waitFor();
    await shot(opts, 'settings');
    await tab.goto(yt('/watch?v=BLOCKED1aaa'));
    await noScreen(tab);
    await opts.getByLabel('Channel link or @handle').fill('@rajataroraofficial');
    await opts.getByRole('button', { name: 'Add channel' }).click();
    await opts.getByText('That channel is already on your list.').waitFor();
    await opts.getByRole('button', { name: 'Remove Some Gaming' }).click();
    await waitFor(async () => (await opts.getByRole('button', { name: 'Remove Some Gaming' }).count()) === 0, 'the channel to go');
    await tab.goto(yt('/watch?v=BLOCKED1aaa'));
    await screenSays(tab, 'Not on your study list');
    await opts.close();
  });
} catch (e) {
  failed = true;
  steps.push('FAIL setup\n     ' + (e && e.stack));
} finally {
  console.log(steps.join('\n'));
  await ctx.close().catch(() => {});
  mux.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? '\nE2E FAILED' : `\nE2E passed: ${steps.length} checks`);
process.exit(failed ? 1 : 0);
