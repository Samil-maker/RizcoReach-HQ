// Study Lock: the full page screens (study home, search, closed pages, the study session cover). They live in a
// shadow root on top of the page, so the site's own styles can't reach them and theirs can't reach the site.
(() => {
  const S = globalThis.StudyLock;

  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap {
  --bg: #f6f3ee; --ink: #1c1b19; --body: #3a3833; --muted: #6b675f; --line: #e4dfd5; --card: #ffffff;
  --field: #fbfaf7; --accent: #2f5d50; --accent-hover: #264c41; --accent-ink: #ffffff; --tint: #e3ece7;
  position: fixed; inset: 0; overflow: auto; display: flex;
  background: var(--bg); color: var(--ink);
  font: 15px/1.55 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif;
  -webkit-font-smoothing: antialiased; text-align: left;
}
@media (prefers-color-scheme: dark) {
  .wrap {
    --bg: #161715; --ink: #f2f0eb; --body: #d6d3cc; --muted: #9b978e; --line: #2d2f2b; --card: #1e201d;
    --field: #191a18; --accent: #7fb7a3; --accent-hover: #95c7b4; --accent-ink: #10211b; --tint: #20302a;
  }
}
.inner { margin: auto; width: min(600px, calc(100% - 48px)); padding: 64px 0; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 56px; }
.mark { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 650; color: var(--accent); }
.lock-icon { display: inline-flex; }
.pill {
  display: inline-flex; align-items: center; gap: 8px; padding: 5px 12px; border-radius: 999px;
  background: var(--tint); color: var(--accent); font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums;
}
.dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.label { margin: 0 0 10px; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
h1 { margin: 0 0 14px; font-size: 32px; line-height: 1.15; font-weight: 700; letter-spacing: -0.015em; }
p { margin: 0 0 6px; color: var(--body); }
.muted { color: var(--muted); }
.strong { color: var(--ink); font-weight: 600; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 32px; }
.btn {
  appearance: none; display: inline-flex; align-items: center; justify-content: center; min-height: 40px;
  padding: 0 18px; border-radius: 10px; border: 1px solid transparent; font: inherit; font-weight: 650;
  text-decoration: none; cursor: pointer; white-space: nowrap;
}
.btn.primary { background: var(--accent); color: var(--accent-ink); }
.btn.primary:hover { background: var(--accent-hover); }
.btn.secondary { background: transparent; color: var(--ink); border-color: var(--line); }
.btn.secondary:hover { background: var(--card); }
.btn:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.clock {
  margin: 4px 0 24px; font-size: 96px; line-height: 1; font-weight: 650; letter-spacing: -0.035em;
  font-variant-numeric: tabular-nums;
}
.cards { display: grid; gap: 12px; margin-top: 36px; }
.card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 20px; }
.card h2 { margin: 0; font-size: 18px; line-height: 1.3; font-weight: 650; }
.handle { margin-top: 2px; font-size: 13px; color: var(--muted); }
.links { display: flex; flex-wrap: wrap; gap: 6px 20px; margin: 14px 0 16px; }
.links a { color: var(--accent); font-weight: 650; text-decoration: none; }
.links a:hover { text-decoration: underline; }
form { display: flex; gap: 8px; margin: 0; }
input {
  flex: 1; min-width: 0; min-height: 40px; padding: 0 12px; font: inherit; color: var(--ink);
  background: var(--field); border: 1px solid var(--line); border-radius: 10px;
}
input::placeholder { color: var(--muted); }
input:focus { outline: 2px solid var(--accent); outline-offset: -1px; border-color: transparent; }
.checking { margin: auto; color: var(--muted); font-size: 14px; }
@media (max-width: 520px) { .clock { font-size: 64px; } h1 { font-size: 26px; } }
`;

  const { h } = S;

  let host = null;
  let root = null;
  let view = null;
  let current = null;
  let ticker = null;
  let savedOverflow = null;

  /** While a screen is up, the page under it hears no keys (YouTube's play and seek shortcuts). Typing, Tab and
   *  Enter inside the screen still work: those are the browser's default actions, which this doesn't cancel. */
  function swallowKeys(e) {
    if (current && current.kind !== 'checking') e.stopImmediatePropagation();
  }
  // Registered now, at document start, so it runs before any listener the page adds later.
  for (const type of ['keydown', 'keypress', 'keyup']) window.addEventListener(type, swallowKeys, true);

  function mount() {
    if (!host) {
      host = document.createElement('study-lock-screen');
      host.setAttribute('style', 'all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; display: block !important;');
      root = host.attachShadow({ mode: 'open' });
      root.append(h('style', {}, CSS));
      view = h('div', { class: 'wrap' });
      root.append(view);
    }
    const parent = document.documentElement || document;
    if (!host.isConnected) {
      if (document.documentElement) parent.append(host);
      else document.addEventListener('readystatechange', mount, { once: true });
    }
    if (document.documentElement && savedOverflow === null) {
      savedOverflow = document.documentElement.style.getPropertyValue('overflow');
      document.documentElement.style.setProperty('overflow', 'hidden', 'important');
    }
  }

  function topRow(session) {
    return h(
      'div',
      { class: 'top' },
      h('span', { class: 'mark' }, S.lockIcon(16), 'Study Lock'),
      S.isActive(session) ? h('span', { class: 'pill' }, h('span', { class: 'dot' }), h('span', { 'data-left': '' }, S.formatLeft(session.endsAt - Date.now())), ' left') : null,
    );
  }

  function channelCard(c, query = '') {
    const input = h('input', { type: 'search', name: 'q', placeholder: `Search ${S.channelLabel(c)}`, value: query, 'aria-label': `Search ${S.channelLabel(c)}` });
    return h(
      'div',
      { class: 'card' },
      h('h2', {}, S.channelLabel(c)),
      c.handle ? h('div', { class: 'handle' }, '@' + S.normHandle(c.handle)) : null,
      h(
        'div',
        { class: 'links' },
        h('a', { href: S.channelPath(c, 'videos') }, 'Videos'),
        h('a', { href: S.channelPath(c, 'playlists') }, 'Playlists'),
        h('a', { href: S.channelPath(c, 'streams') }, 'Live classes'),
      ),
      h(
        'form',
        {
          onsubmit: (e) => {
            e.preventDefault();
            const q = input.value.trim();
            if (q) location.href = 'https://www.youtube.com' + S.channelPath(c, 'search') + '?query=' + encodeURIComponent(q);
          },
        },
        input,
        h('button', { class: 'btn secondary', type: 'submit' }, 'Search'),
      ),
    );
  }

  const homeButton = (label = 'Go to study home') => h('a', { class: 'btn primary', href: 'https://www.youtube.com/', 'data-primary': '' }, label);
  const backButton = () => (history.length > 1 ? h('button', { class: 'btn secondary', type: 'button', onclick: () => history.back() }, 'Go back') : null);

  function build(kind, d) {
    const names = S.listNames(d.channels);
    if (kind === 'checking') return [h('div', { class: 'checking' }, 'Checking the channel…')];
    if (kind === 'home' || kind === 'search') {
      const searching = kind === 'search';
      const head = searching
        ? [h('p', { class: 'label' }, 'Search'), h('h1', {}, 'YouTube search is closed'), h('p', {}, 'It mixes in videos from every channel. Search inside one of your study channels instead.')]
        : [
            h('p', { class: 'label' }, 'Study home'),
            h('h1', {}, 'Your study channels'),
            h('p', {}, 'Everything else on YouTube is closed.'),
            S.isActive(d.session)
              ? h('p', { class: 'muted' }, `Study session until ${S.formatClock(d.session.endsAt)}.`)
              : h('p', { class: 'muted' }, 'Start a study session from the Study Lock button in the toolbar to close every other website too.'),
          ];
      const cards = d.channels.length
        ? d.channels.map((c) => channelCard(c, searching ? d.query : ''))
        : [h('div', { class: 'card' }, h('p', {}, 'No study channels yet. Add them on the Study Lock settings page.'))];
      return [topRow(d.session), ...head, h('div', { class: 'cards' }, cards)];
    }
    if (kind === 'guard') {
      return [
        topRow(null),
        h('p', { class: 'label' }, 'Study session'),
        h('div', { class: 'clock', 'data-left': '' }, S.formatLeft(d.session.endsAt - Date.now())),
        h('p', {}, h('span', { class: 'strong' }, d.host || 'This site'), ` is closed until ${S.formatClock(d.session.endsAt)}.`),
        h('p', { class: 'muted' }, `Only ${names} on YouTube are open.`),
        h('div', { class: 'actions' }, homeButton('Open study home')),
      ];
    }
    // kind === 'blocked'
    const who = d.ownerName || (d.owner && d.owner.handle ? '@' + d.owner.handle : 'another channel');
    let title = 'Not on your study list';
    let lines = [];
    let actions = [homeButton(), backButton()];
    if (d.reason === 'video') lines = [h('p', {}, 'This video is from ', h('span', { class: 'strong' }, who), '.')];
    else if (d.reason === 'playlist') lines = [h('p', {}, 'This playlist is from ', h('span', { class: 'strong' }, who), '.')];
    else if (d.reason === 'channel') lines = [h('p', {}, h('span', { class: 'strong' }, who), ' isn’t one of your study channels.')];
    else if (d.reason === 'unknown') {
      title = 'Couldn’t check this video';
      lines = [h('p', {}, 'Study Lock couldn’t tell which channel made it, so it stays closed. This can happen when the connection drops.')];
      actions = [h('button', { class: 'btn primary', type: 'button', 'data-primary': '', onclick: () => d.onRetry && d.onRetry() }, 'Try again'), h('a', { class: 'btn secondary', href: 'https://www.youtube.com/' }, 'Go to study home')];
    } else {
      title = 'This part of YouTube is closed';
      lines = [h('p', {}, 'The home feed, Shorts, subscriptions and trending stay closed.')];
    }
    return [
      topRow(d.session),
      h('p', { class: 'label' }, 'Closed'),
      h('h1', {}, title),
      ...lines,
      h('p', { class: 'muted' }, `Videos, playlists and channel pages from ${names} still open.`),
      h('div', { class: 'actions' }, actions),
    ];
  }

  function tick() {
    const d = current && current.data;
    if (!d || !d.session) return stopTicker();
    const left = d.session.endsAt - Date.now();
    if (left <= 0) {
      stopTicker();
      if (d.onEnd) d.onEnd();
      else show(current.kind, { ...d, session: null });
      return;
    }
    for (const el of root.querySelectorAll('[data-left]')) el.textContent = S.formatLeft(left);
  }

  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = null;
  }

  /** Puts a screen over the page. kind: home, search, blocked, guard or checking. */
  function show(kind, data = {}) {
    const d = { channels: [], session: null, ...data };
    const sameScreen = current && current.kind === kind && current.data.reason === d.reason;
    current = { kind, data: d };
    mount();
    view.replaceChildren(...[].concat(kind === 'checking' ? build(kind, d) : h('div', { class: 'inner' }, build(kind, d))));
    stopTicker();
    if (S.isActive(d.session)) ticker = setInterval(tick, 1000);
    if (!sameScreen && kind !== 'checking') {
      const first = root.querySelector('[data-primary]');
      if (first) first.focus({ preventScroll: true, focusVisible: false }); // ring only once the keyboard is used
    }
  }

  function hide() {
    current = null;
    stopTicker();
    if (host && host.isConnected) host.remove();
    if (document.documentElement && savedOverflow !== null) {
      if (savedOverflow) document.documentElement.style.setProperty('overflow', savedOverflow);
      else document.documentElement.style.removeProperty('overflow');
    }
    savedOverflow = null;
  }

  globalThis.StudyLockScreen = { show, hide, isShown: () => !!current, kind: () => current && current.kind };
})();
