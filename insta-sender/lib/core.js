/* Insta Sender: everything that needs no browser. The searches, the message, and who is next and when. Loaded by the background worker, the page scripts, the dashboard and the tests. */
(() => {
  const AS = (globalThis.AS = {});
  const MIN = 60000;
  const DAY = 24 * 60 * MIN;
  const LISTS = globalThis.AS_LISTS || { kinds: [], areas: [], exclude: [], trade: [] }; // lib/lists.js. The Instagram page does without

  /* ------------------------------------------------------------ settings */
  AS.MAX_PER_DAY = 50; // the most the daily limit can be set to
  AS.MAX_SEARCHES = 2000;
  AS.DEFAULTS = {
    accounts: [], // the Instagram accounts you send from, the same list in every Chrome profile. No other one is ever used
    perDay: 50, // for each account. Instagram names no limit: guides say 10 to 20 for a new account, 30 to 50 for an older one
    days: [1, 2, 3, 4, 5, 6], // 0 is Sunday
    gapMin: 8, // minutes between two businesses
    gapMax: 16,
    offer: 'ads', // ads, website, or auto (website when their Instagram shows no website, else ads)
    messages: {}, // your own wording: { ads: { main: '...' } }
    blocks: 'three', // or 'one'. Three only reach a stranger when Instagram lets them: see AS.joined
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
    s.accounts = [...new Set((Array.isArray(s.accounts) ? s.accounts : []).map((a) => AS.handle(a).toLowerCase()).filter(Boolean))].slice(0, 20);
    if (!['three', 'one'].includes(s.blocks)) s.blocks = AS.DEFAULTS.blocks;
    s.messages = Object.fromEntries(Object.entries(s.messages || {}).map(([offer, m]) => [offer, typeof m === 'string' ? inThree(m) : { ...m }]));
    return s;
  };

  /* ------------------------------------------------------------ messages
     Three messages, one after the other: hello, the main one, and the question, the same as in Auto Sender. On the same
     principles as the cold emails (CLAUDE.md): a true first line about them, the pain, the outcome with the risk taken
     away, one easy next step. What they answer is yours: nothing is sent after these.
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
  /** Your own wording from version 1.0, which was one message, as three. */
  const inThree = (text) => {
    const parts = text.split(/\n\s*\n/).filter((x) => x.trim());
    return parts.length > 2 ? { hello: parts[0], main: parts.slice(1, -1).join('\n\n'), close: parts.at(-1) } : text.trim() ? { main: text } : {};
  };

  AS.template = (settings, offer, key) => {
    const own = ((settings.messages || {})[offer] || {})[key];
    return typeof own === 'string' && own.trim() ? own : AS.OFFERS[offer].messages[key];
  };

  /** What was searched for when they were found, as people say it: "pool companies in Dubai". Only when their own page
      says they do that too, else ''. */
  const TRADES = [
    [/pool|jacuzzi/i, 'pool companies'],
    [/landscap|garden/i, 'landscaping companies'],
    [/interior/i, 'interior design companies'],
    [/fit[\s-]?out/i, 'fit out companies'],
    [/renovat|remodel|refurbish/i, 'renovation companies'],
    [/kitchen/i, 'kitchen companies'],
    [/joiner|carpent|wardrobe|closet/i, 'joinery companies'],
    [/curtain|blinds/i, 'curtain and blinds companies'],
    [/furnitur|sofa/i, 'furniture companies'],
    [/marble|granite/i, 'marble companies'],
    [/floor|parquet/i, 'flooring companies'],
    [/pergola|gazebo/i, 'pergola companies'],
    [/smart[\s-]?home/i, 'smart home companies'],
    [/lighting|chandelier/i, 'lighting companies'],
    [/paint/i, 'painting companies'],
    [/contract/i, 'contracting companies'],
    [/architect/i, 'architects'],
  ];
  AS.looking = (search, text) => {
    const trade = search && TRADES.find(([re]) => re.test(search.kind) && re.test(text));
    return trade ? `${trade[1]} in ${search.area === 'UAE' ? 'the UAE' : search.area.replace(/(.) Dubai$/, '$1')}` : '';
  };

  /** The first line: only what we know is true about them. */
  AS.opener = (c) => {
    const where = `Came across ${c.business || 'your page'}${c.looking ? ` while looking at ${c.looking}` : ''}`;
    if (c.offer === 'website' && c.website === false) return `${where} and noticed there's no website in your bio`;
    return `${where} and had a quick question about ${c.offer === 'website' ? 'your website' : AS.OFFERS.ads.topic}`;
  };

  AS.render = (template, values) => {
    const filled = String(template).replace(/\[\[([\s\S]*?)\]\]/g, (_, inner) => ([...inner.matchAll(/\{(\w+)\}/g)].every((m) => values[m[1]]) ? inner : ''));
    return filled.replace(/\{(\w+)\}/g, (whole, k) => (k in values ? String(values[k]) : whole)).replace(/[ \t]+\n/g, '\n').trim();
  };

  const FILLED = ['greeting', 'first_name', 'business', 'instagram', 'opener', 'topic', 'daytime', 'booking_link'];
  /** All of it in one: for a chat in which Instagram allows one message until they accept. */
  AS.joined = (blocks) => blocks.join('\n\n');
  /** The messages for someone, as they go out at this hour. */
  AS.messagesFor = (c, settings, now = Date.now()) => {
    const hour = new Date(now).getHours();
    const values = {
      greeting: c.firstName || 'there',
      first_name: c.firstName || '',
      business: c.business || 'your business',
      instagram: '@' + c.instagram,
      opener: AS.opener(c),
      topic: AS.OFFERS[c.offer].topic,
      daytime: hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 17 ? 'afternoon' : 'evening',
      booking_link: BOOKING_LINK,
    };
    const blocks = AS.PARTS.map((part) => AS.render(AS.template(settings, c.offer, part), values));
    return settings.blocks === 'one' ? [AS.joined(blocks)] : blocks;
  };

  /** What is wrong with a message you wrote, or ''. */
  AS.messageProblem = (text, others = '') => {
    const unknown = [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !FILLED.includes(k));
    if (unknown.length) return `{${unknown[0]}} is not something the sender can fill in`;
    if (text && !AS.key(text)) return 'Write a few words too';
    return String(text).length + others.length > 850 ? 'Too long. The three together have to fit in 850 characters' : '';
  };

  /** A text by its letters and digits only: the same whatever Instagram did to spaces and emoji. */
  AS.key = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  /** Is this message in what the chat shows? By enough of it to include their name: everyone's starts the same. */
  AS.has = (shown, text) => !!AS.key(text) && AS.key(shown).includes(AS.key(text).slice(0, 150));

  /* --------------------------------------------------------------- finding
     Google (or Bing, when Google wants to know if you're a robot) is asked for public Instagram business pages.
     Instagram itself is never searched or read for this: a page is opened only to message them. */
  AS.ENGINES = {
    google: { name: 'Google', url: (q, page) => `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en&gl=ae${page ? `&start=${page * 10}` : ''}` },
    bing: { name: 'Bing', url: (q, page) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en&cc=AE${page ? `&first=${page * 10 + 1}` : ''}` },
  };
  const PAGES = 3; // of results, for each kind and area
  const DEEPER = 3; // the next page of an area comes after this many more areas
  const AGAIN = 14 * DAY; // a search that brought businesses is worth repeating: new ones open every week
  const AGAIN_EMPTY = 60 * DAY;
  const TIRED = 3; // a kind that brought nobody this many times waits until the others have had their turn

  /** Every kind in the first area, then every kind in the next one, with the deeper pages in between. */
  function* searches({ kinds, areas }) {
    const rounds = areas.flatMap((area, a) => Array.from({ length: PAGES }, (_, page) => ({ area, page, order: a + page * DEEPER })));
    for (const { area, page } of rounds.sort((x, y) => x.order - y.order || x.page - y.page))
      for (const kind of kinds) yield { key: `${kind}|${area}|${page}`.toLowerCase(), kind, area, page };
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

  AS.searchUrl = (s, engine = 'google') => AS.ENGINES[engine].url(`site:instagram.com ${s.kind} ${s.area}`, s.page);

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
  AS.postsIn = (text) => {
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

  const IN_UAE = /\b(uae|u\.a\.e|emirates|dubai|dxb|abu\s?dhabi|auh|sharjah|shj|ajman|al ain|fujairah|ras al khaimah|rak|umm al quwain)\b|\u{1f1e6}\u{1f1ea}|\.ae\b|(\+|\b00)971|\b971\d|\b05\d[\s-]?\d{3}|الإمارات|الامارات|دبي|أبوظبي|ابوظبي|الشارقة|عجمان/iu;
  /** Does it show they are here: the UAE, one of its cities or your areas, a UAE number or a .ae address? */
  AS.here = (settings, handle, text) => {
    const t = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    return IN_UAE.test(text) || /uae|dubai|dxb|(^|[._])ae$|abudhabi|sharjah|ajman/i.test(handle) || settings.areas.some((a) => t.includes(` ${a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `));
  };

  /** What Google or Bing found, as Instagram businesses, each once. Posts and reels count too when it shows whose they
      are. */
  AS.readResults = (results, settings, search = null) => {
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
      if (AS.excluded(settings, business, handle.replace(/[._]/g, ' ')) || !AS.fits(settings, handle, r.title, text) || !AS.here(settings, handle, `${r.title} ${text}`)) continue;
      const posts = AS.postsIn(text);
      if (posts !== null && posts < settings.minPosts) continue;
      const one = out.get(id) || { business: '', instagram: handle, website: null, source: 'found' };
      out.set(id, { ...one, business: one.business || business, looking: one.looking || AS.looking(search, `${handle} ${r.title} ${text}`) });
    }
    return [...out.values()];
  };

  /** What Meta's API says about them, onto the business: null when they are not worth messaging. */
  AS.withInstagram = (found, info, settings, now = Date.now()) => {
    if (!info.lastPostAt || now - info.lastPostAt > settings.activeDays * DAY) return null;
    if (Number.isFinite(info.posts) && info.posts < settings.minPosts) return null;
    const site = !!info.link && !/(^|\/\/|\.)(wa\.me|whatsapp\.com|linktr\.ee|instagram\.com|facebook\.com|tiktok\.com|taplink\.\w+|beacons\.ai|bio\.link|lnk\.bio|maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|g\.co)/i.test(info.link);
    return { ...found, business: found.business || AS.businessName(info.name), website: site, lastPostAt: info.lastPostAt };
  };

  const POSTED = /\bon ((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4})/i;
  /** Is the page about to be messaged one that posts? By the post count at its top and the dates in its pictures'
      descriptions ("Photo by Glow on December 12, 2026"). What it doesn't show isn't held against it. */
  AS.isActive = ({ posts, alts }, { minPosts, activeDays }, now = Date.now()) => {
    const last = Math.max(0, ...alts.map((a) => Date.parse((String(a).match(POSTED) || [])[1])).filter(Boolean));
    return !(posts !== null && posts < minPosts) && !(last && now - last > (activeDays + 1) * DAY);
  };
  AS.showsDates = (alts) => alts.some((a) => POSTED.test(a));

  /* ------------------------------------------------------- your accounts */
  const hash = (t) => [...t].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  /** Which of your accounts a business belongs to. Every account works it out the same way without asking the others,
      so none of them finds a business that another one messages. */
  AS.owner = (handle, accounts) => [...accounts].sort((a, b) => hash(`${b}/${handle.toLowerCase()}/${b}`) - hash(`${a}/${handle.toLowerCase()}/${a}`))[0] || '';

  /* -------------------------------------------------------------- people */
  AS.STATUS = {
    queued: 'Waiting to send',
    done: 'Sent',
    check: 'Look at this one',
    talked: 'Already in your chats',
    half: 'Only the first went',
    closed: "Can't be messaged",
    quiet: 'Not active',
    stopped: 'Never message',
  };

  AS.handle = (v) => {
    const t = String(v || '').trim();
    const h = (t.match(/(?:instagram\.com|ig\.me\/m)\/@?([A-Za-z0-9._]+)/i) || t.match(/^@?([A-Za-z0-9._]+)$/) || [])[1] || '';
    return /^[A-Za-z0-9._]{2,30}$/.test(h) && !NOT_A_HANDLE.test(h) ? h : '';
  };
  /** A clean record for someone new. Returns null without an Instagram name. */
  AS.person = (p, settings, now = Date.now()) => {
    const handle = AS.handle(p.instagram);
    if (!handle) return null;
    const clip = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    return {
      id: handle.toLowerCase(),
      instagram: handle,
      business: clip(p.business, 80),
      firstName: clip(p.firstName, 30),
      looking: clip(p.looking, 60),
      website: typeof p.website === 'boolean' ? p.website : null, // null: not known, so never mentioned
      offer: AS.OFFERS[p.offer] ? p.offer : settings.offer !== AUTO ? settings.offer : p.website === false ? 'website' : 'ads',
      source: clip(p.source, 20) || 'list',
      status: 'queued',
      addedAt: now,
      sent: [], // { at, text }: each message that went out
      out: 0, // how many of them
      reply: '', // what you marked: 'replied' or 'booked'
      doubt: false, // Send was pressed for the next one and Instagram hasn't shown it: never pressed again
    };
  };

  /** What came of the messages: how many went out, how many of those answered, and how many became a call. */
  AS.results = (people) => {
    const sent = people.filter((p) => p.sent.length);
    const replied = sent.filter((p) => p.reply).length;
    return { sent: sent.length, replied, booked: sent.filter((p) => p.reply === 'booked').length, rate: sent.length ? Math.round((replied / sent.length) * 100) : 0 };
  };

  /** Rows of a CSV, or of pasted lines like "Glow Interiors, @glow.ae". */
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
    business: /^(business|business_name|name|company|page|title)$/,
    firstName: /^(first_name|firstname|owner|contact_name)$/,
    instagram: /^(instagram|ig|handle|username|instagram_handle)$/,
    website: /^(website|site|web|url)$/,
  };
  AS.parseList = (text) => {
    const rows = AS.csv(text);
    if (!rows.length) return [];
    const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, ''));
    const cols = Object.fromEntries(Object.entries(COLUMN).map(([k, re]) => [k, head.flatMap((h, i) => (re.test(h) ? [i] : []))]));
    if (cols.instagram.length) {
      const get = (r, k) => cols[k].map((i) => r[i] || '').find(Boolean) || '';
      return rows.slice(1).map((r) => ({
        instagram: AS.handle(get(r, 'instagram')),
        business: get(r, 'business'),
        firstName: get(r, 'firstName'),
        website: get(r, 'website') ? true : null, // an empty cell is not proof that they have none
      }));
    }
    // No headings: a link or an @name is theirs, and so is a single word on a line of its own.
    return rows.map((r) => {
      const at = r.findIndex((f) => /(instagram\.com|ig\.me\/m)\/|^@/i.test(f) && AS.handle(f));
      const i = at < 0 && r.length === 1 ? 0 : at;
      return { instagram: i < 0 ? '' : AS.handle(r[i]), business: r.find((f, j) => j !== i && f && !/^https?:/.test(f)) || '' };
    });
  };

  /** Adds people, leaving out anyone here already or messaged before. `seen` outlives a removed person: a time when they
      were messaged, or 'removed' when you took them off before that. Someone you removed isn't found again by itself,
      but you can still add them yourself. */
  AS.add = (people, seen, list, settings, now = Date.now()) => {
    const out = { added: 0, known: 0, bad: 0 };
    const next = { ...people };
    for (const p of list) {
      const person = AS.person(p, settings, now + out.added);
      const before = person && seen[person.id];
      if (!person) out.bad++;
      else if (next[person.id] || (before && !(before === 'removed' && person.source === 'list'))) out.known++;
      else {
        next[person.id] = person;
        out.added++;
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
      .filter((p) => p.status === 'queued')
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
})();
