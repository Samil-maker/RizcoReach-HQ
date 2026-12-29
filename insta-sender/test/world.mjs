// Stand-ins for Instagram, Google, Bing and Meta's API, built the way those pages look from outside. Nothing here talks
// to a real service, and every business in it is made up.
import { AsyncLocalStorage } from 'node:async_hooks';

/** The account of the browser that asks, when two are open at once. Else it is world.me. */
export const account = new AsyncLocalStorage();
const who = () => account.getStore() ?? world.me;
export const chats = {}; // by Instagram name: [{ mine, text }]
export const world = {
  me: 'second.account', // who is logged in. '' when the page doesn't show it
  noMenu: false, // a version of the page whose menu doesn't show who you are
  loggedOut: false,
  warning: '', // a pop up on every page
  challenge: false, // Instagram's own "confirm it's you" page
  noButton: new Set(), // pages without a Message button
  noLink: new Set(), // names Meta's own chat link does nothing for
  gone: new Set(),
  closed: new Set(), // they take no messages from strangers: said after Send
  posts: {}, // by name: [how many, days since the last]
  allows: 'three', // messages to a stranger: 'three', 'after' (locks after the first) or 'before' (says so before it)
  opens: 'load', // how the chat opens from their page: 'load' (a new page), 'spa' (the same page) or 'popup'
  shows: '', // what goes wrong after Send: 'failed' (says so), 'lost' (empties the box and nothing), 'nothing' (sent, no sign of it), 'limit' (a warning)
  wrongChat: false, // Message opens a chat with somebody else
  noPaste: false,
  notifications: true, // the pop up that asks to turn them on
  googleWall: false,
  bingWall: false,
  opened: [],
  typed: [],
  sent: [], // { by, to, at }
  searches: [],
};

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const menu = () => `${world.noMenu && who() ? `<script type="application/json">{"config":"{\\"viewer\\":{\\"id\\":\\"1\\",\\"username\\":\\"${who()}\\"}}"}</script>` : ''}<nav><a href="/">Home</a><a href="/direct/inbox/">Messages</a>${who() && !world.noMenu ? `<a href="/${who()}/"><img alt="${who()}'s profile picture"><span>Profile</span></a>` : ''}</nav>`;
const popup = () => (world.warning ? `<div role="dialog">${esc(world.warning)}<button>OK</button></div>` : '');
const row = (m) => `<div role="row"><div dir="auto">${esc(m.text)}</div></div>`;
const log = (h) => ((chats[h] || []).length ? `<div>Today 3:45 PM</div>${chats[h].map(row).join('')}` : '');
const intro = (h) => (world.allows === 'before' && !chats[h] ? '<div>You can only send one message in this invite.</div>' : '');
const long = (t) => new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** The chat, as a function in the page, so it can be opened there or come with a page of its own. */
const CHAT = `<script>
  function openChat(h, html, where) {
    where.innerHTML = '<section><header><a href="/' + h + '/">Their name</a></header><div id="log"><div role="row"><div>' + h + ' · Instagram</div><a href="/' + h + '/" role="button">View profile</a></div></div><div><div contenteditable="true" role="textbox" aria-label="Message" aria-placeholder="Message..." style="min-height:20px"></div><span id="s"></span></div></section>';
    const box = where.querySelector('[contenteditable]');
    const fill = (t) => {
      box.innerText = t;
      where.querySelector('#s').innerHTML = t ? '<div role="button" tabindex="0">Send</div>' : '<div role="button" aria-label="Voice Clip"></div>';
      if (t) fetch('/mock/typed?h=' + h);
    };
    fill('');
    setTimeout(() => (where.querySelector('#log').innerHTML += html), 700);
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      if (NO_PASTE) return;
      const t = e.clipboardData.getData('text/plain');
      const all = !box.innerText.trim() || String(getSelection()).trim() === box.innerText.trim();
      setTimeout(() => fill(all ? t : box.innerText + t), 60);
    });
    box.addEventListener('input', () => fill(box.innerText));
    where.addEventListener('click', async (e) => {
      if (!/^Send$/.test(e.target.textContent) || !box.innerText) return;
      const r = await (await fetch('/mock/send', { method: 'POST', body: JSON.stringify({ h, text: box.innerText }) })).json();
      if (r.empty) fill('');
      if (r.html) where.querySelector('#log').innerHTML = r.html;
      if (r.lock) box.remove();
      if (r.later) setTimeout(() => (where.querySelector('#log').innerHTML += r.later), 1200);
      if (r.dialog) setTimeout(() => document.body.insertAdjacentHTML('beforeend', r.dialog), 1200);
    });
  }
</script>`;
const NOTIFY = '<div role="dialog" id="ask">Turn on Notifications<button>Turn On</button><button onclick="this.parentNode.remove()">Not Now</button></div>';
const chatPage = (h) => `${menu()}${popup()}${world.notifications ? NOTIFY : ''}<main><div id="chat"></div></main>${CHAT.replace('NO_PASTE', world.noPaste)}<script>setTimeout(() => openChat(${JSON.stringify(h)}, ${JSON.stringify(intro(h) + log(h))}, document.querySelector('#chat')), 500)</script>`;

function instagram(url) {
  const path = url.pathname.split('/').filter(Boolean);
  if (world.loggedOut) return '<main><form><input name="username"><input name="password" type="password"><button>Log in</button></form></main>';
  if (world.challenge) return `${menu()}<main>We suspect automated behavior on your account</main>`;
  if (!path.length) return `${menu()}${popup()}<main><article>A post by <a href="/some.friend/"><img alt="some.friend's profile picture">some.friend</a></article></main>`;
  if (path[0] === 'direct') return path[2] ? chatPage(path[2]) : `${menu()}<main>Your messages</main>`;
  const [h] = path;
  world.opened.push(h);
  if (world.gone.has(h)) return `${menu()}<main><h2>Sorry, this page isn't available.</h2></main>`;
  const [posts, days] = world.posts[h] || [120, 2];
  const to = world.wrongChat ? 'someone.else' : h;
  const photos = [400, days, days + 9].map((d) => `<a href="/p/${d}/"><img alt="Photo by ${h} on ${long(Date.now() - d * 86400000)}. May be an image of pool."></a>`).join('');
  const open = {
    load: `location.href = '/direct/t/${to}/'`,
    spa: `history.pushState(null, '', '/direct/t/${to}/'), document.querySelector('main').innerHTML = '<div id="chat"></div>', openChat('${to}', ${JSON.stringify(log(to))}, document.querySelector('#chat'))`,
    popup: `openChat('${to}', ${JSON.stringify(log(to))}, document.querySelector('#pop'))`,
  }[world.opens];
  return `${menu()}${popup()}<main><header><h2>${h}</h2><div role="button">Follow</div>${world.noButton.has(h) ? '' : '<div role="button" id="m">Message</div>'}<ul><li>${posts} posts</li><li>1,204 followers</li></ul><a href="/${h}/followers/">followers</a></header><div id="grid"></div></main><div id="pop"></div>${CHAT.replace('NO_PASTE', world.noPaste)}
  <script>
    setTimeout(() => (document.querySelector('#grid').innerHTML = ${JSON.stringify(photos)}), 800);
    const m = document.querySelector('#m');
    if (m) m.onclick = () => { ${open} };
  </script>`;
}

const FOUND = [
  ['blue.pools', 'Blue Pools (@blue.pools) • Instagram photos and videos', 'Swimming pools in Dubai. DM for a quote'],
  ['p/AbC1', 'Before and after of a garden in Mirdif', 'Instagram · green.gardens.ae\n120+ likes · 3 weeks ago\nLandscaping by us'],
  ['stone.house/reel/x9', 'Stone House on Instagram: "Marble works in Sharjah"', 'Marble'],
  ['oak.joinery', 'Oak Joinery (@oak.joinery) • Instagram photos and videos', 'Custom kitchens, Al Quoz. +971 4 222 0009'],
  ['london.lofts', 'London Lofts (@london.lofts) • Instagram photos and videos', 'Loft renovation in Camden'],
  ['ranches.homes', 'Sara Homes (@ranches.homes) • Instagram photos and videos', 'Villa with pool for sale in Dubai'],
  ['some.person', 'Sara (@some.person) • Instagram photos and videos', 'Mum in Dubai'],
  ['tiny.pools', 'Tiny Pools (@tiny.pools) • Instagram photos and videos', '90 Followers, 12 Following, 4 Posts. Dubai'],
];
/** Bing sends its links through a page of its own, with the real address in base64. */
function bing(url) {
  world.searches.push('bing ' + url.searchParams.get('q'));
  if (world.bingWall) return '<div id="b_captcha"></div><p>One last step</p>';
  return `<ol id="b_results">${FOUND.map(([h, title, text]) => `<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&&p=1&u=a1${Buffer.from(`https://www.instagram.com/${h}/`).toString('base64url')}&ntb=1">${esc(title)}</a></h2><div class="b_caption"><p>${esc(text)}</p></div></li>`).join('')}</ol>`;
}
function google(url) {
  world.searches.push(url.searchParams.get('q'));
  if (world.googleWall) return '<form id="captcha-form"></form><p>Our systems have detected unusual traffic from your computer network.</p>';
  return `<div id="search">${FOUND.map(([h, title, text]) => `<div class="MjjYud"><a href="https://www.instagram.com/${h}/"><h3>${esc(title)}</h3></a><div>${esc(text)}</div></div>`).join('')}</div>`;
}

const day = (n) => new Date(Date.now() - n * 86400000).toISOString();
const API = {
  me: { media: { data: [{ timestamp: day(0) }] } },
  'blue.pools': { name: 'Blue Pools', website: 'https://linktr.ee/blue', media_count: 80, media: { data: [{ timestamp: day(3) }] } },
  'green.gardens.ae': { name: 'Green Gardens', website: 'https://green.example', media_count: 64, media: { data: [{ timestamp: day(1) }] } },
  'stone.house': { media_count: 200, media: { data: [{ timestamp: day(300) }] } },
  'oak.joinery': { media_count: 12, media: { data: [{ timestamp: day(1) }] } },
};
function graph(url) {
  if (url.pathname.endsWith('/oauth/access_token')) return { access_token: 'good-token', expires_in: 5184000 };
  if (!['good-token', 'page-token'].includes(url.searchParams.get('access_token'))) return { error: { message: 'Invalid OAuth access token', code: 190 } };
  if (url.pathname.endsWith('/me/accounts')) return { data: [{}, { access_token: 'page-token', instagram_business_account: { id: '1784', username: 'me' } }] };
  const handle = (url.searchParams.get('fields').match(/username\(([^)]+)\)/) || [])[1];
  return API[handle] ? { business_discovery: API[handle] } : { error: { message: 'Invalid user id', code: 110 } };
}

export async function handler(req, res) {
  const host = (req.headers.host || '').split(':')[0];
  const url = new URL(req.url, `https://${host}`);
  if (url.pathname === '/favicon.ico') return res.writeHead(404), res.end();
  const json = (v) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)));
  const html = (v) => (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }), res.end(`<!doctype html><body>${v}`));
  if (host === 'graph.facebook.com') return json(graph(url));
  if (host === 'www.google.com' && url.pathname === '/search') return html(google(url));
  if (host === 'www.bing.com' && url.pathname === '/search') return html(bing(url));
  if (host === 'ig.me') {
    const h = url.pathname.split('/')[2];
    return res.writeHead(302, { location: `https://www.instagram.com/${world.noLink.has(h) ? 'direct/inbox/' : `direct/t/${h}/`}` }), res.end();
  }
  if (host === 'www.instagram.com' && url.pathname === '/mock/typed') return world.typed.push(url.searchParams.get('h')), res.end();
  if (host === 'www.instagram.com' && url.pathname === '/mock/send') {
    let body = '';
    for await (const c of req) body += c;
    const { h, text } = JSON.parse(body);
    if (world.closed.has(h)) return json({ empty: true, later: "<div>This account can't receive your message because they don't allow new message requests from everyone.</div>" });
    if (world.shows === 'failed') return json({ empty: true, later: `${row({ text })}<div><svg aria-label="Failed to send"></svg></div>` });
    if (world.shows === 'limit') return json({ empty: true, dialog: '<div role="dialog">Try Again Later. We limit how often you can do certain things on Instagram to protect our community.</div>' });
    if (world.shows === 'lost') return json({});
    (chats[h] ||= []).push({ mine: true, text });
    world.sent.push({ by: who(), to: h, at: Date.now() });
    if (world.shows === 'nothing') return json({});
    return json({ empty: true, html: log(h) + (world.allows === 'three' ? '' : '<div>You can send more messages after your invite is accepted.</div>'), lock: world.allows !== 'three' });
  }
  if (host === 'www.instagram.com') return html(instagram(url));
  res.writeHead(404);
  res.end();
}
