// Stand-ins for WhatsApp Web, Google and Meta's API, built the way those pages are built today as far as anyone can
// see from outside. Nothing here talks to a real service.
export const chats = {}; // by number without the plus: [{ mine, text }]
export const world = { notOnWhatsapp: new Set(), warning: '', loggedOut: false, deaf: false, ids: false, googleWall: false, opened: [], searches: [], greets: {} };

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
  if (phone) world.opened.push(phone);
  // Like the real page, the chat list is live.
  const list = `<div id="side"><div id="pane-side">${rows()}</div></div><script>
    setInterval(async () => (document.querySelector('#pane-side').innerHTML = await (await fetch('/mock/list')).text()), 300);
  </script>`;
  if (!phone) return list;
  if (world.notOnWhatsapp.has(phone)) return `${list}<div role="dialog"><p>Phone number shared via url is invalid.</p><button>OK</button></div>`;
  const warning = world.warning ? `<div role="dialog">${esc(world.warning)}</div>` : '';
  return `${list}<div id="wait" role="dialog">Starting chat <button>Cancel</button></div>${warning}<div id="app"></div>
  <script>
    history.replaceState(null, '', '/');
    setTimeout(() => {
      document.querySelector('#wait').remove();
      document.querySelector('#app').innerHTML = '<div id="main"><header>${show(phone)}</header><div id="log"></div><footer><div contenteditable="true" role="textbox"></div><button aria-label="Send"><span data-icon="wds-ic-send-filled"></span></button></footer></div>';
      const box = document.querySelector('footer [contenteditable]');
      box.innerText = ${JSON.stringify(text)};
      setTimeout(() => (document.querySelector('#log').innerHTML = ${JSON.stringify((chats[phone] || []).map(bubble).join(''))}), 300);
      document.querySelector('footer button').onclick = async () => {
        const text = box.innerText;
        const { html } = await (await fetch('/mock/send', { method: 'POST', body: JSON.stringify({ phone: '${phone}', text }) })).json();
        if (!html) return;
        box.innerText = '';
        document.querySelector('#log').innerHTML = html;
      };
    }, 500);
  </script>`;
}

const BUSINESSES = [
  ['glow.ae', '✨ Glow Salon | Best in Dubai (@glow.ae) • Instagram photos and videos', '1,204 followers. Ladies salon in Dubai. Book on WhatsApp +971 50 111 1111'],
  ['fitlab.dxb', 'Fit Lab (@fitlab.dxb) • Instagram photos and videos', 'Gym in Dubai. wa.me/971501111112'],
  ['quiet.cafe', 'Quiet Cafe (@quiet.cafe) • Instagram photos and videos', 'Coffee. 050 111 1113'],
  ['lotus.spa', 'Lotus Spa (@lotus.spa) • Instagram photos and videos', 'WhatsApp 050 111 1114'],
  ['nonumber', 'Bloom Flowers (@nonumber) • Instagram photos and videos', 'Flowers in Dubai. DM to order'],
];
function google(url) {
  world.searches.push(url.searchParams.get('q'));
  if (world.googleWall) return '<form id="captcha-form"></form><p>Our systems have detected unusual traffic from your computer network.</p>';
  if (world.searches.length > 1) return '<div id="search">did not match any documents</div>';
  return `<div id="search">${BUSINESSES.map(([h, title, text]) => `<div class="MjjYud"><a href="https://www.instagram.com/${h}/"><h3>${esc(title)}</h3></a><div>${esc(text)}</div></div>`).join('')}</div>`;
}

const API = {
  me: { biography: 'x', media: { data: [{ timestamp: new Date().toISOString() }] } },
  'glow.ae': { biography: 'Salon', website: 'https://linktr.ee/glow', media: { data: [{ timestamp: new Date().toISOString() }] } },
  nonumber: { biography: 'Flowers 050 111 1115', website: 'https://bloom.example', media: { data: [{ timestamp: new Date().toISOString() }] } },
  'quiet.cafe': { biography: '050 111 1113', media: { data: [{ timestamp: '2024-01-01T10:00:00+0000' }] } },
};
function graph(url) {
  if (url.searchParams.get('access_token') !== 'good-token') return { error: { message: 'Invalid OAuth access token', code: 190 } };
  if (url.pathname.endsWith('/me/accounts')) return { data: [{}, { instagram_business_account: { id: '1784', username: 'me' } }] };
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
  if (host === 'web.whatsapp.com' && url.pathname === '/mock/send') {
    let body = '';
    for await (const c of req) body += c;
    const { phone, text } = JSON.parse(body);
    (chats[phone] ||= []).push({ mine: true, text });
    if (world.deaf) return json({}); // it went, but the page never shows it
    if (world.greets[phone]) chats[phone].push({ mine: false, text: world.greets[phone] });
    return json({ html: chats[phone].map(bubble).join('') });
  }
  if (host === 'web.whatsapp.com' && url.pathname === '/mock/list') return res.end(rows());
  if (host === 'web.whatsapp.com') return html(whatsapp(url));
  res.writeHead(404);
  res.end();
}
