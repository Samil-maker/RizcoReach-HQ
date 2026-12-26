/* Auto Sender: the worker that runs it. Every half minute it looks at what is next: message the next business, or
   search for more. One WhatsApp chat at a time, in its own window, on your own WhatsApp Web. Each business gets three
   messages and nothing after that: what they answer is yours. A number that isn't on WhatsApp is skipped. A warning
   or a login page on WhatsApp stops the sending and tells you: it never tries to get past it, and it never sends the
   same message twice. */
importScripts('lib/core.js');

const WA = 'https://web.whatsapp.com/';
const OPEN_LIMIT = 3 * 60000; // a chat in which nothing happened for this long has gone wrong
const SKIP_GAP = 15000; // before the next one, after a number that got no message
const SEARCH_LIMIT = 60000;
const SEARCH_GAP = [90000, 210000];
const local = chrome.storage.local;
const now = () => Date.now();

/* ------------------------------------------------------------- state */
let chain = Promise.resolve();
/** One change to the saved state at a time. */
const locked = (fn) => {
  const p = chain.then(fn);
  chain = p.catch((e) => console.warn('Auto Sender:', e));
  return p;
};
async function load() {
  const s = await local.get(['settings', 'people', 'seen', 'run', 'find', 'searches']);
  return {
    settings: AS.settings(s.settings),
    people: s.people || {},
    seen: s.seen || {}, // everyone ever messaged or removed, by number and @handle, so nobody is messaged twice
    run: { on: false, nextAt: 0, tabId: null, job: null, alert: '', note: '', sent: {}, slow: 0, doubts: 0, pauseUntil: 0, ...(s.run || {}) },
    find: { nextAt: 0, job: null, alert: '', note: '', fails: 0, count: {}, ...(s.find || {}) },
    searches: s.searches || {},
  };
}
const save = (s, ...keys) => local.set(Object.fromEntries(keys.map((k) => [k, s[k]])));
const remember = (s, p) => {
  s.seen[p.phone] = now();
  if (p.instagram) s.seen['@' + p.instagram.toLowerCase()] = now();
};
/** What version 1 saved, once. Every change waits for it (see `locked`). */
const upgrade = async () => {
  const s = await local.get(['version', 'settings', 'people', 'run']);
  if (s.version === 2) return;
  if (s.settings || s.people) await local.set({ ...AS.upgrade(s), run: { ...(s.run || {}), on: false, job: null, alert: '', note: '', test: '' } });
  await local.set({ version: 2 });
};
locked(upgrade);
const today = () => AS.dayKey(now());
const bump = (counts) => ({ [today()]: (counts[today()] || 0) + 1 }); // only today's count matters

function notify(title, message) {
  chrome.notifications.create({ type: 'basic', iconUrl: chrome.runtime.getURL('icons/icon-128.png'), title, message });
}
function badge(s) {
  chrome.action.setBadgeText({ text: s.run.alert || s.find.alert ? '!' : s.run.on ? String(s.run.sent[today()] || 0) : '' });
  chrome.action.setBadgeBackgroundColor({ color: s.run.alert ? '#d93025' : s.find.alert ? '#b06000' : '#1a7f37' });
}
/** Stops sending and says why. Only you start it again. */
function halt(s, text) {
  Object.assign(s.run, { on: false, alert: text, note: '' });
  notify('Auto Sender stopped', text);
}

/* --------------------------------------------------- WhatsApp's window */
async function waTab(s) {
  if (s.run.tabId) {
    const t = await chrome.tabs.get(s.run.tabId).catch(() => null);
    if (t && (t.url || t.pendingUrl || '').startsWith(WA)) return t;
  }
  // WhatsApp Web works in one tab only, so a tab you have open already is the one used, in a window of its own.
  const [open] = await chrome.tabs.query({ url: WA + '*' });
  if (open) {
    const win = await chrome.windows.get(open.windowId, { populate: true });
    if (win.tabs.length > 1) await chrome.windows.create({ tabId: open.id, focused: false, width: 1000, height: 760 });
    s.run.tabId = open.id;
    return open;
  }
  const win = await chrome.windows.create({ url: WA, focused: false, width: 1000, height: 760 });
  s.run.tabId = win.tabs[0].id;
  return win.tabs[0];
}
const ask = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => null);

/** Opens the chat. The page script (content/whatsapp.js) does the rest: it looks at the chat before a word is typed. */
async function startJob(s, tab, job) {
  s.run.job = { ...job, no: now(), startedAt: now(), phase: 'opening' };
  await save(s, 'run', 'people');
  const text = job.link ? `&text=${encodeURIComponent(job.blocks[job.at])}` : ''; // WhatsApp's own way to fill in a message, when pasting it didn't work
  await chrome.tabs.update(tab.id, { url: `${WA}send?phone=${job.phone.slice(1)}${text}`, active: true, autoDiscardable: false });
}

/* ---------------------------------------------------------- each turn */
const tick = () => locked(turn);
let soon = 0;
/** Another turn in a few seconds, without waiting for the half minute alarm. */
const tickIn = (ms) => {
  clearTimeout(soon);
  soon = setTimeout(tick, ms);
};

async function turn() {
  const s = await load();
  const t = now();
  const open = s.run.on && AS.openDay(s.settings, t);
  if (open) chrome.power.requestKeepAwake('system');
  else chrome.power.releaseKeepAwake();
  badge(s);

  if (s.find.job && t - s.find.job.startedAt > SEARCH_LIMIT) await searchDone(s, { error: 'Google did not answer' });
  if (s.run.job) {
    if (t - s.run.job.startedAt > OPEN_LIMIT) await jobDone(s, { kind: 'slow' });
    return;
  }
  if (!s.run.on || t < s.run.pauseUntil) return;
  const next = AS.next(s.people);
  if (!next && !s.settings.find) {
    Object.assign(s.run, { on: false, note: 'Finished. Everyone on your list has been messaged' });
    notify('Your list is finished', 'Everyone on it has been messaged. Add more and press Start to go on');
    badge(s);
    return save(s, 'run');
  }
  const wait = AS.waitReason({ ...s, sentToday: s.run.sent[today()] || 0, nextAt: s.run.nextAt, now: t });
  if (!open && wait) {
    s.run.note = wait;
    return save(s, 'run');
  }

  const tab = await waTab(s);
  const view = await ask(tab.id, { type: 'look' }); // null while WhatsApp is still loading
  if (view && view.stop) {
    halt(s, view.stop);
    badge(s);
    return save(s, 'run');
  }
  if (view && view.typing) {
    s.run.note = "You're typing in WhatsApp. Waiting until you're done";
    return save(s, 'run');
  }
  if (!wait) {
    if (!AS.unfinished(next)) next.blocks = AS.messagesFor(next, s.settings, t); // kept, so what is left goes out as it was written
    s.run.note = `Messaging ${next.business || AS.showPhone(next.phone)}`;
    return startJob(s, tab, { id: next.id, phone: next.phone, kind: 'send', blocks: next.blocks, at: next.out, doubt: next.doubt, link: !!next.link });
  }
  s.run.note = wait;
  await maybeSearch(s, tab);
  await save(s, 'run', 'people', 'find');
}

/* ------------------------------------------------ what WhatsApp answered */
async function jobDone(s, result) {
  const job = s.run.job;
  s.run.job = null;
  // Send was pressed and the page can't say what became of it: the message may be out, so it is never pressed again.
  if (job.phase === 'sending' && !result.safe && ['slow', 'part'].includes(result.kind)) result = { kind: 'unsure' };
  if (job.kind === 'test') return testDone(s, job, result);
  const p = s.people[job.id];
  if (!p) return save(s, 'run');
  const name = p.business || AS.showPhone(p.phone);
  if (result.safe) p.doubt = false;
  p.link = false;
  p.error = '';

  switch (result.kind) {
    case 'sent':
      p.status = 'done';
      s.run.doubts = 0;
      s.run.nextAt = now() + AS.gap(s.settings);
      if (result.warning) halt(s, result.warning);
      break;
    case 'talked':
    case 'nowhatsapp':
      p.status = result.kind;
      remember(s, p);
      s.run.slow = 0;
      s.run.nextAt = now() + SKIP_GAP;
      break;
    case 'unsure':
      if (!job.doubt) {
        p.doubt = true; // the chat is opened again first, to see if it is there
        break;
      }
      p.status = 'check';
      p.error = `WhatsApp didn't show message ${p.out + 1} of 3 as sent. Open the chat to see`;
      s.run.nextAt = now() + AS.gap(s.settings);
      if (++s.run.doubts >= 3) halt(s, "WhatsApp didn't show the last three messages as sent. Look at the WhatsApp window, then press Start");
      break;
    case 'busy': // you clicked or typed in the WhatsApp window: you go first
      s.run.pauseUntil = now() + 20000;
      break;
    case 'stop':
      halt(s, result.stop);
      break;
    case 'part':
    case 'slow':
      if (result.kind === 'part' && !job.link) {
        p.link = true;
        break;
      }
      s.run.slow++;
      if (s.run.slow >= 3) halt(s, "WhatsApp Web isn't opening chats. Check the internet and the WhatsApp window, then press Start");
      break;
  }
  if (p.status !== 'queued') delete p.blocks;
  await save(s, 'run', 'people', 'seen');
  badge(s);
  if (s.run.on) tickIn(1500);
}

async function testDone(s, job, result) {
  if (result.kind === 'part' && !job.link) return startJob(s, await waTab(s), { ...job, link: true });
  s.run.test = { sent: 'Sent. Check your phone', nowhatsapp: 'That number is not on WhatsApp', busy: "Leave the WhatsApp window alone while it's sending, then try again" }[result.kind] || result.stop || 'It could not be confirmed. Look at the WhatsApp window';
  return save(s, 'run');
}

/* ------------------------------------------------------------- finding */
/** Looks for more businesses while fewer than a day's worth are waiting. */
async function maybeSearch(s, tab) {
  const { settings, find } = s;
  if (!settings.find || find.job || find.alert || now() < find.nextAt) return;
  if (Object.values(s.people).filter((p) => p.status === 'queued').length >= settings.perDay) return;
  if ((find.count[today()] || 0) >= settings.searchesPerDay) {
    find.note = `Today's ${settings.searchesPerDay} searches are done`;
    return;
  }
  const search = AS.nextSearch(settings, s.searches, now());
  if (!search) {
    find.note = 'Every kind and area has been searched. Add more in Settings';
    return;
  }
  const t = await chrome.tabs.create({ windowId: tab.windowId, url: 'about:blank', active: false });
  find.job = { ...search, tabId: t.id, startedAt: now() };
  find.count = bump(find.count);
  find.note = `Searching: ${search.kind}, ${search.area}`;
  await save(s, 'find');
  await chrome.tabs.update(t.id, { url: AS.searchUrl(search) });
}

async function searchDone(s, { results, blocked, error }) {
  const { find, settings } = s;
  const job = find.job;
  find.job = null;
  find.nextAt = now() + SEARCH_GAP[0] + Math.random() * (SEARCH_GAP[1] - SEARCH_GAP[0]);
  chrome.tabs.remove(job.tabId).catch(() => {});
  if (blocked) {
    find.alert = `${blocked}. Finding is paused, sending goes on. Open Google yourself, then press Search again`;
    notify('Finding is paused', find.alert);
  } else if (error) {
    find.fails++;
    if (find.fails >= 3) find.alert = `${error}, three times in a row. Check the internet, then press Search again`;
  } else {
    find.fails = 0;
    let found = AS.readResults(results, settings);
    if (settings.igToken && settings.igAccountId) found = await checkInstagram(s, found);
    const got = AS.add(s.people, s.seen, found.filter((f) => f.phone), settings, now());
    s.people = got.people;
    const m = s.searches[job.key] || { runs: 0 };
    s.searches[job.key] = { at: now(), runs: m.runs + 1, added: got.added };
    find.note = `Last search: ${job.kind}, ${job.area}, ${got.added} new`;
  }
  await save(s, 'find', 'people', 'searches');
  badge(s);
}

/* ------------------------------------ Meta's official Instagram API (optional) */
async function graph(path, params) {
  const u = new URL(`https://graph.facebook.com/v23.0/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(20000) });
    const data = await res.json().catch(() => ({}));
    if (data.error) return { error: data.error.message || 'Meta answered with an error', code: data.error.code, sub: data.error.error_subcode };
    return res.ok ? data : { error: `Meta answered ${res.status}` };
  } catch (e) {
    return { error: `Meta did not answer (${e.message})` };
  }
}
const lookup = (settings, handle) =>
  graph(settings.igAccountId, { access_token: settings.igToken, fields: `business_discovery.username(${handle}){biography,website,media_count,media.limit(3){timestamp}}` });
const time = (t) => Date.parse(String(t || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) || 0;

/** Keeps the businesses that posted lately and often enough, with the number and link from their bio. */
async function checkInstagram(s, found) {
  const out = [];
  const have = new Set(Object.values(s.people).map((p) => p.instagram.toLowerCase()));
  for (const f of found) {
    if (s.seen['@' + f.instagram.toLowerCase()] || have.has(f.instagram.toLowerCase())) continue;
    const r = await lookup(s.settings, f.instagram);
    if (r.error) {
      // 100, 110: not a business account, or gone. Anything else is about the token or a limit.
      if (![100, 110].includes(r.code) || r.sub === 33) {
        s.find.igAlert = `Instagram check is off: ${r.error}`;
        return [...out, ...found.slice(found.indexOf(f))]; // the rest go in on what Google showed
      }
      continue;
    }
    s.find.igAlert = '';
    const b = r.business_discovery || {};
    const posts = ((b.media || {}).data || []).map((m) => time(m.timestamp));
    const kept = AS.withInstagram(f, { bio: b.biography || '', link: b.website || '', lastPostAt: Math.max(0, ...posts), posts: b.media_count }, s.settings, now());
    if (kept && kept.phone) out.push(kept);
  }
  return out;
}

async function connectInstagram({ token, appId, appSecret }) {
  let igToken = String(token || '').trim();
  let igUntil = 0;
  if (!igToken) return { error: 'Paste the access token first' };
  if (appId && appSecret) {
    const long = await graph('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId.trim(), client_secret: appSecret.trim(), fb_exchange_token: igToken });
    if (long.error) return { error: long.error };
    igToken = long.access_token || igToken;
    igUntil = long.expires_in ? now() + long.expires_in * 1000 : 0;
  }
  const pages = await graph('me/accounts', { access_token: igToken, fields: 'instagram_business_account{id,username}' });
  if (pages.error) return { error: pages.error };
  const account = (pages.data || []).map((p) => p.instagram_business_account).find(Boolean);
  if (!account) return { error: 'None of your Facebook pages has an Instagram business account linked' };
  const test = await lookup({ igToken, igAccountId: account.id }, account.username);
  if (test.error) return { error: `Your account reads fine, but looking up a business failed: ${test.error}` };
  await locked(async () => {
    const s = await load();
    Object.assign(s.settings, { igToken, igAccountId: account.id, igUser: account.username, igUntil });
    s.find.igAlert = '';
    await save(s, 'settings', 'find');
  });
  return { username: account.username };
}

/* ------------------------------------------------------------- messages */
/** A chat that is opening and has had nothing sent yet. */
const notStarted = (job) => !!job && job.phase === 'opening' && !job.at && !job.doubt;

const handlers = {
  /* from the WhatsApp page */
  sleep: ({ ms }) => new Promise((r) => setTimeout(() => r(true), Math.min(ms, 5000))), // page timers sleep in a covered window, these don't
  'wa:hello': async (_, sender) => {
    const { run } = await load();
    return run.job && run.job.phase === 'opening' && sender.tab && sender.tab.id === run.tabId ? run.job : null;
  },
  /** Asked right before Send is pressed: from here on that message is never tried again without looking first. */
  'wa:sending': ({ no, at }) =>
    locked(async () => {
      const s = await load();
      const job = s.run.job;
      if (!job || job.no !== no || job.phase === 'sending') return false;
      Object.assign(job, { phase: 'sending', at });
      const p = s.people[job.id];
      if (p) {
        p.doubt = true;
        remember(s, p);
      }
      await save(s, 'run', 'people', 'seen');
      return true;
    }),
  /** WhatsApp shows message `at` in the chat. */
  'wa:out': ({ no, at }) =>
    locked(async () => {
      const s = await load();
      const job = s.run.job;
      if (!job || job.no !== no) return false;
      Object.assign(job, { phase: 'between', at: at + 1, startedAt: now(), link: false });
      s.run.slow = 0;
      const p = s.people[job.id];
      if (p) {
        if (!p.out) s.run.sent = bump(s.run.sent);
        Object.assign(p, { out: at + 1, doubt: false, sent: [...p.sent, { at: now(), text: job.blocks[at] }] });
      }
      await save(s, 'run', 'people');
      badge(s);
      return true;
    }),
  'wa:result': ({ no, result }) =>
    locked(async () => {
      const s = await load();
      if (s.run.job && s.run.job.no === no) await jobDone(s, result);
      return true;
    }),
  /* from the Google page */
  'google:hello': async (_, sender) => {
    const { find } = await load();
    return !!(find.job && sender.tab && sender.tab.id === find.job.tabId);
  },
  'google:results': (msg, sender) =>
    locked(async () => {
      const s = await load();
      if (s.find.job && sender.tab && s.find.job.tabId === sender.tab.id) await searchDone(s, msg);
      tickIn(500);
      return true;
    }),
  /* from the dashboard */
  start: async () => {
    await locked(async () => {
      const s = await load();
      Object.assign(s.run, { on: true, alert: '', note: 'Starting', slow: 0, doubts: 0, pauseUntil: 0 });
      await save(s, 'run');
    });
    tick();
    return true;
  },
  stop: async () => {
    await locked(async () => {
      const s = await load();
      Object.assign(s.run, { on: false, note: '', alert: '' });
      if (notStarted(s.run.job)) s.run.job = null; // the page is told no when it asks. Someone who got the hello gets the rest too
      await save(s, 'run');
      badge(s);
    });
    chrome.power.releaseKeepAwake();
    return true;
  },
  'find:resume': async () => {
    await locked(async () => {
      const s = await load();
      Object.assign(s.find, { alert: '', fails: 0, nextAt: 0 });
      await save(s, 'find');
    });
    tick();
    return true;
  },
  'settings:save': async ({ patch }) => {
    await locked(async () => {
      const s = await load();
      s.settings = AS.settings({ ...s.settings, ...patch });
      await save(s, 'settings');
    });
    tick();
    return true;
  },
  'people:add': ({ list }) =>
    locked(async () => {
      const s = await load();
      const { people, ...count } = AS.add(s.people, s.seen, list, s.settings, now());
      s.people = people;
      await save(s, 'people');
      return count;
    }),
  'person:set': ({ id, status }) =>
    locked(async () => {
      const s = await load();
      const p = s.people[id];
      if (!p || !['done', 'stopped'].includes(status)) return false;
      Object.assign(p, { status, error: '' });
      remember(s, p);
      await save(s, 'people', 'seen');
      return true;
    }),
  /** Takes people off the list. Whoever is being messaged this minute stays. */
  'people:remove': ({ ids }) =>
    locked(async () => {
      const s = await load();
      let removed = 0;
      for (const id of ids) {
        const p = s.people[id];
        if (!p) continue;
        if (s.run.job && s.run.job.id === id) {
          if (!notStarted(s.run.job)) continue;
          s.run.job = null;
        }
        for (const key of [p.phone, p.instagram && '@' + p.instagram.toLowerCase()]) if (key && !s.seen[key]) s.seen[key] = p.sent.length ? now() : 'removed';
        delete s.people[id];
        removed++;
      }
      await save(s, 'people', 'seen', 'run');
      return { removed };
    }),
  test: ({ phone, offer }) =>
    locked(async () => {
      const s = await load();
      const number = AS.phone(phone);
      if (!number) return { error: 'Type your WhatsApp number, for example 050 123 4567' };
      if (s.run.job) return { error: 'Someone is being messaged right now. Try again in a minute' };
      s.run.test = 'Opening WhatsApp';
      const sample = AS.person({ phone: number, business: 'Glow Salon', instagram: 'glowsalon', offer }, s.settings);
      const tab = await waTab(s);
      await startJob(s, tab, { id: 'test', phone: number, kind: 'test', blocks: AS.messagesFor(sample, s.settings, now()), at: 0 });
      return { ok: true };
    }),
  'instagram:connect': connectInstagram,
};
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = handlers[msg && msg.type];
  if (!h || sender.id !== chrome.runtime.id) return false;
  Promise.resolve(h(msg, sender)).then(reply, (e) => reply({ error: String((e && e.message) || e) }));
  return true;
});

/* ------------------------------------------------------------- waking up */
async function openDashboard() {
  const url = chrome.runtime.getURL('dashboard/dashboard.html');
  const [open] = await chrome.tabs.query({ url: url + '*' });
  if (!open) return chrome.tabs.create({ url });
  await chrome.windows.update(open.windowId, { focused: true });
  return chrome.tabs.update(open.id, { active: true });
}
chrome.action.onClicked.addListener(openDashboard);
chrome.alarms.onAlarm.addListener(tick);
const wake = () => chrome.alarms.create('turn', { periodInMinutes: 0.5 });
chrome.runtime.onStartup.addListener(wake); // Chrome was closed: a run that was on goes on
chrome.runtime.onInstalled.addListener(({ reason }) => {
  wake();
  if (reason === 'install') openDashboard();
});
