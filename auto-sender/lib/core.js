/* Auto Sender: everything that needs no browser. Phone numbers, the searches, the messages, and who is next and
   when. Loaded by the background worker, the page scripts, the dashboard and the tests. */
(() => {
  const AS = (globalThis.AS = {});
  const MIN = 60000;
  const DAY = 24 * 60 * MIN;
  const LISTS = globalThis.AS_LISTS || { kinds: [], areas: [], exclude: [], trade: [] }; // lib/lists.js. The WhatsApp page does without

  /* ------------------------------------------------------------ settings */
  AS.MAX_PER_DAY = 100; // the most the daily limit can be set to
  AS.MAX_SEARCHES = 2000;
  AS.DEFAULTS = {
    perDay: 100, // businesses, not messages: each gets three
    days: [1, 2, 3, 4, 5, 6], // 0 is Sunday
    gapMin: 4, // minutes between two businesses
    gapMax: 9,
    offer: 'ads', // ads, website, or auto (website when their Instagram shows no website, else ads)
    messages: {}, // your own wording: { ads: { main: '...' } }
    find: true,
    searchesPerDay: 500,
    kinds: LISTS.kinds,
    areas: LISTS.areas,
    exclude: LISTS.exclude,
    activeDays: 30, // with Meta's API connected: only businesses that posted in this many days
    minPosts: 30, // and with at least this many posts (also without the API, when the search shows the number)
    igToken: '',
    igAccountId: '',
    igUser: '',
    igUntil: 0, // when Meta's token runs out
  };
  const BOOKING_LINK = 'https://www.rizcoreach.ae/book';
  const AUTO = 'auto';

  /** Saved settings on top of the defaults, with anything out of range put right. */
  AS.settings = (saved) => {
    const s = { ...AS.DEFAULTS, ...(saved || {}) };
    const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : d);
    s.perDay = Math.round(num(s.perDay, 1, AS.MAX_PER_DAY, AS.DEFAULTS.perDay));
    s.gapMin = num(s.gapMin, 0, 240, AS.DEFAULTS.gapMin);
    s.gapMax = Math.max(s.gapMin, num(s.gapMax, 0, 240, AS.DEFAULTS.gapMax));
    if (!Array.isArray(s.days)) s.days = AS.DEFAULTS.days;
    if (!AS.OFFERS[s.offer] && s.offer !== AUTO) s.offer = AS.DEFAULTS.offer;
    s.searchesPerDay = Math.round(num(s.searchesPerDay, 1, AS.MAX_SEARCHES, AS.DEFAULTS.searchesPerDay));
    s.activeDays = Math.round(num(s.activeDays, 1, 365, AS.DEFAULTS.activeDays));
    s.minPosts = Math.round(num(s.minPosts, 0, 10000, AS.DEFAULTS.minPosts));
    for (const k of ['kinds', 'areas', 'exclude']) {
      if (!Array.isArray(s[k])) s[k] = AS.DEFAULTS[k];
      s[k] = [...new Set(s[k].map((x) => String(x).replace(/["\s]+/g, ' ').trim()).filter(Boolean))].slice(0, 3000);
      if (!s[k].length && k !== 'exclude') s[k] = AS.DEFAULTS[k]; // emptied: the built-in list again
    }
    s.messages = { ...(s.messages || {}) };
    return s;
  };

  /* ------------------------------------------------------- phone numbers */
  const latinDigits = (t) => String(t).replace(/[\u0660-\u0669]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[\u06f0-\u06f9]/g, (c) => c.charCodeAt(0) - 0x6f0);

  /** Any way of writing a number, as +9715xxxxxxxx. A number with no country code is a UAE one. '' when it is not a phone number. */
  AS.phone = (raw) => {
    let s = latinDigits(raw || '').replace(/^\s*(tel|whatsapp):/i, '').trim();
    const intl = /^[\s(]*(\+|00)/.test(s);
    let d = s.replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('9710')) d = '971' + d.slice(4); // +971 (0)50...
    if (!intl && !d.startsWith('971')) {
      if (/^0(5\d{8}|[234679]\d{7})$/.test(d)) d = '971' + d.slice(1);
      else if (/^5\d{8}$/.test(d)) d = '971' + d;
      else return '';
    }
    if (d.startsWith('971') && !/^971(5\d{8}|[234679]\d{7})$/.test(d)) return '';
    return d.length >= 8 && d.length <= 15 ? '+' + d : '';
  };

  const NUMBER = /(?:\+|\b00)\d(?:[\s().-]*\d){7,14}|\b971(?:[\s().-]*\d){8,9}(?!\d)|\b0(?:5\d|[234679])(?:[\s.-]*\d){7}(?!\d)/g;
  /** Bold, circled and keycap digits as plain ones, and no invisible marks between them: bios are full of these. */
  const plain = (t) => latinDigits(String(t || '').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe0f\u20e3]/g, ''));
  AS.phonesIn = (text) => [...new Set([...plain(text).matchAll(NUMBER)].map((m) => AS.phone(m[0])).filter(Boolean))];

  /** Only UAE mobiles are ever messaged: no 04, 06 or other office lines, no 800 numbers. */
  AS.isMobile = (p) => /^\+9715\d{8}$/.test(p || '');
  AS.pickPhone = (phones) => phones.find(AS.isMobile) || '';

  AS.showPhone = (p) => String(p || '').replace(/^\+971(5?\d)(\d{3})(\d{4})$/, '+971 $1 $2 $3');

  /** The number in a wa.me or api.whatsapp.com link (also when Instagram has wrapped it). */
  AS.waLinkPhone = (href) => {
    try {
      let u = new URL(href);
      if (/^l\.(instagram|facebook)\.com$/.test(u.hostname) && u.searchParams.get('u')) u = new URL(u.searchParams.get('u'));
      const host = u.hostname.replace(/^www\./, '');
      const n = host === 'wa.me' ? u.pathname.split('/')[1] : /(^|\.)whatsapp\.com$/.test(host) ? u.searchParams.get('phone') : '';
      return n && /^\D*\d/.test(n) ? AS.phone('+' + n.replace(/\D/g, '')) : '';
    } catch {
      return '';
    }
  };

  /* ------------------------------------------------------------ messages
     Three messages, one after the other: hello, the main one, and the question. On the same principles as the cold
     emails (CLAUDE.md): a true first line about them, the pain, the outcome with the risk taken away, one easy next
     step. What they answer is yours: nothing is sent after these three.
       {name}      filled in for each business
       [[ ... ]]   dropped when a {name} inside it is empty */
  AS.PARTS = ['hello', 'main', 'close'];
  AS.PART_LABELS = { hello: '1. Hello', main: '2. The message', close: '3. The question' };
  const HELLO = 'Hello, good {daytime}';
  AS.OFFERS = {
    ads: {
      label: 'Meta ads',
      topic: 'Facebook and Instagram ads',
      messages: {
        hello: HELLO,
        main: "It's Samil from RizcoReach\n\n{opener}\n\nMost agencies just pass on every lead that fills a form and a lot of them aren't serious. Just job seekers or suppliers wasting your time\n\nOur appointment setters personally call or WhatsApp each lead to check they're genuine. You only speak to people ready to book",
        close: "Let me know if you'd like a quick explanation of how it works. A quick no is fine too and I won't message again",
      },
    },
    website: {
      label: 'Website',
      topic: 'websites',
      messages: {
        hello: HELLO,
        main: "It's Samil from RizcoReach\n\n{opener}\n\nMost people look a business up before they get in touch. What they find decides if they call you or someone else\n\nWe build websites that turn those visits into bookings. One fixed price, nothing upfront and you only pay once you're happy with it",
        close: "Let me know if you'd like to see a few we've built. A quick no is fine too and I won't message again",
      },
    },
  };

  AS.template = (settings, offer, key) => {
    const own = ((settings.messages || {})[offer] || {})[key];
    return typeof own === 'string' && own.trim() ? own : AS.OFFERS[offer].messages[key];
  };

  /** The first line: only what we know is true about them. */
  AS.opener = (c) => {
    const where = `Came across ${c.business || 'your business'}${c.instagram ? ' on Instagram' : ''}`;
    if (c.offer === 'website' && c.instagram && c.website === false) return `${where} and noticed there's no website in your bio`;
    return `${where} and had a quick question about ${c.offer === 'website' ? 'your website' : AS.OFFERS.ads.topic}`;
  };

  AS.render = (template, values) => {
    const filled = String(template).replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) => ([...inner.matchAll(/\{(\w+)\}/g)].every((m) => values[m[1]]) ? inner : ''));
    return filled.replace(/\{(\w+)\}/g, (whole, k) => (k in values ? String(values[k]) : whole)).replace(/[ \t]+\n/g, '\n').trim();
  };

  const FILLED = ['greeting', 'first_name', 'business', 'instagram', 'opener', 'topic', 'daytime', 'booking_link'];
  /** The three messages for someone, as they go out at this hour. */
  AS.messagesFor = (c, settings, now = Date.now()) => {
    const hour = new Date(now).getHours();
    const values = {
      greeting: c.firstName || 'there',
      first_name: c.firstName || '',
      business: c.business || 'your business',
      instagram: c.instagram ? '@' + c.instagram : '',
      opener: AS.opener(c),
      topic: AS.OFFERS[c.offer].topic,
      daytime: hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : 'evening',
      booking_link: BOOKING_LINK,
    };
    return AS.PARTS.map((part) => AS.render(AS.template(settings, c.offer, part), values));
  };

  /** What is wrong with a message you wrote, or ''. */
  AS.messageProblem = (text) => {
    const unknown = [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !FILLED.includes(k));
    if (unknown.length) return `{${unknown[0]}} is not something the sender can fill in`;
    if (text && !AS.key(text)) return 'Write a few words too';
    return String(text).length > 1500 ? 'Too long for a WhatsApp message' : '';
  };

  /** A text by its letters and digits only: the same whatever WhatsApp did to spaces, emoji and *bold* marks. */
  AS.key = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  /** Is what WhatsApp shows this message? It cuts long ones short with "Read more". */
  AS.sameStart = (shown, text) => {
    const a = AS.key(shown);
    const b = AS.key(text);
    return !!b && a.startsWith(b.slice(0, 40));
  };

  /* --------------------------------------------------------------- finding
     Google (or Bing, when Google wants to know if you're a robot) is asked for public Instagram business pages that
     show a mobile number. Instagram itself is never opened, so your account has nothing to do with it. */
  AS.ENGINES = {
    google: { name: 'Google', url: (q, page) => `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en&gl=ae${page ? `&start=${page * 10}` : ''}` },
    bing: { name: 'Bing', url: (q, page) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en&cc=AE${page ? `&first=${page * 10 + 1}` : ''}` },
  };
  const PAGES = 3; // of results, for each kind and area
  const DEEPER = 3; // the next page of an area comes after this many more areas
  const PREFIXES = ['050', '055', '052', '056', '054', '058']; // how a UAE mobile starts: pages that show one come up first
  const AGAIN = 14 * DAY; // a search that brought businesses is worth repeating: new ones open every week
  const AGAIN_EMPTY = 60 * DAY;
  const TIRED = 3; // a kind that brought nobody this many times waits until the others have had their turn

  /** Every kind in the first area, then every kind in the next one, with the deeper pages in between. */
  function* searches({ kinds, areas }) {
    const rounds = areas.flatMap((area, a) => Array.from({ length: PAGES }, (_, page) => ({ area, page, order: a + page * DEEPER })));
    for (const { area, page, order } of rounds.sort((x, y) => x.order - y.order || x.page - y.page))
      for (let k = 0; k < kinds.length; k++) yield { key: `${kinds[k]}|${area}|${page}`.toLowerCase(), kind: kinds[k], area, page, prefix: PREFIXES[(k + order) % PREFIXES.length] };
  }

  /** Searches never made come first, then the ones worth repeating, longest ago first. */
  AS.nextSearch = (settings, memory, now) => {
    const tried = {};
    for (const [key, m] of Object.entries(memory)) {
      const t = (tried[key.split('|')[0]] ||= { times: 0, added: 0 });
      t.times++;
      t.added += m.added;
    }
    const tired = new Set(Object.keys(tried).filter((k) => tried[k].times >= TIRED && !tried[k].added));
    let later = null;
    let again = null;
    for (const s of searches(settings)) {
      const m = memory[s.key];
      if (!m) {
        if (!tired.has(s.kind.toLowerCase())) return s;
        later ||= s;
      } else if (now - m.at > (m.added ? AGAIN : AGAIN_EMPTY) && (!again || m.at < memory[again.key].at)) again = s;
    }
    return later || again;
  };

  AS.searchUrl = (s, engine = 'google') => AS.ENGINES[engine].url(`site:instagram.com ${s.kind} ${s.area} whatsapp ${s.prefix}`, s.page);

  const NOT_A_HANDLE = /^(p|reel|reels|stories|explore|direct|accounts|tv|about|legal|developer|web|popular|tags|locations)$/i;

  /** "✨ GLOW Salon | Best in Dubai (@glow.ae) • Instagram photos and videos" as "GLOW Salon". A post's title only
      when it says whose it is ("Glow Salon on Instagram: ..."): the rest is caption. '' when there is no name in it. */
  AS.businessName = (title, isPost = false) => {
    const t = String(title || '').normalize('NFKC');
    if (isPost && !/\(@| on Instagram\b/i.test(t)) return '';
    const raw = /\(@/.test(t) ? t.split(/\(@/)[0] : t.split(/ on Instagram| [•·] | - Instagram/i)[0];
    const name = raw
      .replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f1e6}-\u{1f1ff}™®©\u200e\u200f]/gu, ' ')
      .split(/\s*[|•·~]\s*|\s+[-–—:]\s+/)
      .map((x) => x.replace(/\s+/g, ' ').trim())
      .find((x) => x.length > 1);
    return !name || /^instagram$/i.test(name) || name.length > 45 || /\d[\d\s-]{5,}/.test(name) ? '' : name;
  };

  AS.excluded = (settings, ...texts) => {
    const all = ` ${texts.join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    return settings.exclude.some((w) => all.includes(` ${w.toLowerCase()} `));
  };

  /** "1,234 Followers, 56 Following, 78 Posts" as 78. null when it isn't shown. */
  const postsIn = (text) => {
    const m = String(text || '').match(/(\d[\d,.]*)\s*([km])?\+?\s+posts\b/i);
    return m ? Math.round(Number(m[2] ? m[1].replace(',', '.') : m[1].replace(/[,.]/g, '')) * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1)) : null;
  };

  const words = (t) => String(t).toLowerCase().normalize('NFKC').replace(/\b(fit|smart|fire|air)[\s-]*(out|home|pit|condition)/g, '$1$2').match(/[\p{L}\p{N}]+/gu) || [];
  const SAYS_LITTLE = /^(company|services?|shop|store|dubai|best|luxury|home|with|and|the|for)$/;
  /** Property ads and restaurants talk about villas, pools and kitchens too. */
  const OTHERS = /\bfor (sale|rent)\b|real estate|propert(y|ies) (consultant|advisor|broker|agent)|realtor|brokerage|off[\s-]?plan|\b(menu|cuisine|dine|talabat|deliveroo)\b/i;
  /** Do they do what is searched for: a home improvement trade (lib/lists.js), or a word from a kind you added? */
  AS.fits = (settings, handle, ...texts) => {
    const own = settings.kinds.filter((k) => !LISTS.kinds.includes(k)).flatMap(words).filter((w) => w.length > 2 && !SAYS_LITTLE.test(w));
    const starts = [...LISTS.trade, ...own];
    const joined = handle.toLowerCase().replace(/[._]/g, '');
    const text = texts.join(' ');
    if (OTHERS.test(text)) return false;
    return words(text).some((w) => starts.some((x) => (x.length < 4 ? w === x : w.startsWith(x)))) || starts.some((x) => x.length > 3 && joined.includes(x));
  };

  /** What Google or Bing found, as Instagram businesses, each once. Posts and reels count too when it shows whose they
      are. The phone is '' when no mobile is shown. */
  AS.readResults = (results, settings) => {
    const out = new Map();
    for (const r of results || []) {
      let path;
      try {
        const u = new URL(r.url);
        if (!/(^|\.)instagram\.com$/.test(u.hostname)) continue;
        path = u.pathname.split('/').filter(Boolean);
      } catch {
        continue;
      }
      const text = String(r.text || '');
      const isPost = path.some((x) => /^(p|reel|reels|tv)$/i.test(x));
      // Google says whose post it is above the title: "Instagram · glow.ae"
      const handle = path[0] && !NOT_A_HANDLE.test(path[0]) ? path[0] : isPost ? (`${r.title} ${text}`.match(/\(@([A-Za-z0-9._]{2,30})\)|\bInstagram\s*[·•›]\s*@?([A-Za-z0-9._]{2,30})(?=\s|$)/) || []).slice(1).find(Boolean) || '' : '';
      if (!/^[A-Za-z0-9._]{2,30}$/.test(handle)) continue;
      const business = AS.businessName(r.title, isPost);
      const id = handle.toLowerCase();
      if (AS.excluded(settings, business, handle.replace(/[._]/g, ' ')) || !AS.fits(settings, handle, r.title, text)) continue;
      const posts = postsIn(text);
      if (posts !== null && posts < settings.minPosts) continue;
      const one = out.get(id) || { business: '', instagram: handle, phone: '', website: null, source: 'found' };
      out.set(id, { ...one, business: one.business || business, phone: one.phone || AS.pickPhone(AS.phonesIn(`${r.title} ${text}`)) });
    }
    return [...out.values()];
  };

  /** What Meta's API says about them, onto the business: null when they are not worth messaging. */
  AS.withInstagram = (found, info, settings, now = Date.now()) => {
    if (!info.lastPostAt || now - info.lastPostAt > settings.activeDays * DAY) return null;
    if (Number.isFinite(info.posts) && info.posts < settings.minPosts) return null;
    const site = !!info.link && !/(^|\/\/|\.)(wa\.me|whatsapp\.com|linktr\.ee|instagram\.com|facebook\.com|tiktok\.com|taplink\.\w+|beacons\.ai|bio\.link|lnk\.bio|maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|g\.co)/i.test(info.link);
    return { ...found, business: found.business || AS.businessName(info.name), phone: AS.pickPhone([AS.waLinkPhone(info.link), ...AS.phonesIn(info.bio), found.phone]), website: site, lastPostAt: info.lastPostAt };
  };

  /* -------------------------------------------------------------- people */
  AS.STATUS = {
    queued: 'Waiting to send',
    done: 'Sent',
    check: 'Look at this one',
    talked: 'Already in your chats',
    nowhatsapp: 'Not on WhatsApp',
    landline: 'Not a mobile number',
    stopped: 'Never message',
  };

  /** A clean record for someone new. Returns null without a usable number. */
  AS.person = (p, settings, now = Date.now()) => {
    const phone = AS.phone(p.phone);
    if (!phone) return null;
    const clip = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    return {
      id: phone,
      phone,
      business: clip(p.business, 80),
      firstName: clip(p.firstName, 30),
      instagram: /^@?[A-Za-z0-9._]{1,30}$/.test(p.instagram || '') ? String(p.instagram).replace(/^@/, '') : '',
      website: typeof p.website === 'boolean' ? p.website : null, // null: not known, so never mentioned
      offer: AS.OFFERS[p.offer] ? p.offer : settings.offer !== AUTO ? settings.offer : p.website === false ? 'website' : 'ads',
      source: clip(p.source, 20) || 'list',
      status: 'queued',
      addedAt: now,
      sent: [], // { at, text }: each message that went out
      out: 0, // how many of the three
      doubt: false, // Send was pressed for the next one and WhatsApp hasn't shown it: never pressed again
    };
  };

  /** Rows of a CSV, or of pasted lines like "Glow Salon, 050 123 4567". */
  AS.csv = (text) => {
    const rows = [[]];
    let field = '';
    let quoted = false;
    const s = String(text).replace(/^\ufeff/, '');
    const first = s.split('\n', 1)[0];
    const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') (field += '"'), i++;
        else if (c === '"') quoted = false;
        else field += c;
      } else if (c === '"' && !field.trim()) (quoted = true), (field = '');
      else if (c === sep) rows.at(-1).push(field), (field = '');
      else if (c === '\n') rows.at(-1).push(field), (field = ''), rows.push([]);
      else if (c !== '\r') field += c;
    }
    rows.at(-1).push(field);
    return rows.map((r) => r.map((f) => f.trim())).filter((r) => r.some(Boolean));
  };

  const COLUMN = {
    phone: /^(phone|mobile|whatsapp|number|tel|contact|whatsapp_link|phone_number|whatsapp_number)$/,
    business: /^(business|business_name|name|company|page|title)$/,
    firstName: /^(first_name|firstname|owner|contact_name)$/,
    instagram: /^(instagram|ig|handle|username|instagram_handle)$/,
    website: /^(website|site|web|url)$/,
  };
  const handleOf = (v) => (String(v).match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i) || String(v).match(/^@?([A-Za-z0-9._]{1,30})$/) || [])[1] || '';

  AS.parseList = (text) => {
    const rows = AS.csv(text);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, ''));
    const cols = Object.fromEntries(Object.entries(COLUMN).map(([k, re]) => [k, head.flatMap((h, i) => (re.test(h) ? [i] : []))]));
    if (cols.phone.length && !rows[0].some((f) => AS.phonesIn(f).length)) {
      const get = (r, k) => cols[k].map((i) => r[i] || '').find(Boolean) || '';
      return rows.slice(1).map((r) => ({
        phone: best(cols.phone.flatMap((i) => numbersIn(r[i]))),
        business: get(r, 'business'),
        firstName: get(r, 'firstName'),
        instagram: handleOf(get(r, 'instagram')),
        website: get(r, 'website') ? true : null, // an empty cell is not proof that they have none
      }));
    }
    return rows.map((r) => {
      const phone = best(r.flatMap(numbersIn));
      if (!phone) return { phone: '', business: r.join(' ') };
      const names = r.map((f) => (/^https?:/.test(f) ? '' : numbersIn(f).length ? latinDigits(f).replace(NUMBER, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/^[\d\s().+-]+$/, '').replace(/[\s:|,/-]+$/, '').trim() : f));
      return { phone, business: names.find(Boolean) || '' };
    });
  };
  const numbersIn = (field) => {
    const found = [AS.waLinkPhone(field), ...AS.phonesIn(field)].filter(Boolean);
    return found.length ? found : [AS.phone(field)].filter(Boolean);
  };
  /** Their mobile, wherever in the row it is. Another kind of number only so it can be counted as left out. */
  const best = (phones) => AS.pickPhone(phones) || phones[0] || '';

  /** Adds people, leaving out anyone here already or messaged before, and every number that is not a UAE mobile.
      `seen` outlives a removed person: a time when they were messaged, or 'removed' when you took them off before
      that. Someone you removed isn't found again by itself, but you can still add them yourself. */
  AS.add = (people, seen, list, settings, now = Date.now()) => {
    const out = { added: 0, known: 0, bad: 0, office: 0 };
    const next = { ...people };
    const handles = new Set(Object.values(people).map((p) => p.instagram.toLowerCase()).filter(Boolean));
    for (const p of list) {
      const person = AS.person(p, settings, now + out.added);
      if (!person) out.bad++;
      else if (!AS.isMobile(person.phone)) out.office++;
      else {
        const handle = person.instagram.toLowerCase();
        const before = (key) => !!seen[key] && !(seen[key] === 'removed' && person.source === 'list');
        if (next[person.id] || before(person.phone) || (handle && (handles.has(handle) || before('@' + handle)))) out.known++;
        else {
          next[person.id] = person;
          if (handle) handles.add(handle);
          out.added++;
        }
      }
    }
    return { people: next, ...out };
  };

  /* ------------------------------------------------------- who, and when */
  AS.dayKey = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  AS.openDay = (settings, t) => settings.days.includes(new Date(t).getDay());

  /** Someone who got part of it, or whose chat has to be opened again: they go before anyone new, without a wait. */
  AS.unfinished = (p) => !!(p.out || p.doubt || p.link);
  AS.next = (people) =>
    Object.values(people)
      .filter((p) => p.status === 'queued' && AS.isMobile(p.phone))
      .sort((a, b) => AS.unfinished(b) - AS.unfinished(a) || a.addedAt - b.addedAt)[0] || null;

  /** Why nothing should be sent right now, or ''. */
  AS.waitReason = ({ settings, people, sentToday, nextAt, now }) => {
    const next = AS.next(people);
    if (next && AS.unfinished(next)) return '';
    if (!AS.openDay(settings, now)) return 'Today is a day off (Settings). It goes on by itself on the next sending day';
    if (sentToday >= settings.perDay) return `Today's ${settings.perDay} are sent. Back tomorrow`;
    if (!next) return 'Looking for more businesses';
    return nextAt > now ? 'Waiting before the next one' : '';
  };

  AS.gap = (settings, random = Math.random()) => Math.round((settings.gapMin + (settings.gapMax - settings.gapMin) * random) * MIN);

  /* ------------------------------------------------- from version 1 to 2 */
  /** Version 1 sent one long message, followed up and answered. What it saved, as version 2 keeps it. */
  AS.upgrade = ({ settings, people }) => {
    const { from, to, followUps, followDays, autoReply, bookingLink, examplesLink, perDay, messages, ...keep } = settings || {};
    const own = {};
    for (const [offer, m] of Object.entries(messages || {})) {
      if (!m || !m.first) continue;
      const parts = m.first.replaceAll('{examples_link}', '').split(/\n\s*\n/);
      own[offer] = parts.length > 2 ? { hello: parts[0], main: parts.slice(1, -1).join('\n\n'), close: parts.at(-1) } : { main: m.first };
    }
    const status = (p) => {
      if (p.status === 'queued') return AS.isMobile(p.phone) ? 'queued' : 'landline';
      if (p.status === 'no') return 'stopped';
      return ['talked', 'nowhatsapp', 'stopped'].includes(p.status) ? p.status : 'done';
    };
    return {
      settings: AS.settings({ ...keep, messages: own }),
      people: Object.fromEntries(Object.values(people || {}).map((p) => [p.id, { id: p.id, phone: p.phone, business: p.business, firstName: p.firstName, instagram: p.instagram, website: p.website, offer: p.offer, source: p.source, addedAt: p.addedAt, sent: p.sent, status: status(p), out: 0, doubt: false }])),
    };
  };

  /** Up to 2.0 it looked for all kinds of small businesses, 40 searches a day. Now home improvement, 500 a day. What
      you added to the lists yourself stays, on top. */
  const OLD = {
    kinds: 'ladies salon|barbershop|nail salon|aesthetic clinic|dental clinic|gym|pilates studio|personal trainer|restaurant|cafe|catering|car detailing|car garage|interior design|home maintenance|cleaning company|AC repair|event planner|flower shop|abaya boutique|nursery|pet grooming|photography studio|travel agency'.split('|'),
    areas: 'Dubai|Abu Dhabi|Sharjah|Ajman|Al Ain|Ras Al Khaimah|Jumeirah|Al Barsha|Business Bay|JLT|JVC|Dubai Marina|Al Quoz|Mirdif|Deira|Al Nahda|Khalifa City|Fujairah'.split('|'),
    exclude: [],
  };
  AS.upgradeSearch = ({ me, ...saved }) => {
    const s = { ...saved, searchesPerDay: AS.DEFAULTS.searchesPerDay };
    for (const k of ['kinds', 'areas', 'exclude']) s[k] = [...(s[k] || []).filter((x) => !OLD[k].includes(x) && !LISTS[k].includes(x)), ...LISTS[k]];
    const name = me || 'Samil from RizcoReach';
    s.messages = Object.fromEntries(Object.entries(s.messages || {}).map(([offer, m]) => [offer, Object.fromEntries(Object.entries(m || {}).map(([k, t]) => [k, String(t || '').replaceAll('{me}', name)]))]));
    return AS.settings(s);
  };
})();
