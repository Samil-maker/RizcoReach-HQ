// Study Lock: the rules every part of the extension shares. Loaded by both content scripts, the popup, the
// settings page and the tests, so it has no imports and puts everything on globalThis.StudyLock.
(() => {
  const ext = globalThis.browser ?? globalThis.chrome;

  /** The channels that open on YouTube until the settings page changes them. */
  const DEFAULT_CHANNELS = [
    { name: 'Rajat Arora', handle: 'rajataroraofficial' },
    { name: 'PW Commerce Wallah Class 12', handle: 'pwcommercewallahclass12' },
  ];

  const DURATIONS = [25, 45, 60, 90, 120];
  const MIN_MINUTES = 5;
  const MAX_MINUTES = 8 * 60;

  /** "@RajatAroraOfficial", "rajataroraofficial" and "%40rajat…" all become "rajataroraofficial". */
  function normHandle(h) {
    if (!h) return '';
    let s = String(h).trim();
    try {
      s = decodeURIComponent(s);
    } catch {
      /* keep it as typed */
    }
    return s.replace(/^@/, '').toLowerCase();
  }

  /** The channel a YouTube link points at: { handle } for /@name links, { id } for /channel/UC… links. */
  function channelFromUrl(href) {
    if (!href) return null;
    let u;
    try {
      u = new URL(href, 'https://www.youtube.com');
    } catch {
      return null;
    }
    const at = u.pathname.match(/^\/@([^/]+)/);
    if (at) return { handle: normHandle(at[1]) };
    const id = u.pathname.match(/^\/channel\/(UC[\w-]{10,})/);
    if (id) return { id: id[1] };
    return null;
  }

  /** What someone typed on the settings page: a channel link, an @handle or a channel ID. Null if it is none. */
  function parseChannelInput(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    if (/^@[^\s/?#]+$/.test(s)) return { handle: normHandle(s) };
    if (/^UC[\w-]{20,}$/.test(s)) return { id: s };
    let u;
    try {
      u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    } catch {
      return null;
    }
    if (!/(^|\.)youtube\.com$/i.test(u.hostname)) return null;
    return channelFromUrl(u.href);
  }

  function sameChannel(a, b) {
    if (!a || !b) return false;
    if (a.handle && b.handle) return normHandle(a.handle) === normHandle(b.handle);
    if (a.id && b.id) return a.id === b.id;
    return false;
  }

  /** True when the channel that made something is on the study list. */
  function isAllowedChannel(owner, channels) {
    return !!owner && (channels || []).some((c) => sameChannel(owner, c));
  }

  /** The kind of YouTube page a link opens, which decides what Study Lock does with it. */
  function classify(href) {
    let u;
    try {
      u = new URL(href);
    } catch {
      return { kind: 'closed' };
    }
    const p = u.pathname.replace(/\/+$/, '') || '/';
    let m;
    if (p === '/') return { kind: 'home' };
    if (p === '/watch') {
      const v = u.searchParams.get('v');
      return v ? { kind: 'video', videoId: v } : { kind: 'closed' };
    }
    // Shorts, live links and embeds play in the normal player, where the channel check runs.
    if ((m = p.match(/^\/(?:shorts|live|embed|v)\/([\w-]{6,})$/))) return { kind: 'redirect', to: '/watch?v=' + m[1] };
    if ((m = p.match(/^\/@([^/]+)/))) return { kind: 'channel', owner: { handle: normHandle(m[1]) } };
    if ((m = p.match(/^\/channel\/(UC[\w-]+)/))) return { kind: 'channel', owner: { id: m[1] } };
    if (p === '/playlist') {
      const list = u.searchParams.get('list');
      return list ? { kind: 'playlist', listId: list } : { kind: 'closed' };
    }
    if (p === '/results') return { kind: 'search', query: u.searchParams.get('search_query') || u.searchParams.get('q') || '' };
    return { kind: 'closed' };
  }

  /** The address of a study channel's page on YouTube, such as its Videos tab. */
  function channelPath(c, tab = '') {
    const base = c.handle ? '/@' + encodeURIComponent(normHandle(c.handle)) : '/channel/' + c.id;
    return tab ? base + '/' + tab : base;
  }

  function channelLabel(c) {
    return (c && c.name) || (c && c.handle ? '@' + normHandle(c.handle) : (c && c.id) || 'Unknown channel');
  }

  /** "A", "A and B", "A, B and C". */
  function listNames(channels) {
    const names = (channels || []).map(channelLabel);
    if (names.length <= 1) return names[0] || 'no channels';
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  function isActive(session, now = Date.now()) {
    return !!(session && typeof session.endsAt === 'number' && session.endsAt > now);
  }

  /** 5025000 ms → "1:23:45", 125000 → "2:05". */
  function formatLeft(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  }

  function formatClock(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  function formatMinutes(min) {
    if (min < 60) return `${min} minutes`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    const hours = h === 1 ? '1 hour' : `${h} hours`;
    return m ? `${hours} ${m} min` : hours;
  }

  async function load() {
    const d = await ext.storage.local.get(['channels', 'session']);
    return {
      channels: Array.isArray(d.channels) ? d.channels : DEFAULT_CHANNELS,
      session: isActive(d.session) ? d.session : null,
    };
  }

  async function startSession(minutes, now = Date.now()) {
    const min = Math.round(Number(minutes));
    if (!(min >= MIN_MINUTES && min <= MAX_MINUTES)) throw new Error(`Pick between ${MIN_MINUTES} and ${MAX_MINUTES} minutes.`);
    const { session } = await load();
    if (session) throw new Error('A study session is already running.');
    const next = { startedAt: now, endsAt: now + min * 60000, minutes: min };
    await ext.storage.local.set({ session: next });
    return next;
  }

  async function saveChannels(channels) {
    const { session } = await load();
    if (session) throw new Error('Channels are locked until your study session ends.');
    await ext.storage.local.set({ channels });
  }

  /** Builds an element: h('a', { href: '/', class: 'btn', onclick: fn }, 'Text', node). Text is never parsed as HTML. */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }

  /** The lock mark used on every screen. Fixed markup, no page or user text. */
  function lockIcon(size = 16) {
    const span = h('span', { class: 'lock-icon', 'aria-hidden': 'true' });
    span.innerHTML =
      `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="7" width="11" height="7.5" rx="2" fill="currentColor"/>` +
      '<path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" stroke-width="1.6"/></svg>';
    return span;
  }

  function onChange(cb) {
    ext.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (changes.channels || changes.session)) cb();
    });
  }

  globalThis.StudyLock = {
    DEFAULT_CHANNELS,
    DURATIONS,
    MIN_MINUTES,
    MAX_MINUTES,
    normHandle,
    channelFromUrl,
    parseChannelInput,
    sameChannel,
    isAllowedChannel,
    classify,
    channelPath,
    channelLabel,
    listNames,
    isActive,
    formatLeft,
    formatClock,
    formatMinutes,
    load,
    startSession,
    saveChannels,
    h,
    lockIcon,
    onChange,
  };
})();
