// Stand-ins for WhatsApp Web, Google and Meta's API, built the way those pages are built today as far as anyone can
// see from outside. Nothing here talks to a real service.
export const chats = {}; // by number without the plus: [{ mine, text }]
export const world = {
  notOnWhatsapp: new Set(),
  warning: '',
  loggedOut: false,
  ids: false, // a version of the page with message ids
  noPaste: false, // a version of the page that ignores a paste
  shows: '', // what goes wrong once Send is pressed: 'covered' (sent, not drawn), 'nothing' (sent, no sign of it), 'lost' (not sent)
  googleWall: false,
  bingWall: false,
  none: false, // Google says there is nothing, whatever is asked
  odd: false, // Google shows a page nobody has seen before
  trades: false, // the searches bring TRADES in place of BUSINESSES
  pageToken: true, // Meta lets a Page's token look businesses up
  opened: [], // every chat that was opened: { phone, text }
  typed: [], // every number something was typed to
  searches: [],
  checks: [], // searches for the posts of one business
  last: {}, // see posts()
  bingNone: false,
  greets: {},
};

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const show = (n) => n.replace(/^971(\d\d)(\d{3})(\d{4})$/, '+971 $1 $2 $3');
const bubble = (m) => `<div ${world.ids ? `data-id="${m.mine}_971@c.us_1"` : `class="message-${m.mine ? 'out' : 'in'}"`}><div class="copyable-text"><span class="selectable-text">${esc(m.text)}</span></div><span>10:30</span></div>`;
const chatRow = ([n, list]) => {
  const m = list.at(-1);
  return `<div role="row"><span title="${show(n)}">${show(n)}</span><div>10:30</div><div>${m.mine ? '<span data-icon="status-dblcheck"></span>' : ''}<span title="${esc(m.text)}">${esc(m.text)}</span></div></div>`;
};

const rows = () => Object.entries(chats).filter(([, l]) => l.length).map(chatRow).join('');

function whatsapp(url) {
  if (world.loggedOut) return '<h1>Steps to log in</h1><p>Scan the QR code with your phone</p><canvas></canvas>';
  const phone = url.pathname === '/send' ? url.searchParams.get('phone') : '';
  const text = url.searchParams.get('text') || '';
  if (phone) world.opened.push({ phone, text });
  // Like the real page, the chat list is live.
  const list = `<div id="side"><div id="pane-side">${rows()}</div></div><script>
    setInterval(async () => (document.querySelector('#pane-side').innerHTML = await (await fetch('/mock/list')).text()), 300);
  </script>`;
  if (!phone) return list;
  if (world.notOnWhatsapp.has(phone)) return `${list}<div role="dialog"><div>The number ${show(phone)} isn't on WhatsApp.</div><button onclick="this.parentNode.remove()"><span>OK</span></button></div>`;
  const warning = world.warning ? `<div role="dialog">${esc(world.warning)}</div>` : '';
  return `${list}<div id="wait" role="dialog">Starting chat <button>Cancel</button></div>${warning}<div id="app"></div>
  <script>
    history.replaceState(null, '', '/');
    setTimeout(() => {
      document.querySelector('#wait').remove();
      document.querySelector('#app').innerHTML = '<div id="main"><header>${show(phone)}</header><div id="log"></div><footer><div contenteditable="true" role="textbox"></div><button></button></footer></div>';
      const box = document.querySelector('footer [contenteditable]');
      const button = document.querySelector('footer button');
      // The button is a microphone until there is something to send.
      const fill = (t) => {
        box.innerText = t;
        button.innerHTML = t ? '<span data-icon="wds-ic-send-filled"></span>' : '<span data-icon="mic"></span>';
        if (t) fetch('/mock/typed?phone=${phone}');
      };
      fill(${JSON.stringify(text)});
      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const t = e.clipboardData.getData('text/plain');
        const all = String(getSelection()).trim() === box.innerText.trim();
        if (!${world.noPaste}) setTimeout(() => fill(all ? t : box.innerText + t), 50);
      });
      setTimeout(() => (document.querySelector('#log').innerHTML = ${JSON.stringify((chats[phone] || []).map(bubble).join(''))}), 300);
      button.onclick = async () => {
        const text = box.innerText;
        if (!text) return;
        const { html, empty } = await (await fetch('/mock/send', { method: 'POST', body: JSON.stringify({ phone: '${phone}', text }) })).json();
        if (empty) fill('');
        if (html) document.querySelector('#log').innerHTML = html;
      };
    }, 500);
  </script>`;
}

const BUSINESSES = [
  ['glow.ae', '✨ Glow Salon | Best in Dubai (@glow.ae) • Instagram photos and videos', '1,204 followers. Ladies salon in Dubai. Book on WhatsApp +971 50 111 1111'],
  ['fitlab.dxb', 'Fit Lab (@fitlab.dxb) • Instagram photos and videos', 'Gym in Dubai. wa.me/971501111112'],
  ['quiet.cafe', 'Quiet Cafe (@quiet.cafe) • Instagram photos and videos', 'Coffee. 050 111 1113'],
  ['lotus.spa', 'Lotus Spa (@lotus.spa) • Instagram photos and videos', 'WhatsApp 050 111 1114'],
  ['office.ae', 'Office Interiors (@office.ae) • Instagram photos and videos', 'Interior design. Call 04 111 1116 or 800 1116'],
  ['tiny.gym', 'Tiny Gym (@tiny.gym) • Instagram photos and videos', '90 Followers, 12 Following, 4 Posts. WhatsApp 050 111 1117'],
  ['nonumber', 'Bloom Flowers (@nonumber) • Instagram photos and videos', 'Flowers in Dubai. DM to order'],
];
const TRADES = [
  ['blue.pools', 'Blue Pools (@blue.pools) • Instagram photos and videos', 'Swimming pools in Dubai. WhatsApp 𝟎𝟓𝟎 𝟐𝟐𝟐 𝟎𝟎𝟎𝟏'],
  ['p/AbC1', 'Before and after of a garden in Mirdif', 'Instagram · green.gardens.ae\n120+ likes · 3 weeks ago\nLandscaping by us. Call 050 222 0002'],
  ['stone.house/reel/x9', 'Stone House on Instagram: "Marble works"', 'Marble. +971 50 222 0003'],
  ['ranches.homes', 'Sara Homes (@ranches.homes) • Instagram photos and videos', 'Villa with pool for sale. 050 222 0004'],
  ['some.person', 'Sara (@some.person) • Instagram photos and videos', 'Mum in Dubai. 050 222 0005'],
];
/** What a search for one business finds: its page, and its posts of late. In world.last by name: what is shown with the
    newest post, or null for no posts. Google leaves out what is older by itself when asked to. */
function posts(q, bing) {
  const [, h, after] = q.match(/^site:instagram\.com ([\w.]+)( after:\d{4}-\d\d-\d\d)?$/);
  world.checks.push(`${bing ? 'bing ' : ''}${h}${after || ''}`);
  const shown = h in world.last ? world.last[h] : '3 days ago';
  const list = [[`${h}/`, `${h} (@${h}) • Instagram photos and videos`, 'Their page'], ['p/other1', 'A villa', 'Instagram · somebody.else\n12 likes · 1 day ago\nNot theirs']];
  if (shown !== null) list.push([`${h}/p/Xy1`, 'Our latest work', `Instagram · ${h}\n40+ likes${shown && ` · ${shown}`}\nFinished this week`]);
  return after && shown === null ? null : list;
}
const CHECK = /^site:instagram\.com [\w.]+( after:\S+)?$/;
/** Bing sends its links through a page of its own, with the real address in base64. */
function bing(url) {
  const q = url.searchParams.get('q');
  const check = CHECK.test(q);
  if (!check) world.searches.push('bing ' + q);
  if (world.bingWall) return '<div id="b_captcha"></div><p>One last step</p>';
  if (world.bingNone) return '<ol id="b_results"><li class="b_no">There are no results</li></ol>';
  return `<ol id="b_results">${(check ? posts(q, true) : TRADES).map(([h, title, text]) => `<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&&p=1&u=a1${Buffer.from(`https://www.instagram.com/${h}/`).toString('base64url')}&ntb=1">${esc(title)}</a></h2><div class="b_caption"><p>${esc(text).replaceAll('\n', '<br>')}</p></div></li>`).join('')}</ol>`;
}
function google(url) {
  const q = url.searchParams.get('q');
  const check = CHECK.test(q);
  if (!check) world.searches.push(q);
  if (world.odd) return '<p>Something new is on its way</p>';
  if (world.googleWall) return '<form id="captcha-form"></form><p>Our systems have detected unusual traffic from your computer network.</p>';
  if (world.none) return '<div id="search">Your search did not match any documents.</div>';
  if (check) return found(posts(q)) || '<div id="search">Your search did not match any documents.</div>';
  if (world.trades) return found(TRADES);
  if (world.searches.length > 1) return found([['old.page', 'Old Page (@old.page) • Instagram photos and videos', 'Nothing about what was asked']]);
  return found(BUSINESSES);
}
function found(list) {
  return list && `<div id="search">${list.map(([h, title, text]) => `<div class="MjjYud"><a href="https://www.instagram.com/${h}/"><h3>${esc(title)}</h3></a><div>${esc(text).replaceAll('\n', '<br>')}</div></div>`).join('')}</div>`;
}

const API = {
  me: { biography: 'x', media: { data: [{ timestamp: new Date().toISOString() }] } },
  'glow.ae': { biography: 'Salon', website: 'https://linktr.ee/glow', media_count: 30, media: { data: [{ timestamp: new Date().toISOString() }] } },
  nonumber: { biography: 'Flowers 04 111 1115 / 050 111 1115', website: 'https://bloom.example', media_count: 64, media: { data: [{ timestamp: new Date().toISOString() }] } },
  'fitlab.dxb': { biography: 'Gym', media_count: 12, media: { data: [{ timestamp: new Date().toISOString() }] } },
  'quiet.cafe': { biography: '050 111 1113', media: { data: [{ timestamp: '2024-01-01T10:00:00+0000' }] } },
};
function graph(url) {
  if (!url.pathname.endsWith('/oauth/access_token') && !['good-token', 'page-token'].includes(url.searchParams.get('access_token'))) return { error: { message: 'Invalid OAuth access token', code: 190 } };
  if (url.pathname.endsWith('/oauth/access_token')) return { access_token: 'good-token', expires_in: 5184000 };
  if (url.pathname.endsWith('/me/accounts')) return { data: [{}, { access_token: 'page-token', instagram_business_account: { id: '1784', username: 'me' } }] };
  if (!world.pageToken && url.searchParams.get('access_token') === 'page-token') return { error: { message: 'Unsupported get request', code: 100 } };
  const handle = (url.searchParams.get('fields').match(/username\(([^)]+)\)/) || [])[1];
  return API[handle] ? { business_discovery: API[handle] } : { error: { message: 'Invalid user id', code: 110 } };
}

export async function handler(req, res) {
  const host = (req.headers.host || '').split(':')[0];
  const url = new URL(req.url, `https://${host}`);
  const json = (v) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)));
  const html = (v) => (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }), res.end(`<!doctype html><body>${v}`));
  if (host === 'graph.facebook.com') return json(graph(url));
  if (host === 'www.google.com' && url.pathname === '/search') return html(google(url));
  if (host === 'www.bing.com' && url.pathname === '/search') return html(bing(url));
  if (host === 'web.whatsapp.com' && url.pathname === '/mock/send') {
    let body = '';
    for await (const c of req) body += c;
    const { phone, text } = JSON.parse(body);
    if (world.shows === 'lost') return json({});
    const list = (chats[phone] ||= []);
    list.push({ mine: true, text });
    if (world.shows === 'nothing') return json({});
    if (world.shows === 'covered') return json({ empty: true });
    if (world.greets[phone] && list.length === 1) list.push({ mine: false, text: world.greets[phone] });
    return json({ empty: true, html: list.map(bubble).join('') });
  }
  if (host === 'web.whatsapp.com' && url.pathname === '/mock/typed') return world.typed.push(url.searchParams.get('phone')), res.end();
  if (host === 'web.whatsapp.com' && url.pathname === '/mock/list') return res.end(rows());
  if (host === 'web.whatsapp.com') return html(whatsapp(url));
  res.writeHead(404);
  res.end();
}
