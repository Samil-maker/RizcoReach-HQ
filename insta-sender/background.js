/* Insta Sender: the worker that runs it. Every half minute it looks at what is next: message the next business, or
   search for more. One Instagram chat at a time, in its own window, from an account on your list in Settings and never
   from another one. Each business gets three messages (one, where Instagram allows no more) and nothing after that:
   what they answer is yours. A warning, a check or a login page on Instagram stops the sending and tells you: it never
   tries to get past it, and it never sends the same message twice. */
importScripts('lib/lists.js', 'lib/core.js');

const IG = 'https://www.instagram.com/';
const OPEN_LIMIT = 3 * 60000; // a chat in which nothing happened for this long has gone wrong
const SKIP_GAP = 60000; // before the next one, after one that got no message
const SEARCH_LIMIT = 60000;
const FEW = 10; // with fewer than this waiting it searches faster
const SEARCH_GAP = { few: [20000, 40000], enough: [60000, 120000] };
const LOG = 40; // searches shown on the dashboard
const local = chrome.storage.local;
const now = () => Date.now();

/* ------------------------------------------------------------- state */
let chain = Promise.resolve();
/** One change to the saved state at a time. */
const locked = (fn) => {
  const p = chain.then(fn);
  chain = p.catch((e) => console.warn('Insta Sender:', e));
  return p;
};
async function load() {
  const s = await local.get(['settings', 'people', 'seen', 'run', 'find', 'searches', 'passed']);
  return {
    settings: AS.settings(s.settings),
    people: s.people || {},
    seen: s.seen || {}, // everyone ever messaged or removed, so nobody is messaged twice
    run: { on: false, nextAt: 0, tabId: null, job: null, alert: '', note: '', sent: {}, slow: 0, doubts: 0, blind: 0, noWay: [], me: '', pauseUntil: 0, ...(s.run || {}) },
    find: { nextAt: 0, job: null, blocked: {}, alert: '', note: '', fails: 0, empty: [], log: [], ...(s.find || {}) },
    searches: s.searches || {},
    passed: s.passed || {}, // pages Meta's API said no to, and when, so they aren't looked up at every search
  };
}
const save = (s, ...keys) => local.set(Object.fromEntries(keys.map((k) => [k, s[k]])));
const remember = (s, p) => (s.seen[p.id] = now());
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
  notify(`Insta Sender stopped${s.run.me ? ` (@${s.run.me})` : ''}`, text);
}

/* -------------------------------------------------- Instagram's window */
async function igTab(s) {
  if (s.run.tabId) {
    const t = await chrome.tabs.get(s.run.tabId).catch(() => null);
    if (t && /^https:\/\/(www\.instagram\.com|ig\.me)\//.test(t.url || t.pendingUrl || '')) return t;
  }
  const win = await chrome.windows.create({ url: IG, focused: false, width: 1100, height: 800 }); // never a tab you have open yourself
  s.run.tabId = win.tabs[0].id;
  return win.tabs[0];
}
const ask = (tabId, msg) => chrome.tabs.sendMessage(tabId, msg).catch(() => null);

/** Opens their page. The page script (content/instagram.js) does the rest: it looks before a word is typed. */
async function startJob(s, tab, job) {
  s.run.job = { ...job, accounts: s.settings.accounts, no: now(), startedAt: now(), phase: 'opening' };
  await save(s, 'run', 'people');
  const url = job.link ? `https://ig.me/m/${job.handle}` : `${IG}${job.handle}/`; // Meta's own link to a chat, when their page has no Message button
  await chrome.tabs.update(tab.id, { url, active: true, autoDiscardable: false });
}

/* ---------------------------------------------------------- each turn */
const NO_ACCOUNTS = 'First write the Instagram accounts you send from, in Settings. Then press Start';
const BLIND = 3 * 60000; // this long without seeing who is logged in, and it stops
/** Found businesses that belong to another of your accounts, for when the list in Settings has changed. */
function dropOthers(s) {
  for (const p of Object.values(s.people)) if (p.source === 'found' && p.status === 'queued' && !AS.unfinished(p) && AS.owner(p.id, s.settings.accounts) !== s.run.me) delete s.people[p.id];
}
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

  if (s.find.job && t - s.find.job.startedAt > SEARCH_LIMIT) await searchDone(s, { error: `${AS.ENGINES[s.find.job.engine].name} did not answer` });
  if (s.run.job) {
    if (t - s.run.job.startedAt > OPEN_LIMIT) await jobDone(s, { kind: 'slow' });
    return;
  }
  if (!s.run.on || t < s.run.pauseUntil) return;
  if (!s.settings.accounts.length) {
    halt(s, NO_ACCOUNTS);
    badge(s);
    return save(s, 'run');
  }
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

  const tab = await igTab(s);
  const view = await ask(tab.id, { type: 'look' }); // null while Instagram is still loading
  if (view && view.stop) {
    halt(s, view.stop);
    badge(s);
    return save(s, 'run');
  }
  if (!view || !view.me) {
    s.run.note = 'Opening Instagram';
    s.run.blind ||= t;
    if (view && tab.url !== IG) await chrome.tabs.update(tab.id, { url: IG }); // its home page shows it best
    if (t - s.run.blind > BLIND) halt(s, "It can't see which Instagram account is logged in, so nothing is sent. Look at the Instagram window, then press Start");
    return save(s, 'run');
  }
  s.run.blind = 0;
  if (!s.settings.accounts.includes(view.me)) {
    halt(s, `Instagram is logged in as @${view.me}, which is not one of your accounts in Settings. Nothing is sent from it. Switch accounts in the Instagram window, then press Start`);
    badge(s);
    return save(s, 'run');
  }
  if (view.me !== s.run.me) {
    s.run.me = view.me;
    dropOthers(s);
    await save(s, 'run', 'people');
    return tickIn(500);
  }
  if (view.typing) {
    s.run.note = "You're typing in Instagram. Waiting until you're done";
    return save(s, 'run');
  }
  if (!wait) {
    if (!AS.unfinished(next)) next.blocks = AS.messagesFor(next, s.settings, t); // kept, so what is left goes out as it was written
    next.blocks ||= [next.text]; // version 1.0
    s.run.note = `Messaging ${next.business || '@' + next.instagram}`;
    const { minPosts, activeDays } = s.settings;
    return startJob(s, tab, { id: next.id, handle: next.instagram, kind: 'send', sure: true, blocks: next.blocks, at: next.out || 0, doubt: next.doubt, link: !!next.link, check: next.source === 'found' && !next.out ? { minPosts, activeDays } : null });
  }
  s.run.note = wait;
  await maybeSearch(s, tab);
  await save(s, 'run', 'people', 'find');
}

/* ----------------------------------------------- what Instagram answered */
async function jobDone(s, result) {
  const job = s.run.job;
  s.run.job = null;
  // Send was pressed and the page can't say what became of it: the message may be out, so it is never pressed again.
  if (job.phase === 'sending' && !result.safe && ['slow', 'part'].includes(result.kind)) result = { kind: 'unsure' };
  if (job.kind === 'test') return testDone(s, job, result);
  const p = s.people[job.id];
  if (!p) return save(s, 'run');
  if (result.safe) p.doubt = false;
  p.link = false;
  p.error = '';

  switch (result.kind) {
    case 'sent':
      Object.assign(p, { status: 'done', doubt: false });
      Object.assign(s.run, { doubts: 0, slow: 0, noWay: [], nextAt: now() + AS.gap(s.settings) });
      break;
    case 'locked':
      await oneOnly(s, p.business || '@' + p.instagram);
    // falls through
    case 'half':
      Object.assign(p, { status: 'half', error: 'The rest can only go once they accept the first. Then it is yours to send' });
      Object.assign(s.run, { slow: 0, noWay: [], nextAt: now() + AS.gap(s.settings) });
      break;
    case 'talked':
    case 'quiet':
    case 'closed':
      p.status = result.kind;
      remember(s, p);
      Object.assign(s.run, { slow: 0, noWay: [], nextAt: now() + SKIP_GAP });
      break;
    case 'failed':
    case 'unsure':
      if (result.kind === 'unsure' && !job.doubt) {
        p.doubt = true; // the chat is opened again first, to see if it is there
        break;
      }
      Object.assign(p, { status: 'check', doubt: false, error: result.kind === 'failed' ? "Instagram said the message wasn't sent. Open the chat to see" : "Instagram didn't show the message as sent. Open the chat to see" });
      s.run.nextAt = now() + AS.gap(s.settings);
      if (++s.run.doubts >= 2) halt(s, "Instagram didn't let the last two messages through. That is often how a limit starts: leave this account to rest for a few days, then press Start");
      break;
    case 'busy': // you clicked or typed in the Instagram window: you go first
      s.run.pauseUntil = now() + 20000;
      break;
    case 'stop':
      halt(s, result.stop);
      break;
    case 'part':
      if (!job.link) {
        p.link = true;
        break;
      }
      Object.assign(p, { status: 'check', error: 'It found no way to message them on Instagram. Open their page to see' });
      s.run.noWay.push(p.id);
      s.run.nextAt = now() + SKIP_GAP;
      if (s.run.noWay.length >= 3) {
        for (const id of s.run.noWay) if (s.people[id]) Object.assign(s.people[id], { status: 'queued', error: '' });
        s.run.noWay = [];
        halt(s, "It couldn't open a chat three times in a row. Instagram's page may have changed: ask for a fix");
      }
      break;
    case 'slow':
      if (++s.run.slow >= 3) halt(s, "Instagram isn't opening. Check the internet and the Instagram window, then press Start");
      break;
  }
  if (p.status !== 'queued') delete p.blocks;
  await save(s, 'run', 'people', 'seen');
  badge(s);
  if (s.run.on) tickIn(1500);
}

/** Instagram took the first message and wants them to accept before the rest. From now on all of it goes in one, so
    nobody else gets a hello and nothing more. */
async function oneOnly(s, who) {
  s.settings.blocks = 'one';
  s.run.tip = `Instagram took only the first message to ${who}: they have to accept before you can send more. So from now on all three go in one message. To try three again, choose it in Settings under Send it as`;
  notify('One message from now on', s.run.tip);
  await save(s, 'settings');
}

async function testDone(s, job, result) {
  if (result.kind === 'part' && !job.link) return startJob(s, await igTab(s), { ...job, link: true });
  if (['sent', 'locked'].includes(result.kind)) s.run.tested = true;
  if (result.kind === 'locked') await oneOnly(s, '@' + job.handle);
  s.run.test =
    { sent: 'Sent. It is under message requests on the other account', locked: 'Only the first message went. From now on all three go in one', talked: 'You already have a chat with that account, so nothing was sent. Try one you never wrote to', closed: "That account can't be messaged", busy: "Leave the Instagram window alone while it's sending, then try again" }[result.kind] || result.stop || 'It could not be confirmed. Look at the Instagram window';
  return save(s, 'run');
}

/* ------------------------------------------------------------- finding */
const waiting = (s) => Object.values(s.people).filter((p) => p.status === 'queued').length;
/** What today's searches came to. */
const findToday = (find) => (find.day && find.day.key === today() ? find.day : { key: today(), searches: 0, seen: 0, added: 0 });
const engineOf = (find) => Object.keys(AS.ENGINES).find((e) => !find.blocked[e]);

/** Looks for more businesses while fewer than a day's worth are waiting. */
async function maybeSearch(s, tab) {
  const { settings, find } = s;
  if (!settings.find || find.job) return;
  const engine = engineOf(find);
  const day = findToday(find);
  const search = engine && now() >= find.nextAt && AS.nextSearch(settings, s.searches, now());
  if (!engine) find.note = 'Paused';
  else if (waiting(s) >= settings.perDay) find.note = `${waiting(s)} are waiting, enough for a day. It searches again when there are fewer`;
  else if (day.searches >= settings.searchesPerDay) find.note = `Today's ${settings.searchesPerDay} searches are done. It goes on tomorrow`;
  else if (now() < find.nextAt) find.note = '';
  else if (!search) find.note = 'Every kind of business has been searched in every area. Add more in Settings';
  else {
    const t = await chrome.tabs.create({ windowId: tab.windowId, url: 'about:blank', active: false });
    find.job = { ...search, engine, tabId: t.id, startedAt: now() };
    find.day = { ...day, searches: day.searches + 1 };
    find.note = '';
    await save(s, 'find');
    await chrome.tabs.update(t.id, { url: AS.searchUrl(search, engine) });
    return;
  }
  await save(s, 'find');
}

/** An engine that wants to know if you're a robot is left alone until you press Search again. The other one goes on. */
function pause(find, engine, why) {
  find.blocked[engine] = why;
  const other = engineOf(find);
  const name = AS.ENGINES[engine].name;
  find.alert = other ? `${why}. It searches with ${AS.ENGINES[other].name} meanwhile. Open ${name} yourself, sort it out there, then press Search again` : `${Object.values(find.blocked).join(', ')}. Finding is paused, sending goes on. Open them yourself, sort it out there, then press Search again`;
  notify(other ? `${name} is paused` : 'Finding is paused', find.alert);
}

const EMPTY = 3;
async function searchDone(s, { results, blocked, error, strange, none }) {
  const { find, settings } = s;
  const job = find.job;
  const { name } = AS.ENGINES[job.engine];
  const line = { at: now(), engine: name, kind: job.kind, area: job.area, page: job.page };
  find.job = null;
  chrome.tabs.remove(job.tabId).catch(() => {});
  if (strange) error = `${name} showed a page it can't read: "${strange}"`;
  if (blocked) {
    line.problem = blocked;
    pause(find, job.engine, blocked);
  } else if (error) {
    line.problem = error;
    if (++find.fails >= 3) {
      find.fails = 0;
      pause(find, job.engine, `${error}, three times in a row`);
    }
  } else {
    find.fails = 0;
    let found = AS.readResults(results, settings, job);
    line.seen = found.length;
    if (settings.igToken && settings.igAccountId) found = await checkInstagram(s, found);
    found = found.filter((f) => AS.owner(f.instagram, settings.accounts) === s.run.me); // the rest is for your other accounts
    const got = AS.add(s.people, s.seen, found, settings, now());
    s.people = got.people;
    Object.assign(line, { mine: found.length, added: got.added });
    const day = findToday(find);
    find.day = { ...day, seen: day.seen + line.seen, added: day.added + line.added };
    s.searches[job.key] = { at: now(), added: got.added };
    // Plain words always find something. "No results" one after the other is an engine that quietly refuses: those
    // searches are kept for later, not taken as done.
    if (!none) find.empty = [];
    else if (!job.page && find.empty.push(job.key) >= EMPTY) {
      for (const key of find.empty) delete s.searches[key];
      find.empty = [];
      pause(find, job.engine, `${name} says it finds nothing, ${EMPTY} times in a row`);
    }
  }
  const [from, to] = waiting(s) < FEW ? SEARCH_GAP.few : SEARCH_GAP.enough;
  find.nextAt = blocked ? now() + 3000 : now() + from + Math.random() * (to - from);
  find.log = [line, ...find.log].slice(0, LOG);
  await save(s, 'find', 'people', 'searches', 'passed');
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
  graph(settings.igAccountId, { access_token: settings.igToken, fields: `business_discovery.username(${handle}){name,website,media_count,media.limit(3){timestamp}}` });
const time = (t) => Date.parse(String(t || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) || 0;

const PASS_AGAIN = 30 * 86400000;
/** Keeps the businesses that posted lately and often enough. */
async function checkInstagram(s, found) {
  const out = [];
  for (const f of found) {
    const handle = f.instagram.toLowerCase();
    if (s.seen[handle] || s.people[handle] || AS.owner(handle, s.settings.accounts) !== s.run.me || now() - (s.passed[handle] || 0) < PASS_AGAIN) continue;
    const r = await lookup(s.settings, f.instagram);
    if (r.error) {
      // 100, 110: not a business account, or gone. Anything else is about the token or a limit.
      if (![100, 110].includes(r.code) || r.sub === 33) {
        s.find.igAlert = `Instagram check is off: ${r.error}`;
        return [...out, ...found.slice(found.indexOf(f))]; // the rest go in on what the search showed
      }
      s.passed[handle] = now();
      continue;
    }
    s.find.igAlert = '';
    const b = r.business_discovery || {};
    const posts = ((b.media || {}).data || []).map((m) => time(m.timestamp));
    const kept = AS.withInstagram(f, { name: b.name, link: b.website || '', lastPostAt: Math.max(0, ...posts), posts: b.media_count }, s.settings, now());
    if (kept) out.push(kept);
    else s.passed[handle] = now();
  }
  return out;
}

/** The token of the Facebook Page an Instagram account belongs to. Meta gives that one no end date when it comes from a
    60 day token, so connecting once is enough. The 60 day one stays when lookups don't work with the Page's. */
async function lookupToken(userToken) {
  const pages = await graph('me/accounts', { access_token: userToken, fields: 'access_token,instagram_business_account{id,username}' });
  if (pages.error) return { error: pages.error };
  const page = (pages.data || []).find((p) => p.instagram_business_account);
  if (!page) return { error: 'None of your Facebook pages has an Instagram business account linked' };
  const { id, username } = page.instagram_business_account;
  let problem = '';
  for (const token of [page.access_token, userToken].filter(Boolean)) {
    const test = await lookup({ igToken: token, igAccountId: id }, username);
    if (!test.error) return { igToken: token, igAccountId: id, igUser: username, lasts: token !== userToken };
    problem = test.error;
  }
  return { error: `Your account reads fine, but looking up a business failed: ${problem}` };
}
const keepToken = (patch) =>
  locked(async () => {
    const s = await load();
    Object.assign(s.settings, patch);
    s.find.igAlert = '';
    await save(s, 'settings', 'find');
  });

async function connectInstagram({ token, appId, appSecret }) {
  let userToken = String(token || '').trim();
  if (!userToken || !appId || !appSecret) return { error: 'Fill in all three boxes' };
  const long = await graph('oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId.trim(), client_secret: appSecret.trim(), fb_exchange_token: userToken });
  if (long.error) return { error: long.error };
  userToken = long.access_token || userToken;
  const { error, lasts, ...found } = await lookupToken(userToken);
  if (error) return { error };
  await keepToken({ ...found, igUntil: lasts || !long.expires_in ? 0 : now() + long.expires_in * 1000 });
  return { username: found.igUser };
}
/* ------------------------------------------------------------- messages */
/** A chat that is opening and has had nothing sent yet. */
const notStarted = (job) => !!job && job.phase === 'opening' && !job.at && !job.doubt;

const handlers = {
  /* from the Instagram page */
  sleep: ({ ms }) => new Promise((r) => setTimeout(() => r(true), Math.min(ms, 5000))), // page timers sleep in a covered window, these don't
  'ig:hello': async (_, sender) => {
    const { run } = await load();
    return run.job && run.job.phase === 'opening' && sender.tab && sender.tab.id === run.tabId ? run.job : null;
  },
  /** Asked right before Send is pressed: from here on that message is never tried again without looking first. */
  'ig:sending': ({ no, at }) =>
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
  /** Instagram shows message `at` in the chat, or took it out of the box. */
  'ig:out': ({ no, at }) =>
    locked(async () => {
      const s = await load();
      const job = s.run.job;
      if (!job || job.no !== no) return false;
      Object.assign(job, { phase: 'between', at: at + 1, startedAt: now(), doubt: false });
      const p = s.people[job.id];
      if (p) {
        if (!p.out) s.run.sent = bump(s.run.sent);
        Object.assign(p, { out: at + 1, doubt: false, sent: [...p.sent, { at: now(), text: job.blocks[at] }] });
        remember(s, p);
      }
      await save(s, 'run', 'people', 'seen');
      badge(s);
      return true;
    }),
  /** Instagram says this chat takes one message until they accept: all of it goes in that one. */
  'ig:join': ({ no }) =>
    locked(async () => {
      const s = await load();
      const job = s.run.job;
      if (!job || job.no !== no || job.at) return false;
      job.blocks = [AS.joined(job.blocks)];
      if (s.people[job.id]) s.people[job.id].blocks = job.blocks;
      await save(s, 'run', 'people');
      return true;
    }),
  'ig:result': ({ no, result }) =>
    locked(async () => {
      const s = await load();
      if (s.run.job && s.run.job.no === no) await jobDone(s, result);
      return true;
    }),
  /* from Google's or Bing's page */
  'search:hello': async (_, sender) => {
    const { find } = await load();
    return !!(find.job && sender.tab && sender.tab.id === find.job.tabId);
  },
  'search:results': (msg, sender) =>
    locked(async () => {
      const s = await load();
      if (!s.find.job || !sender.tab || s.find.job.tabId !== sender.tab.id) return false;
      await searchDone(s, msg);
      tickIn(AS.next(s.people) ? 500 : s.find.nextAt - now());
      return true;
    }),
  /* from the dashboard */
  start: async () => {
    await locked(async () => {
      const s = await load();
      Object.assign(s.run, { on: true, alert: '', note: 'Opening Instagram', slow: 0, doubts: 0, blind: 0, noWay: [], pauseUntil: 0 });
      s.find.nextAt = 0;
      await save(s, 'run', 'find');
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
      Object.assign(s.find, { alert: '', blocked: {}, fails: 0, empty: [], nextAt: 0 });
      await save(s, 'find');
    });
    tick();
    return true;
  },
  'settings:save': async ({ patch }) => {
    await locked(async () => {
      const s = await load();
      if (patch.blocks && patch.blocks !== s.settings.blocks) s.run.tip = '';
      s.settings = AS.settings({ ...s.settings, ...patch });
      if (s.settings.accounts.includes(s.run.me)) dropOthers(s);
      await save(s, 'settings', 'people', 'run');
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
  'tip:ok': () =>
    locked(async () => {
      const s = await load();
      s.run.tip = '';
      await save(s, 'run');
      return true;
    }),
  /** What you say came of it. The same button again takes it back. */
  'person:reply': ({ id, reply }) =>
    locked(async () => {
      const s = await load();
      const p = s.people[id];
      if (!p || !['replied', 'booked'].includes(reply)) return false;
      p.reply = p.reply === reply ? '' : reply;
      await save(s, 'people');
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
        if (!s.seen[id]) s.seen[id] = p.sent.length ? now() : 'removed';
        delete s.people[id];
        removed++;
      }
      await save(s, 'people', 'seen', 'run');
      return { removed };
    }),
  /** Names that never get a message from here: the ones another account or Auto Sender wrote to, for example. */
  'people:skip': ({ list }) =>
    locked(async () => {
      const s = await load();
      const ids = [...new Set(list.map((p) => AS.handle(p.instagram).toLowerCase()).filter(Boolean))];
      for (const id of ids) {
        if (!(s.seen[id] > 0)) s.seen[id] = now();
        const p = s.people[id];
        if (p && p.status === 'queued' && !p.doubt && !(s.run.job && s.run.job.id === id)) p.status = 'stopped';
      }
      await save(s, 'people', 'seen');
      return { skipped: ids.length };
    }),
  test: ({ handle, offer }) =>
    locked(async () => {
      const s = await load();
      const to = AS.handle(handle);
      if (!to) return { error: 'Type the Instagram name of another account of yours, or a friend' };
      if (!s.settings.accounts.length) return { error: 'First write the accounts you send from above, and save' };
      if (s.run.job) return { error: 'Someone is being messaged right now. Try again in a minute' };
      s.run.test = 'Opening Instagram';
      const sample = { ...AS.person({ instagram: to, business: 'Glow Interiors', offer }, s.settings), instagram: to };
      await startJob(s, await igTab(s), { id: 'test', handle: to, kind: 'test', blocks: AS.messagesFor(sample, s.settings, now()), at: 0 });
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
