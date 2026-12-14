// Study Lock on YouTube: only videos, playlists and channel pages from the study channels open. The home page
// becomes the study home, search moves inside the study channels, and every other page is closed.
(() => {
  if (window.top !== window) return;
  const S = globalThis.StudyLock;
  const screen = globalThis.StudyLockScreen;

  let state = { channels: S.DEFAULT_CHANNELS, session: null };
  let loaded = false;
  let seenHref = '';
  let navToken = 0;
  /** allowed: the page plays. checking: asking YouTube who made it. closed: a screen covers it. */
  let verdict = 'checking';
  /** Who made each video and playlist this tab has checked: 'v:<id>' or 'list:<id>' → { handle | id, name }. */
  const owners = new Map();
  const pausedByUs = new Set();

  /* ------------------------------------------------ playback: nothing plays until the page is allowed */
  function pauseAll() {
    for (const m of document.querySelectorAll('video, audio')) {
      if (!m.paused) {
        m.pause();
        pausedByUs.add(m);
      }
    }
  }

  function resumePaused() {
    for (const m of pausedByUs) if (m.isConnected && m.paused) m.play().catch(() => {});
    pausedByUs.clear();
  }

  document.addEventListener(
    'play',
    (e) => {
      evaluate(); // YouTube may have changed the address a moment ago
      if (verdict !== 'allowed' && e.target instanceof HTMLMediaElement) {
        e.target.pause();
        pausedByUs.add(e.target);
      }
    },
    true,
  );

  function allow() {
    verdict = 'allowed';
    screen.hide();
    resumePaused();
  }

  function close(kind, data = {}) {
    verdict = 'closed';
    pauseAll();
    screen.show(kind, { ...state, ...data });
  }

  /* ------------------------------------------------------------------- who made this video or playlist */
  const keyOf = (page) => (page.kind === 'video' ? 'v:' + page.videoId : 'list:' + page.listId);

  /** YouTube's oEmbed answer names the channel behind a video or playlist, whatever page YouTube shows. */
  async function fromOembed(target) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await fetch(location.origin + '/oembed?format=json&url=' + encodeURIComponent(target), { signal: ctl.signal });
      if (!res.ok) return null;
      const data = await res.json();
      const owner = S.channelFromUrl(data.author_url);
      return owner ? { ...owner, name: String(data.author_name || '') } : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Backup for videos oEmbed won't describe (embedding turned off): the channel link on the page itself. */
  function readOwnerFromPage(page) {
    let scope;
    let selector;
    if (page.kind === 'video') {
      scope = document.querySelector('ytd-watch-flexy');
      if (!scope || scope.getAttribute('video-id') !== page.videoId) return null; // still showing the last video
      selector = 'ytd-watch-metadata #owner a[href], #owner ytd-channel-name a[href], ytd-video-owner-renderer a[href]';
    } else {
      scope = document.querySelector('ytd-browse[page-subtype="playlist"]');
      selector = 'ytd-playlist-header-renderer a[href], yt-page-header-renderer a[href], ytd-playlist-byline-renderer a[href]';
    }
    if (!scope) return null;
    for (const a of scope.querySelectorAll(selector)) {
      const owner = S.channelFromUrl(a.getAttribute('href'));
      if (owner) return { ...owner, name: (a.textContent || '').trim() };
    }
    return null;
  }

  function fromPage(page, token) {
    const started = Date.now();
    return new Promise((resolve) => {
      const look = () => {
        if (token !== navToken) return resolve(null);
        const owner = readOwnerFromPage(page);
        if (owner || Date.now() - started > 8000) return resolve(owner);
        setTimeout(look, 250);
      };
      look();
    });
  }

  async function findOwner(page, token) {
    const target =
      page.kind === 'video'
        ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(page.videoId)
        : 'https://www.youtube.com/playlist?list=' + encodeURIComponent(page.listId);
    return (await fromOembed(target)) || (await fromPage(page, token));
  }

  function decide(page, owner) {
    if (S.isAllowedChannel(owner, state.channels)) allow();
    else close('blocked', { reason: page.kind === 'video' ? 'video' : 'playlist', owner, ownerName: owner.name });
  }

  /* -------------------------------------------------------------------------------- the page rules */
  function evaluate(force = false) {
    if (!loaded) return;
    const href = location.href;
    if (href === seenHref && !force) return;
    seenHref = href;
    const token = ++navToken;
    const page = S.classify(href);

    if (page.kind === 'redirect') {
      verdict = 'closed';
      pauseAll();
      location.replace(page.to);
      return;
    }
    if (page.kind === 'home') return close('home');
    if (page.kind === 'search') return close('search', { query: page.query });
    if (page.kind === 'closed') return close('blocked', { reason: 'closed' });
    if (page.kind === 'channel') {
      return S.isAllowedChannel(page.owner, state.channels) ? allow() : close('blocked', { reason: 'channel', owner: page.owner });
    }

    // A video or a playlist: find out which channel made it before anything plays.
    const known = owners.get(keyOf(page));
    if (known) return decide(page, known);
    verdict = 'checking';
    pauseAll();
    const slow = setTimeout(() => {
      if (token === navToken && verdict === 'checking') screen.show('checking');
    }, 300);
    findOwner(page, token).then((owner) => {
      clearTimeout(slow);
      if (token !== navToken) return;
      if (!owner) return close('blocked', { reason: 'unknown', onRetry: () => evaluate(true) });
      owners.set(keyOf(page), owner);
      decide(page, owner);
    });
  }

  // YouTube changes pages without reloading, so watch the address as well as its navigation events.
  document.addEventListener('yt-navigate-finish', () => evaluate());
  window.addEventListener('popstate', () => evaluate());
  setInterval(() => evaluate(), 300);

  S.onChange(async () => {
    state = await S.load();
    evaluate(true);
  });

  S.load().then((s) => {
    state = s;
    loaded = true;
    evaluate();
  });
})();
