/* Auto Sender: everything that needs no browser. Phone numbers, the searches, the messages, reading a reply, and
   who is next and when. Loaded by the background worker, the dashboard and the tests. */
(() => {
  const AS = (globalThis.AS = {});
  const MIN = 60000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  /* ------------------------------------------------------------ settings */
  AS.MAX_PER_DAY = 50; // the most the daily limit can be set to
  AS.DEFAULTS = {
    perDay: 20,
    from: '09:00',
    to: '18:00',
    days: [1, 2, 3, 4, 5, 6], // 0 is Sunday
    gapMin: 4, // minutes between two messages
    gapMax: 9,
    followUps: 1, // 0, 1 or 2
    followDays: [3, 7], // days after the message before it
    offer: 'ads', // ads, website, or auto (website when their Instagram shows no website, else ads)
    autoReply: true,
    me: 'Samil from RizcoReach',
    bookingLink: 'https://www.rizcoreach.ae/book',
    examplesLink: 'https://drive.google.com/drive/folders/1n7bsLjcPoeZJls_nX_HKGQHmSDcseagz',
    messages: {}, // your own wording: { ads: { first: '...' } }
    find: true,
    searchesPerDay: 40,
    kinds: ['ladies salon', 'barbershop', 'nail salon', 'aesthetic clinic', 'dental clinic', 'gym', 'pilates studio', 'personal trainer', 'restaurant', 'cafe', 'catering', 'car detailing', 'car garage', 'interior design', 'home maintenance', 'cleaning company', 'AC repair', 'event planner', 'flower shop', 'abaya boutique', 'nursery', 'pet grooming', 'photography studio', 'travel agency'],
    areas: ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman', 'Al Ain', 'Ras Al Khaimah', 'Jumeirah', 'Al Barsha', 'Business Bay', 'JLT', 'JVC', 'Dubai Marina', 'Al Quoz', 'Mirdif', 'Deira', 'Al Nahda', 'Khalifa City', 'Fujairah'],
    exclude: ['spa', 'massage', 'grocery', 'supermarket', 'marketing agency', 'digital marketing', 'digital agency', 'web design', 'jobs', 'news'],
    activeDays: 30, // with Meta's API connected: only businesses that posted in this many days
    igToken: '',
    igAccountId: '',
  };
  const AUTO = 'auto';

  /** Saved settings on top of the defaults, with anything out of range put right. */
  AS.settings = (saved) => {
    const s = { ...AS.DEFAULTS, ...(saved || {}) };
    const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : d);
    s.perDay = Math.round(num(s.perDay, 1, AS.MAX_PER_DAY, AS.DEFAULTS.perDay));
    s.gapMin = num(s.gapMin, 0, 240, AS.DEFAULTS.gapMin);
    s.gapMax = Math.max(s.gapMin, num(s.gapMax, 0, 240, AS.DEFAULTS.gapMax));
    s.followUps = Math.round(num(s.followUps, 0, 2, AS.DEFAULTS.followUps));
    s.followDays = [0, 1].map((i) => Math.round(num((s.followDays || [])[i], 1, 60, AS.DEFAULTS.followDays[i])));
    for (const k of ['from', 'to']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s[k])) s[k] = AS.DEFAULTS[k];
    if (!Array.isArray(s.days)) s.days = AS.DEFAULTS.days;
    if (!AS.OFFERS[s.offer] && s.offer !== AUTO) s.offer = AS.DEFAULTS.offer;
    s.searchesPerDay = Math.round(num(s.searchesPerDay, 1, 100, AS.DEFAULTS.searchesPerDay));
    s.activeDays = Math.round(num(s.activeDays, 1, 365, AS.DEFAULTS.activeDays));
    for (const k of ['kinds', 'areas', 'exclude']) {
      if (!Array.isArray(s[k])) s[k] = AS.DEFAULTS[k];
      s[k] = [...new Set(s[k].map((x) => String(x).replace(/["\s]+/g, ' ').trim()).filter(Boolean))].slice(0, 300);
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
  AS.phonesIn = (text) => [...new Set([...latinDigits(text || '').matchAll(NUMBER)].map((m) => AS.phone(m[0])).filter(Boolean))];

  AS.isMobile = (p) => !p.startsWith('+971') || p.startsWith('+9715');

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
     On the same principles as the cold emails (CLAUDE.md): a true first line about them, the pain, the outcome with
     the risk taken away, one easy next step. Each follow up takes a different angle. The answers use the wording and
     prices of the cold email system's reply drafts (cold-email/outreach/templates.py and config.py).
       {name}      filled in for each business
       [[ ... ]]   dropped when a {name} inside it is empty */
  AS.STEPS = ['first', 'follow1', 'follow2'];
  AS.MESSAGE_LABELS = {
    first: 'First message',
    follow1: 'Follow up 1',
    follow2: 'Follow up 2',
    yes: 'When they say yes',
    price: 'When they ask the price',
    who: 'When they ask who you are',
    ask: 'When they ask anything else',
  };
  AS.OFFERS = {
    ads: {
      label: 'Meta ads',
      topic: 'Facebook and Instagram ads',
      messages: {
        first:
          "Hi {greeting} it's {me}\n\n{opener}\n\nMost agencies just pass on every lead that fills a form and a lot of them aren't serious. Just job seekers or suppliers wasting your time\n\nOur appointment setters personally call or WhatsApp each lead to check they're genuine. You only speak to people ready to book\n\nWant me to send you a quick explanation of how it works? A quick no is fine too and I won't message again",
        follow1:
          "Hi {greeting} bringing this back up in case it got buried. No setup fee, one flat monthly rate and a full refund if you don't get a qualified lead in the first 14 days\n\nYou can book a quick call here {booking_link}\n\nWould this week suit you?",
        follow2: "Hi {greeting} last one from me. Are more customers for {business} something you're focused on in the next few months? A quick yes or not yet is perfect",
        yes: "Great, here's how it works in short\n\nWe set up and run Facebook and Instagram ads for {business}. Our team calls or WhatsApps every lead to check they're genuine and ready to book, and only those get passed to you\n\nNo setup fee, one flat monthly rate and a full refund if you don't get a qualified lead in the first 14 days\n\nThe quickest way to get started is a short call. Pick a time that suits you here {booking_link}",
        price: "It's one flat rate of 850 AED a month and no setup fee. That's separate from the ad budget you spend on Meta. If you don't get a qualified lead in the first 14 days you get a full refund\n\nThe quickest way to get started is a short call. Pick a time that suits you here {booking_link}",
        who: "It's {me}. We're an agency in Dubai and we help businesses like {business} with {topic}. You can see us at rizcoreach.ae\n\nIf it's useful you can pick a time for a short call here {booking_link}",
        ask: "Good question. The easiest way is a short call so we can go through it for {business}. Pick a time that suits you here {booking_link}",
      },
    },
    website: {
      label: 'Website',
      topic: 'websites',
      messages: {
        first:
          "Hi {greeting} it's {me}\n\n{opener}\n\nMost people look a business up before they get in touch. What they find decides if they call you or someone else\n\nWe build websites that turn those visits into bookings. One fixed price, nothing upfront and you only pay once you're happy with it\n\nWant me to send you a few we've built? A quick no is fine too and I won't message again",
        follow1:
          "Hi {greeting} bringing this back up in case it got buried. Nothing upfront and you only pay once you're happy with the website\n\nYou can book a quick call here {booking_link}\n\nWould this week suit you?",
        follow2: "Hi {greeting} last one from me. Is a website for {business} on your list for the next few months? A quick yes or not yet is perfect",
        yes: "Great, here are some websites we've built {examples_link}\n\nNothing upfront and you only pay once you're happy with yours\n\nThe quickest way to get started is a short call. Pick a time that suits you here {booking_link}",
        price: "It's 749 AED for the website with nothing upfront. You only pay once you've seen it and you're happy with it\n\nThe quickest way to get started is a short call. Pick a time that suits you here {booking_link}",
        who: "It's {me}. We're an agency in Dubai and we help businesses like {business} with {topic}. You can see us at rizcoreach.ae\n\nIf it's useful you can pick a time for a short call here {booking_link}",
        ask: "Good question. The easiest way is a short call so we can go through it for {business}. Pick a time that suits you here {booking_link}",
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

  AS.messageFor = (c, settings, key = AS.STEPS[c.step || 0]) =>
    AS.render(AS.template(settings, c.offer, key), {
      greeting: c.firstName || 'there',
      first_name: c.firstName || '',
      business: c.business || 'your business',
      instagram: c.instagram ? '@' + c.instagram : '',
      opener: AS.opener(c),
      me: settings.me,
      topic: AS.OFFERS[c.offer].topic,
      booking_link: settings.bookingLink,
      examples_link: settings.examplesLink,
    });

  /** What is wrong with a message you wrote, or ''. */
  AS.messageProblem = (text) => {
    const unknown = [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !['greeting', 'first_name', 'business', 'instagram', 'opener', 'me', 'topic', 'booking_link', 'examples_link'].includes(k));
    if (unknown.length) return `{${unknown[0]}} is not something the sender can fill in`;
    return String(text).length > 1500 ? 'Too long for a WhatsApp message' : '';
  };

  /* --------------------------------------------------------------- replies
     A reply is read by simple rules, never guessed at: what fits none of them is left for you. */
  const AUTO_REPLY = /thank(s| you) (so much )?for (contacting|messaging|reaching|your (message|enquiry|inquiry|interest))|welcome to |we('ll| will| shall) (get back|reply|respond|be with you)|get back to you|how (can|may) (we|i) (help|assist)|(working|opening|business) hours|currently (away|closed|unavailable)|auto(matic|mated)?[ -]?(reply|response|message)|شكرا(ً)? (لتواصل|على تواصل)|كيف يمكننا/i;
  const NO = /^(no|nope|nah|لا|لأ)(?![\p{L}])(?! (problem|worries|issue))|not interested|not needed|no need|no thank|unsubscribe|remove (me|my|us|this)|stop\b|(don'?t|do not|never) (message|contact|text|call|send|want|need)|leave (me|us) alone|wrong number|spam|scam|report(ed|ing)? you|blocked?\b|(got|get|have|find|found) my number|who gave you|غير مهتم|مو مهتم|مش مهتم|لا شكرا/iu;
  const LATER = /not (yet|now|right now|at the moment|this (week|month|year))|maybe later|\blater\b|next (month|year|quarter)|in (a few|some|two|three|\d+) (weeks|months)|after (eid|ramadan|summer|new year)|مو الحين|لاحقا|بعدين/i;
  const PRICE = /how much|\bprices?\b|pricing|\bcosts?\b|\bcharges?\b|\bfees?\b|\brates?\b|\bbudget\b|\baed\b|\bdhs?\b|expensive|cheap|quote|quotation|packages?\b|بكم|السعر|كم السعر|الاسعار|الأسعار/i;
  const WHO = /^(hi |hello |hey |sorry |ok )?(who('s| is| are|s)? (this|you|dis|it|u)\b|may i know who|your name|what company|which company|where are you (from|based|located))|من انت|من معي|مين معي/i;
  const YES = /^(yes|yeah|yep|yup|ya|sure|ok(ay)?|alright|fine|absolutely|of course|definitely|certainly|please|pls|go ahead|sounds good|(great|good|perfect)(?! (morning|afternoon|evening|day))|interested|نعم|ايوه?|أيوه?|اي|تمام|اوكي|أوكي|اكيد|أكيد)(?![\p{L}])|\b(send|share|show)( it| me| us| the| over| details| more|$)|i'?m interested|we('re| are) interested|tell me more|more (info|information|details)|(please|pls) (explain|send|share)|ارسل|أرسل|^\s*(👍|👌|✅|🙏)+\s*$/iu;

  /** What a reply means: auto (their greeting message), no, later, who, price, yes, ask, or other (left for you). */
  AS.readReply = (texts) => {
    const own = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || '').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim()).filter((t) => t && !AUTO_REPLY.test(t));
    if (!own.length) return 'auto';
    const all = own.join(' . ');
    if (own.some((t) => NO.test(t))) return 'no';
    if (LATER.test(all)) return 'later';
    if (own.some((t) => WHO.test(t))) return 'who';
    if (PRICE.test(all)) return 'price';
    if (own.some((t) => YES.test(t))) return 'yes';
    return /[?؟]|^(who|what|where|when|why|how|which|can|do|does|is|are|will)\b/i.test(all) ? 'ask' : 'other';
  };

  /* --------------------------------------------------------------- finding
     Google is asked for public Instagram business pages that show a WhatsApp number. Instagram itself is never
     opened, so your account has nothing to do with it. */
  AS.SEARCH_PASSES = [
    { key: 'new', fresh: true, start: 0 }, // seen by Google in the last month first: new and active pages
    { key: 'all', fresh: false, start: 0 },
    { key: 'all2', fresh: false, start: 10 },
  ];
  const AGAIN = 14 * DAY; // a search that brought businesses is worth repeating: new ones open every week
  const AGAIN_EMPTY = 60 * DAY;

  AS.searches = (settings) => {
    const { kinds, areas } = settings;
    const out = [];
    for (const pass of AS.SEARCH_PASSES)
      for (let turn = 0; turn < areas.length; turn++)
        for (let k = 0; k < kinds.length; k++) {
          const area = areas[(turn + k) % areas.length];
          out.push({ key: `${kinds[k]}|${area}|${pass.key}`.toLowerCase(), kind: kinds[k], area, fresh: pass.fresh, start: pass.start });
        }
    return out;
  };

  /** Searches never made come first, then the ones worth repeating, longest ago first. */
  AS.nextSearch = (settings, memory, now) => {
    const all = AS.searches(settings);
    const fresh = all.find((s) => !memory[s.key]);
    if (fresh) return fresh;
    const due = all.filter((s) => now - memory[s.key].at > (memory[s.key].added ? AGAIN : AGAIN_EMPTY));
    return due.sort((a, b) => memory[a.key].at - memory[b.key].at)[0] || null;
  };

  AS.searchUrl = (s) => {
    const q = `site:instagram.com "${s.kind}" "${s.area}" ("whatsapp" OR "wa.me" OR "+971")`;
    return `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en&gl=ae${s.fresh ? '&tbs=qdr:m' : ''}${s.start ? `&start=${s.start}` : ''}`;
  };

  const NOT_A_HANDLE = /^(p|reel|reels|stories|explore|direct|accounts|tv|about|legal|developer|web|popular|tags|locations)$/i;

  /** "✨ GLOW Salon | Best in Dubai (@glow.ae) • Instagram photos and videos" as "GLOW Salon". */
  AS.businessName = (title, handle) => {
    const t = String(title || '').normalize('NFKC');
    const raw = /\(@/.test(t) ? t.split(/\(@/)[0] : t.split(/ on Instagram| [•·] | - Instagram/i)[0];
    const name = raw
      .replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f1e6}-\u{1f1ff}™®©]/gu, ' ')
      .split(/\s*[|•·~]\s*|\s+[-–—:]\s+/)
      .map((x) => x.replace(/\s+/g, ' ').trim())
      .find((x) => x.length > 1);
    return !name || /^instagram$/i.test(name) || name.length > 45 ? '' : name;
  };

  AS.excluded = (settings, ...texts) => {
    const all = ` ${texts.join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    return settings.exclude.some((w) => all.includes(` ${w.toLowerCase()} `));
  };

  /** Google's results as Instagram businesses, each handle once. The phone is '' when Google's text doesn't show it. */
  AS.readResults = (results, settings) => {
    const out = new Map();
    for (const r of results || []) {
      let handle = '';
      try {
        const u = new URL(r.url);
        if (!/(^|\.)instagram\.com$/.test(u.hostname)) continue;
        handle = u.pathname.split('/')[1] || '';
      } catch {
        continue;
      }
      if (!/^[A-Za-z0-9._]{2,30}$/.test(handle) || NOT_A_HANDLE.test(handle) || out.has(handle.toLowerCase())) continue;
      const business = AS.businessName(r.title, handle);
      if (!business || AS.excluded(settings, business, handle.replace(/[._]/g, ' '))) continue;
      out.set(handle.toLowerCase(), { business, instagram: handle, phone: AS.pickPhone(AS.phonesIn(`${r.text || ''}`)), website: null, source: 'found' });
    }
    return [...out.values()];
  };
  /** The UAE number to message: a mobile first, since that is where WhatsApp usually is. */
  AS.pickPhone = (phones) => phones.find((p) => /^\+9715/.test(p)) || phones.find((p) => p.startsWith('+971')) || '';

  /** What Meta's API says about them, onto the business: null when they are not worth messaging. */
  AS.withInstagram = (found, info, settings, now = Date.now()) => {
    if (!info.lastPostAt || now - info.lastPostAt > settings.activeDays * DAY) return null;
    const linkPhone = AS.waLinkPhone(info.link);
    const site = !!info.link && !/(^|\/\/|\.)(wa\.me|whatsapp\.com|linktr\.ee|instagram\.com|facebook\.com|tiktok\.com|taplink\.\w+|beacons\.ai|bio\.link|lnk\.bio|maps\.app\.goo\.gl|goo\.gl|maps\.google\.com|g\.co)/i.test(info.link);
    return { ...found, phone: linkPhone || AS.pickPhone(AS.phonesIn(info.bio)) || found.phone, website: site, lastPostAt: info.lastPostAt };
  };

  /* -------------------------------------------------------------- people */
  AS.STATUS = {
    queued: 'Waiting to send',
    waiting: 'Sent, follow up planned',
    done: 'Sent',
    answering: 'Replied, answering now',
    answered: 'Replied, booking link sent',
    replied: 'Replied, over to you',
    later: 'Said not now',
    no: 'Said no',
    talked: 'Already in your chats',
    nowhatsapp: 'Not on WhatsApp',
    check: 'Check this one',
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
      step: 0,
      dueAt: now,
      addedAt: now,
      sent: [], // { at, key, text }
      answers: [], // the answers they already got: each one is given once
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
        phone: cols.phone.map((i) => AS.waLinkPhone(r[i]) || AS.phonesIn(r[i])[0] || AS.phone(r[i])).find(Boolean) || '',
        business: get(r, 'business'),
        firstName: get(r, 'firstName'),
        instagram: handleOf(get(r, 'instagram')),
        website: get(r, 'website') ? true : null, // an empty cell is not proof that they have none
      }));
    }
    return rows.map((r) => {
      const at = r.findIndex((f) => AS.waLinkPhone(f) || AS.phonesIn(f).length || AS.phone(f));
      if (at < 0) return { phone: '', business: r.join(' ') };
      const phone = AS.waLinkPhone(r[at]) || AS.phonesIn(r[at])[0] || AS.phone(r[at]);
      const rest = latinDigits(r[at]).replace(NUMBER, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/^[\d\s().+-]+$/, '').replace(/[\s:|,-]+$/, '').trim();
      return { phone, business: r.filter((f, i) => i !== at && f).find((f) => !/^https?:/.test(f)) || rest };
    });
  };

  /** Adds people, leaving out anyone here already or messaged before (`seen` outlives a deleted person). */
  AS.add = (people, seen, list, settings, now = Date.now()) => {
    const out = { added: 0, known: 0, bad: 0 };
    const next = { ...people };
    const handles = new Set(Object.values(people).map((p) => p.instagram.toLowerCase()));
    for (const p of list) {
      const person = AS.person(p, settings, now + out.added);
      const handle = person ? person.instagram.toLowerCase() : '';
      if (!person) out.bad++;
      else if (next[person.id] || seen[person.phone] || (handle && (handles.has(handle) || seen['@' + handle]))) out.known++;
      else (next[person.id] = person), handles.add(handle), out.added++;
    }
    return { people: next, ...out };
  };

  /* ------------------------------------------------------- who, and when */
  AS.dayKey = (t) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

  AS.inHours = (settings, t) => {
    const d = new Date(t);
    const m = d.getHours() * 60 + d.getMinutes();
    return settings.days.includes(d.getDay()) && m >= minutes(settings.from) && m < minutes(settings.to);
  };

  /** Follow ups that are due go first (they were promised a date), then the longest waiting. */
  AS.next = (people, now, followUps = 2) =>
    Object.values(people)
      .filter((p) => ['queued', 'waiting'].includes(p.status) && p.dueAt <= now && p.step <= followUps)
      .sort((a, b) => (b.step > 0) - (a.step > 0) || a.dueAt - b.dueAt)[0] || null;

  /** Why nothing should be sent right now, or ''. */
  AS.waitReason = ({ settings, people, sentToday, nextAt, now }) => {
    if (!settings.days.length) return 'No sending days are ticked in Settings';
    if (!AS.inHours(settings, now)) return `Outside sending hours (${settings.from} to ${settings.to})`;
    if (sentToday >= settings.perDay) return `Today's ${settings.perDay} are sent. Back tomorrow`;
    if (!AS.next(people, now, settings.followUps)) return settings.find ? 'Looking for more businesses' : 'Nobody left to message. Add more, or turn Find on in Settings';
    if (nextAt > now) return 'Waiting before the next message';
    return '';
  };

  AS.gap = (settings, random = Math.random()) => Math.round((settings.gapMin + (settings.gapMax - settings.gapMin) * random) * MIN);

  /** The person after what happened on WhatsApp. `key` is the message that was sent. */
  AS.after = (person, result, settings, now = Date.now()) => {
    const p = { ...person, sent: [...person.sent], answers: [...(person.answers || [])], error: '' };
    if (result.kind === 'sent' || result.kind === 'unsure') {
      p.sent.push({ at: now, key: result.key, text: result.text });
      p.looks = [now + 3 * HOUR, now + DAY]; // their chat is opened then too, in case the chat list missed a reply
      const step = AS.STEPS.indexOf(result.key);
      if (step < 0) p.answers.push(result.key);
      if (result.kind === 'unsure') return { ...p, status: 'check', error: "WhatsApp didn't confirm it. Look at the chat before you message them again" };
      if (step < 0) return { ...p, status: 'answered' };
      if (step < settings.followUps) return { ...p, status: 'waiting', dueAt: now + settings.followDays[step] * DAY, step: step + 1 };
      return { ...p, status: 'done' };
    }
    if (result.kind === 'reply') {
      p.reply = (result.replies || []).join('\n').slice(0, 500);
      p.replyAt = now;
      const means = AS.readReply(result.replies || []);
      if (means === 'auto') return { ...p, reply: person.reply || '' }; // their greeting message: the plan goes on
      if (means === 'no' || means === 'later') return { ...p, status: means };
      if (means === 'other' || !settings.autoReply || p.answers.includes(means)) return { ...p, status: 'replied' };
      return { ...p, status: 'answering', answer: means };
    }
    if (result.kind === 'talked' || result.kind === 'nowhatsapp') return { ...p, status: result.kind };
    if (result.kind === 'human') return { ...p, status: 'replied', human: true }; // you wrote to them yourself: the chat is yours
    if (result.kind === 'lost') return { ...p, status: 'check', error: "The earlier message isn't in the chat any more, so no follow up was sent" };
    return p;
  };

  /** People whose chat to open: a reply in WhatsApp's chat list (by number or name), or a planned look. */
  const LISTENING = ['waiting', 'done', 'answered', 'replied', 'later', 'check'];
  AS.repliesIn = (chats, people, now = Date.now()) => {
    const list = Object.values(people).filter((p) => p.sent.length && !p.human && LISTENING.includes(p.status));
    const byPhone = new Map(list.map((p) => [p.phone, p]));
    const byName = new Map(list.filter((p) => p.business).map((p) => [p.business.toLowerCase(), p]));
    const out = [];
    for (const c of chats || []) {
      const p = byPhone.get(AS.phone(c.title)) || byName.get(String(c.title || '').replace(/^~/, '').trim().toLowerCase());
      if (p && c.theirs && c.preview !== p.peek) out.push({ id: p.id, preview: c.preview });
    }
    for (const p of list) if (p.looks && p.looks[0] <= now && !out.some((o) => o.id === p.id)) out.push({ id: p.id, preview: p.peek, look: true });
    return out;
  };
})();
