/* Lead Hunter: Google Maps results reader (content script on google.com/maps).
   In Lead Hunter's own search tab it scrolls the results list to the end and reads each business: name, rating,
   reviews, category, address, phone, website, and Google's own "Recently opened" or "Opening soon" label when the
   listing carries one. On your own Maps tabs it shows the panel instead (see startPanel). */
(() => {
  if (window.__leadHunterMaps) return;
  window.__leadHunterMaps = true;
  const LH = globalThis.LH;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const send = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res));
      } catch {
        resolve(null);
      }
    });

  /** Stable id from a place link. The "0x…:0x…" data id is always there; ChIJ… only sometimes.
      Read the raw href: some are "/maps/place/../data=…" and the URL parser drops the /place/ part. */
  function placeIdFrom(href) {
    const s = decodeURIComponent(href || '');
    const fid = s.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (fid) return fid[1].toLowerCase();
    const chij = s.match(/!19s(ChI[\w-]+)/);
    if (chij) return chij[1];
    const cid = s.match(/[?&]cid=(\d+)/);
    return cid ? `cid:${cid[1]}` : '';
  }
  const cidUrl = (dataId) => {
    try {
      return /^0x[0-9a-f]+:0x[0-9a-f]+$/.test(dataId) ? `https://www.google.com/maps?cid=${BigInt('0x' + dataId.split(':0x')[1])}` : '';
    } catch {
      return '';
    }
  };

  /* Network layer: places from Maps' own search responses, keyed by data id. */
  const net = new Map();
  function readNet(text) {
    let data;
    try {
      const outer = JSON.parse(String(text).replace('/*""*/', ''));
      data = JSON.parse(String(outer.d || '').replace(/^\)\]\}'\n?/, ''));
    } catch {
      try {
        data = JSON.parse(String(text).replace(/^\)\]\}'\n?/, ''));
      } catch {
        return;
      }
    }
    // Walk instead of trusting the root path (it moved from [0][1] to [64] in 2025).
    const stack = [data];
    let steps = 0;
    while (stack.length && steps++ < 400000) {
      const a = stack.pop();
      if (!Array.isArray(a)) continue;
      if (typeof a[11] === 'string' && typeof a[10] === 'string' && /^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(a[10]) && (Array.isArray(a[178]) || Array.isArray(a[7]) || Array.isArray(a[4]))) {
        const at = (x, ...p) => p.reduce((v, k) => (Array.isArray(v) ? v[k] : undefined), x);
        // Google's label is somewhere in the record as its own short string ("Recently opened"). Where moves, so look.
        let open = null;
        const inside = [a];
        for (let n = 0; inside.length && n < 6000 && !open; n++) {
          const v = inside.pop();
          if (typeof v === 'string') open = v.length < 41 ? LH.openingLabel(v) : null;
          else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string' || Array.isArray(x)) inside.push(x);
        }
        net.set(a[10].toLowerCase(), {
          open,
          name: a[11],
          website: typeof at(a, 7, 0) === 'string' ? at(a, 7, 0) : '',
          phone: typeof at(a, 178, 0, 0) === 'string' ? at(a, 178, 0, 0) : '',
          rating: typeof at(a, 4, 7) === 'number' ? at(a, 4, 7) : null,
          reviews: typeof at(a, 4, 8) === 'number' ? at(a, 4, 8) : 0,
          category: Array.isArray(a[13]) && typeof a[13][0] === 'string' ? a[13][0] : '',
          address: typeof a[39] === 'string' ? a[39] : '',
          placeId: typeof a[78] === 'string' ? a[78] : '',
        });
        continue;
      }
      for (const v of a) if (Array.isArray(v)) stack.push(v);
    }
  }
  window.addEventListener('message', (e) => {
    if (e.source === window && e.data && e.data.__leadHunterMaps === 1) readNet(e.data.text);
  });

  function readCard(a) {
    const card = a.closest('div.Nv2PK, [role="article"]') || a.parentElement;
    if (!card) return null;
    const name = (a.getAttribute('aria-label') || card.getAttribute('aria-label') || (card.querySelector('.qBF1Pd') || {}).textContent || '').trim();
    if (!name) return null;
    const text = card.innerText || '';
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    let rating = null;
    let reviews = 0;
    const stars = card.querySelector('[role="img"][aria-label*="star" i]');
    const starLabel = stars ? stars.getAttribute('aria-label') : '';
    const m1 = starLabel.match(/([\d.]+)\s*stars?\s*([\d,.]+)?/i);
    const rEl = card.querySelector('span.MW4etd');
    const nEl = card.querySelector('span.UY7F9');
    const m2 = rEl ? [null, rEl.textContent, nEl ? nEl.textContent : '0'] : text.match(/(\d[.,]\d)\s*\(([\d,.]+)\)/);
    if (m1) {
      rating = Number(m1[1]);
      reviews = Number(String(m1[2] || '').replace(/\D/g, '')) || 0;
    }
    if (m2) {
      rating = rating || Number(m2[1].replace(',', '.'));
      reviews = reviews || Number(m2[2].replace(/\D/g, '')) || 0;
    }
    // Lines after the rating look like "Beauty salon · · Al Wasl Rd" and "Open · Closes 9 pm · 04 123 4567".
    const info = lines.filter((l) => l.includes('·'));
    const parts = (info[0] || '').split('·').map((x) => x.trim()).filter((x) => x && !/^[\W\d]+$/.test(x));
    const category = parts[0] && !LH.looksLikeHours(parts[0]) ? parts[0] : '';
    // The last part that is not opening hours ("Interior designer · Opens 10 AM" has no address).
    const address = parts.length > 1 ? parts.slice(1).reverse().find((x) => !LH.looksLikeHours(x)) || '' : '';
    const site = card.querySelector('a[data-value="Website"], a[aria-label^="Visit"], a.lcr4fd, div.Rwjeuc a[href]');
    const dataId = placeIdFrom(a.getAttribute('href'));
    const n = net.get(dataId) || {};
    const webRaw = n.website || (site ? site.href : '');
    let web = '';
    try {
      const u = new URL(webRaw);
      web = /google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') || '' : webRaw;
    } catch {}
    const phoneText = n.phone || (card.querySelector('span.UsdlK') || {}).textContent || '';
    const phones = [...LH.phonesInText(phoneText, 'AE'), ...LH.phonesInText(lines.join(' · '), 'AE')];
    if (!phones.length && phoneText) {
      const p = LH.normalizePhone(phoneText, 'AE');
      if (p) phones.push(p);
    }
    // "Recently opened", "Opened 3 weeks ago", "Opening soon": on the card as its own line or part of one.
    const open = LH.openingLabelIn(lines) || n.open || null;
    return {
      name: n.name || name,
      category: n.category || category,
      website: web ? LH.cleanUrl(web) || web : '',
      phones: [...new Set(phones)].slice(0, 2),
      maps: { placeId: dataId, gPlaceId: n.placeId || '', rating: n.rating ?? rating, reviews: n.reviews || reviews, address: n.address || address, mapsUrl: cidUrl(dataId) || a.href.split('?')[0], ...(open ? { open } : {}) },
    };
  }

  async function collect() {
    const t0 = Date.now();
    let feed = null;
    while (!feed && Date.now() - t0 < 20000) {
      if (/consent\.google|\/sorry\/|recaptcha/.test(location.href) || document.querySelector('form[action*="consent"], iframe[src*="recaptcha"], #captcha-form') || /unusual traffic|not a robot/i.test((document.body && document.body.innerText) || '')) return { blocked: true, items: [] };
      feed = document.querySelector('[role="feed"]');
      // A query that matches one exact place opens it directly instead of a list.
      if (!feed && /\/maps\/place\//.test(location.pathname) && document.querySelector('h1')) {
        const h1 = document.querySelector('h1');
        const phoneBtn = document.querySelector('[data-item-id^="phone:tel:"]');
        const web = document.querySelector('a[data-item-id="authority"]');
        const addr = document.querySelector('[data-item-id="address"]');
        const stars = document.querySelector('[role="img"][aria-label*="star" i]');
        const m = stars && (stars.getAttribute('aria-label') || '').match(/([\d.]+)/);
        const rev = document.body.innerText.match(/([\d,]+)\s+reviews?/i);
        const main = document.querySelector('[role="main"]') || document.body;
        const open = LH.openingLabelIn(String(main.innerText || '').split('\n').slice(0, 60));
        return {
          items: [
            {
              name: h1.textContent.trim(),
              category: (document.querySelector('button[jsaction*="category"]') || {}).textContent || '',
              website: web ? web.href : '',
              phones: phoneBtn ? [LH.normalizePhone(phoneBtn.getAttribute('data-item-id').replace('phone:tel:', ''), 'AE')].filter(Boolean) : [],
              maps: { placeId: placeIdFrom(location.href), rating: m ? Number(m[1]) : null, reviews: rev ? Number(rev[1].replace(/\D/g, '')) : 0, address: addr ? addr.textContent.trim() : '', mapsUrl: location.href.split('?')[0], ...(open ? { open } : {}) },
            },
          ],
        };
      }
      await sleep(500);
    }
    if (!feed) return { items: [], error: 'no results list' };
    let idle = 0;
    let last = 0;
    const links = () => {
      const a = feed.querySelectorAll('a.hfpxzc');
      return a.length ? a : feed.querySelectorAll('a[href*="/maps/place/"]');
    };
    for (let i = 0; i < 40 && idle < 4; i++) {
      feed.scrollTop = feed.scrollHeight;
      await sleep(1500 + Math.random() * 1000);
      const n = links().length;
      idle = n > last ? 0 : idle + 1;
      last = n;
      if (document.querySelector('span.HlvSq') || /you.ve reached the end of the list/i.test(feed.innerText || '') || n >= 120) break;
    }
    await sleep(800); // let the last network page land
    const seen = new Set();
    const items = [];
    for (const a of links()) {
      const item = readCard(a);
      if (!item || seen.has(item.maps.placeId || item.name)) continue;
      seen.add(item.maps.placeId || item.name);
      if (!item.maps.placeId) item.maps.placeId = `name:${item.name.toLowerCase()}`;
      items.push(item);
    }
    return { items };
  }

  /* ------------------------------------------------ The panel on your own Google Maps tabs
     You search Maps yourself ("interior designers in Business Bay"), move the map where you want, and the panel says
     who on that list is worth saving: no website, just opened, only Instagram or Facebook, already in Lead Hunter, or
     not what you hunt. One click saves them (or "Save as I scroll" does it as you go). "Scan this map" runs every
     search term of that kind inside the map you see, in Lead Hunter's own tab. It only reads this page: it never
     clicks Google's buttons, and a check or captcha from Google stops it until you sort it out yourself. */
  const BLOCKED = () => /\/sorry\/|recaptcha/.test(location.href) || !!document.querySelector('iframe[src*="recaptcha"], #captcha-form') || /unusual traffic|not a robot/i.test((document.body && document.body.innerText.slice(0, 4000)) || '');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const queryOf = () => {
    const m = location.pathname.match(/\/maps\/search\/([^/@]+)/);
    try {
      return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')).trim() : '';
    } catch {
      return '';
    }
  };

  async function startPanel() {
    const cfg = await send({ type: 'maps:panel' });
    if (!cfg || cfg.off || cfg.error) return;
    while (!document.body) await sleep(200);
    const st = { mode: cfg.mode, niche: cfg.niche, open: cfg.open, autoSave: cfg.autoSave, picked: '', query: '', items: new Map(), known: new Set(), asked: new Set(), sending: false, blocked: false, msg: '', saved: 0, reading: false };
    const presetOf = () => cfg.presets.find((p) => p.name === st.niche) || null;

    const host = document.createElement('div');
    host.setAttribute('data-lead-hunter', 'panel');
    host.style.cssText = 'position:fixed;top:76px;right:16px;z-index:2147483000;';
    const root = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);

    /** What this listing is for you: { save, tags: [[text, tone]] }. tone: good, info, mute. */
    function judge(item) {
      const p = presetOf();
      const tags = [];
      if (st.known.has(item.maps.placeId)) return { save: false, known: true, tags: [['In Lead Hunter', 'mute']] };
      if (p && cfg.relatedOnly && item.category) {
        const r = LH.related(item.category, p, cfg.related[p.name]);
        if (!r.ok) return { save: false, unrelated: true, tags: [[`Not ${p.name}`, 'mute']] };
      }
      const reviews = item.maps.reviews || 0;
      const open = item.maps.open;
      if (p && reviews > p.maxReviews) return { save: false, size: true, tags: [['Too big', 'mute']] };
      if (p && reviews < p.minReviews && !open) return { save: false, size: true, tags: [['Too few reviews', 'mute']] };
      if (p && LH.excludeHit(p, item.name, item.category)) return { save: false, size: true, tags: [['Left out', 'mute']] };
      const kind = item.website ? LH.linkKind(item.website) : null;
      if (open) tags.push([/soon/i.test(open) ? 'Opening soon' : 'Just opened', 'good']);
      if (!item.website) tags.push(['No website', 'good']);
      else if (kind && kind !== 'website') tags.push([kind === 'instagram' ? 'Instagram only' : kind === 'facebook' ? 'Facebook only' : 'No real website', 'good']);
      else tags.push(['Website: checked once saved', 'info']);
      if (reviews >= 5 && reviews <= 200) tags.push([`${reviews} reviews`, 'info']);
      return { save: true, hot: tags.some((t) => t[1] === 'good'), tags };
    }

    function readList() {
      const feed = document.querySelector('[role="feed"]');
      if (!feed) return null;
      let links = feed.querySelectorAll('a.hfpxzc');
      if (!links.length) links = feed.querySelectorAll('a[href*="/maps/place/"]');
      const fresh = [];
      for (const a of links) {
        const item = readCard(a);
        if (!item) continue;
        if (!item.maps.placeId) item.maps.placeId = `name:${item.name.toLowerCase()}`;
        if (!st.items.has(item.maps.placeId)) fresh.push(item.maps.placeId);
        st.items.set(item.maps.placeId, { ...item, el: a.closest('div.Nv2PK, [role="article"]') });
      }
      return { feed, fresh };
    }

    const TONE = { good: 'background:#e6f4ea;color:#137333', info: 'background:#e8f0fe;color:#1a57c9', mute: 'background:#f1f3f4;color:#5f6368' };
    function badges() {
      for (const item of st.items.values()) {
        if (!item.el || !item.el.isConnected) continue;
        const j = judge(item);
        let b = item.el.querySelector(':scope > [data-lh-badge]');
        if (!b) {
          b = document.createElement('div');
          b.setAttribute('data-lh-badge', '');
          b.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;padding:0 24px 8px;font:500 11px/16px Roboto,Arial,sans-serif;pointer-events:none';
          item.el.appendChild(b);
        }
        const html = j.tags.map(([t, tone]) => `<span style="${TONE[tone]};border-radius:8px;padding:0 6px">${esc(t)}</span>`).join('');
        if (b.innerHTML !== html) b.innerHTML = html;
      }
    }

    async function checkKnown(ids) {
      const ask = ids.filter((id) => !st.asked.has(id));
      if (!ask.length) return;
      ask.forEach((id) => st.asked.add(id));
      const res = await send({ type: 'maps:known', placeIds: ask });
      for (const id of (res && res.known) || []) st.known.add(id);
    }

    async function save(list, auto = false) {
      if (st.sending || !list.length) return;
      if (!presetOf()) {
        st.msg = 'Pick the kind of business you are hunting first.';
        return render();
      }
      st.sending = true;
      const items = list.map(({ el, ...x }) => x);
      const res = await send({ type: 'maps:capture', items, niche: st.niche, mode: st.mode, query: st.query });
      st.sending = false;
      if (!res || res.error) {
        st.msg = (res && res.error) || 'Lead Hunter did not answer. Reload this tab.';
        st.autoSave = false; // never retry on its own every second
      }
      else {
        for (const x of items) st.known.add(x.maps.placeId);
        st.saved += res.added;
        const left = [res.contacted && `${res.contacted} you contacted before`, res.unrelated && `${res.unrelated} not ${st.niche}`].filter(Boolean).join(', ');
        st.msg = `${auto ? 'Saved as you scroll' : 'Saved'}: ${res.added} new${left ? ` (left out ${left})` : ''}. Lead Hunter now checks their websites and finds their ${st.mode === 'contact' ? 'WhatsApp numbers' : 'emails'}.`;
      }
      render();
    }

    async function readWhole() {
      const feed = document.querySelector('[role="feed"]');
      if (!feed || st.reading) return;
      st.reading = true;
      render();
      let last = 0;
      let idle = 0;
      for (let i = 0; i < 40 && idle < 4 && !st.blocked; i++) {
        feed.scrollTop = feed.scrollHeight;
        await sleep(1500 + Math.random() * 1000);
        if (BLOCKED()) break;
        const n = feed.querySelectorAll('a.hfpxzc, a[href*="/maps/place/"]').length;
        idle = n > last ? 0 : idle + 1;
        last = n;
        if (document.querySelector('span.HlvSq') || /you.ve reached the end of the list/i.test(feed.innerText || '') || n >= 120) break;
      }
      st.reading = false;
      await tick();
    }

    async function scanMap() {
      const vp = LH.mapsViewport(location.href);
      if (!vp) return ((st.msg = 'Move or zoom the map a little first, so Lead Hunter knows where it is.'), render());
      if (!presetOf()) return ((st.msg = 'Pick the kind of business you are hunting first.'), render());
      const t = st.query ? LH.parseTarget(st.query, cfg.presets, cfg.areas) : null;
      const res = await send({ type: 'finder:start', config: { niche: st.niche, mode: st.mode, viewport: vp, areaLabel: (t && t.where) || '', cap: 25, sources: ['maps'] } });
      st.msg = !res || res.error ? (res && res.error) || 'Lead Hunter did not answer.' : `Scanning this map for ${st.niche} in Lead Hunter's own tab (up to ${(res.finder && res.finder.mapsQ && res.finder.mapsQ.length) || 25} searches). Follow it in Lead Hunter.`;
      render();
    }

    let shown = '';
    function render() {
      const p = presetOf();
      const all = [...st.items.values()];
      const js = all.map((x) => [x, judge(x)]);
      const toSave = js.filter(([, j]) => j.save).map(([x]) => x);
      const count = (f) => js.filter(([, j]) => f(j)).length;
      const tagCount = (t) => js.filter(([, j]) => j.save && j.tags.some((x) => x[0] === t)).length;
      const unrelated = {};
      for (const [x, j] of js) if (j.unrelated) unrelated[x.category] = (unrelated[x.category] || 0) + 1;
      const feed = !!document.querySelector('[role="feed"]');
      const css = `
        :host{all:initial}
        .box{width:300px;background:#fff;color:#202124;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.25);font:13px/1.4 Roboto,Arial,sans-serif;overflow:hidden}
        .top{display:flex;align-items:center;gap:8px;padding:10px 12px;background:#0b57d0;color:#fff;cursor:pointer}
        .top b{flex:1;font-size:14px}
        .in{padding:10px 12px;display:grid;gap:8px}
        select,button{font:inherit}
        select{width:100%;padding:5px;border:1px solid #dadce0;border-radius:6px;background:#fff}
        .seg{display:flex;border:1px solid #dadce0;border-radius:6px;overflow:hidden}
        .seg button{flex:1;border:0;background:#fff;padding:5px;cursor:pointer}
        .seg button.on{background:#d3e3fd;font-weight:600}
        .row{display:flex;gap:6px}
        .btn{flex:1;border:0;border-radius:6px;padding:8px;cursor:pointer;background:#0b57d0;color:#fff;font-weight:600}
        .btn.alt{background:#e8f0fe;color:#0b57d0}
        .btn:disabled{opacity:.5;cursor:default}
        .big{font-size:22px;font-weight:700;color:#137333}
        .muted{color:#5f6368;font-size:12px}
        .warn{background:#fce8e6;color:#a50e0e;border-radius:6px;padding:8px}
        .note{background:#f1f3f4;border-radius:6px;padding:8px;font-size:12px}
        .cat{display:flex;align-items:center;gap:6px;font-size:12px}
        .cat span{flex:1}
        .cat button{border:1px solid #dadce0;background:#fff;border-radius:6px;padding:2px 6px;cursor:pointer;font-size:11px}
        label{display:flex;gap:6px;align-items:center;font-size:12px}`;
      let html;
      if (!st.open) {
        html = `<style>${css}</style><div class="box"><div class="top" data-a="open"><b>Lead Hunter</b><span>${toSave.length ? `${toSave.length} to save` : ''} ▾</span></div></div>`;
      } else {
        const opts = cfg.presets.map((x) => `<option ${x.name === st.niche ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
        const why = [['No website', tagCount('No website')], ['just opened', tagCount('Just opened') + tagCount('Opening soon')], ['only Instagram or Facebook', tagCount('Instagram only') + tagCount('Facebook only') + tagCount('No real website')]].filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(' · ');
        html = `<style>${css}</style><div class="box">
          <div class="top" data-a="close"><b>Lead Hunter</b><span>▴</span></div>
          <div class="in">
            ${st.blocked ? `<div class="warn">Google is showing a check on this tab. Lead Hunter has stopped reading it. Sort it out yourself, then reload the page.</div>` : ''}
            <div class="seg"><button data-mode="email" class="${st.mode === 'email' ? 'on' : ''}">Email leads</button><button data-mode="contact" class="${st.mode === 'contact' ? 'on' : ''}">WhatsApp leads</button></div>
            <select data-a="niche"><option value="">Kind of business you hunt…</option>${opts}</select>
            ${!feed ? `<div class="note">Search Maps for who you want, like <b>interior designers in Business Bay</b>, and move the map where you want them. The list on the left is read as you scroll.</div>` : `
            <div><span class="big">${toSave.length}</span> to save <span class="muted">of ${all.length} on this list</span></div>
            ${why ? `<div class="muted">${esc(why)}</div>` : ''}
            <div class="muted">${[count((j) => j.known) && `${count((j) => j.known)} already in Lead Hunter`, count((j) => j.size) && `${count((j) => j.size)} too big, too small or left out`].filter(Boolean).join(' · ')}</div>
            ${Object.keys(unrelated).length && p ? `<div class="muted">Not ${esc(p.name)}, so left out:</div>${Object.entries(unrelated).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, n]) => `<div class="cat"><span>${esc(c)} (${n})</span><button data-allow="${esc(c)}">It is ${esc(p.name)}</button></div>`).join('')}` : ''}
            <div class="row"><button class="btn" data-a="save" ${!toSave.length || st.sending || !p ? 'disabled' : ''}>Save ${toSave.length || ''}</button><button class="btn alt" data-a="read" ${st.reading ? 'disabled' : ''}>${st.reading ? 'Reading…' : 'Read the whole list'}</button></div>
            <label><input type="checkbox" data-a="auto" ${st.autoSave ? 'checked' : ''}> Save as I scroll</label>`}
            <button class="btn alt" data-a="scan" ${!p ? 'disabled' : ''}>Scan this map${p ? ` for ${esc(p.name)}` : ''}</button>
            <div class="muted">Scan runs every ${p ? esc(p.name) : ''} search term inside the map you see, in Lead Hunter's own tab.</div>
            ${st.msg ? `<div class="note">${esc(st.msg)}</div>` : ''}
          </div></div>`;
      }
      // Only when something changed: a list you have open (the kind of business) stays open.
      if (html !== shown) root.innerHTML = shown = html;
      badges();
    }

    root.addEventListener('click', async (e) => {
      const t = e.target.closest('[data-a],[data-mode],[data-allow]');
      if (!t) return;
      const a = t.getAttribute('data-a');
      if (a === 'open' || a === 'close') {
        st.open = a === 'open';
        send({ type: 'maps:panel-state', open: st.open });
        render();
      } else if (t.hasAttribute('data-mode')) {
        st.mode = t.getAttribute('data-mode');
        send({ type: 'maps:panel-state', mode: st.mode });
        render();
      } else if (t.hasAttribute('data-allow')) {
        const category = t.getAttribute('data-allow');
        await send({ type: 'related:set', niche: st.niche, category, allow: true });
        const r = (cfg.related[st.niche] = cfg.related[st.niche] || { allow: [], block: [] });
        r.allow = [...(r.allow || []), category.toLowerCase()];
        render();
      } else if (a === 'save') save([...st.items.values()].filter((x) => judge(x).save));
      else if (a === 'read') readWhole();
      else if (a === 'scan') scanMap();
    });
    root.addEventListener('change', (e) => {
      const a = e.target.getAttribute('data-a');
      if (a === 'niche') {
        st.niche = e.target.value;
        st.picked = st.query; // your choice wins for this search
        send({ type: 'maps:panel-state', niche: st.niche });
        render();
      } else if (a === 'auto') {
        st.autoSave = e.target.checked;
        send({ type: 'maps:panel-state', autoSave: st.autoSave });
        tick();
      }
    });

    async function tick() {
      if (st.blocked) return;
      if (BLOCKED()) {
        st.blocked = true;
        send({ type: 'maps:blocked', url: location.href });
        return render();
      }
      const q = queryOf();
      if (q !== st.query) {
        st.query = q;
        st.items.clear();
        st.msg = '';
        // The kind of business from what you searched, unless you picked one for this search.
        const t = q ? LH.parseTarget(q, cfg.presets, cfg.areas) : null;
        if (t && t.preset && st.picked !== q) st.niche = t.preset.name;
      }
      const got = readList();
      if (got && got.fresh.length) await checkKnown(got.fresh);
      render();
      if (st.autoSave && got) {
        const list = [...st.items.values()].filter((x) => judge(x).save);
        if (list.length) await save(list, true);
      }
    }
    render();
    (async () => {
      for (;;) {
        await tick().catch(() => {});
        if (st.blocked) return;
        await sleep(st.open || st.autoSave ? 1500 : 4000);
      }
    })();
  }

  (async () => {
    const res = await send({ type: 'maps:hello' });
    if (!res || !res.search) return startPanel(); // your own Maps tab: the panel
    let out;
    try {
      out = await collect();
    } catch (e) {
      out = { items: [], error: `the results list could not be read (${String((e && e.message) || e).slice(0, 120)})` };
    }
    send({ type: 'maps:results', ...out });
  })();
})();
