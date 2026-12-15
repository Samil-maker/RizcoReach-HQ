/* Lead Hunter: businesses from Google Maps, Google search and Instagram (loaded by background.js, shares its scope).
   1. FIND businesses: preset keywords x areas, searched on Google Maps (the results list shows Google's own
      "Recently opened" label) and on Google (business websites, and Instagram profiles whose bio shows an email).
   2. Their website is checked (down, parked, weak, good), their Instagram is found on Google when nobody listed it,
      then read through Meta's official API (bio email, recent posts, how new the account is), and their Facebook
      page Intro is read for an email.
   Businesses are stored like leads (`lead:p:…`, kind: 'prospect') so the dashboard and the exports work on them. */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (min, max) => min + Math.random() * (max - min);

/* ------------------------------------------------------------- prospects */
function newProspect(id) {
  return Object.assign(newLead(id), { kind: 'prospect', pageId: null, sources: {}, niche: '', area: '', destinationKind: null });
}

// Pure helpers live in lib/prospects.js (unit-tested).
const prospectKeys = (item) => LH.prospectKeys(item);

function mergeProspect(lead, item, ctx) {
  // The first Maps listing names the business; a second listing (a branch) only fills gaps.
  const firstMaps = item.maps && !(lead.sources.maps && lead.sources.maps.placeId);
  if (!lead.pageName || (firstMaps && lead.nameFrom !== 'maps')) {
    lead.pageName = String(item.name || '').trim().slice(0, 160);
    lead.nameFrom = item.source;
  }
  if (ctx.niche && !lead.niche) lead.niche = ctx.niche;
  if (ctx.mode) lead.foundFor = [...new Set([...(lead.foundFor || []), ...[].concat(ctx.mode)])]; // which tab's Find found it
  if (ctx.area && !lead.area) lead.area = ctx.area;
  const kw = (ctx.keyword || '').toLowerCase();
  if (kw && !lead.keywords.includes(kw)) lead.keywords.push(kw);
  const country = ctx.country || 'AE';
  if (!lead.countries.includes(country)) lead.countries.push(country);
  if (item.category && !lead.categories.includes(item.category)) lead.categories.push(item.category);
  if (item.avatar) lead.avatar = item.avatar;
  if (item.maps && item.maps.open) {
    // Google's own label on the listing: the proof they just opened (or are about to).
    const o = item.maps.open;
    LH.addOpenSignal(lead, { kind: o.kind === 'soon' ? 'soon' : 'google', text: o.text, at: now(), openedAt: o.openedAt, opensAt: o.opensAt, url: item.maps.mapsUrl });
    item = { ...item, maps: { ...item.maps } };
    delete item.maps.open;
  }
  // Their Instagram bio saying "now open" is a hint for you, not proof: bios say it for years.
  if (item.instagram && LH.openingWords(item.instagram.bio)) LH.addOpenSignal(lead, { kind: 'bio', text: LH.openingWords(item.instagram.bio), at: now() });
  if (item.maps) {
    const cur = lead.sources.maps;
    if (!cur || !cur.placeId || cur.placeId === item.maps.placeId) lead.sources.maps = { ...(cur || {}), ...item.maps };
    else {
      const fill = Object.fromEntries(Object.entries(item.maps).filter(([k, v]) => v != null && v !== '' && (cur[k] == null || cur[k] === '')));
      lead.sources.maps = { ...cur, ...fill, otherListings: [...new Set([...(cur.otherListings || []), item.maps.placeId])].slice(0, 5) };
    }
  }
  if (item.google && !(lead.sources.google || {}).url) lead.sources.google = item.google;
  if (item.instagram) {
    lead.sources.instagram = { ...(lead.sources.instagram || {}), ...item.instagram };
    lead.socials.instagram = `https://www.instagram.com/${item.instagram.username}/`;
  }
  lead.pageUrl = lead.socials.instagram || (lead.sources.maps && lead.sources.maps.mapsUrl) || lead.pageUrl;

  const u = item.website ? LH.unwrapLink(item.website) : null;
  const kind = u && LH.linkKind(u);
  if (kind === 'website' && (!lead.website || lead.websiteSource !== 'manual')) {
    if (!lead.website) {
      lead.website = `${u.protocol}//${u.hostname}/`;
      lead.landingUrl = LH.cleanUrl(u);
      lead.websiteSource = item.source;
    }
  } else if (kind === 'instagram') {
    // Maps lists an Instagram profile as the "website": keep it as their Instagram, not a website.
    if (!lead.socials.instagram && LH.igFromUrl(u)) lead.socials.instagram = `https://www.instagram.com/${LH.igFromUrl(u)}/`;
  } else if (kind === 'whatsapp') {
    addPhone(lead, LH.whatsappNumber(u), item.source === 'instagram' ? 'whatsapp-ig' : 'whatsapp-site');
  } else if (kind === 'linkinbio' && !lead.socials.linkinbio) lead.socials.linkinbio = LH.cleanUrl(u);
  else if (kind === 'facebook' && !lead.socials.facebook) lead.socials.facebook = LH.cleanUrl(u);
  lead.destinationKind = lead.website ? 'website' : lead.socials.instagram ? 'instagram' : null;

  for (const n of item.whatsapp || []) addPhone(lead, n, item.source === 'instagram' ? 'whatsapp-ig' : 'whatsapp-site');
  for (const n of item.phones || []) addPhone(lead, n, item.source === 'maps' ? 'google' : 'instagram');
  lead.phones = lead.phones.slice(0, 8);
  lead.emails = [...new Set([...(lead.emails || []), ...(item.emails || []).map((e) => e.toLowerCase())])].slice(0, 5);
  if (item.emailFrom) lead.emailFrom = { ...item.emailFrom, ...(lead.emailFrom || {}) }; // where each email was found
  lead.lastSeenAt = now();
  lead.updatedAt = now();
}

/**
 * Add or merge found businesses. Returns the ids of the new ones.
 * In a preset search a new business must pass the preset first: its Google review count (read from the results
 * list) and its exclude words. What was dropped and why is counted on the run.
 */
async function ingestProspects(items, ctx = {}) {
  const settings = await getSettings();
  const preset = ctx.finderId || ctx.capture ? LH.presetsFor(settings).find((n) => n.name === ctx.niche) : null;
  const result = await locked(async () => {
    const { prospectIndex = {}, prospectNames = {}, contactHistory = {}, finder, related = {}, categorySeen = {}, myTerms = {} } = await store.get(['prospectIndex', 'prospectNames', 'contactHistory', 'finder', 'related', 'categorySeen', 'myTerms']);
    const run = finder && ctx.finderId === finder.id ? finder : null;
    const stats = run ? (run.stats = { found: 0, duplicate: 0, contacted: 0, fewReviews: 0, manyReviews: 0, excluded: 0, unrelated: 0, kept: 0, ...(run.stats || {}) }) : null;
    // Only businesses related to what you hunt (Hormozi: the right list beats a bigger list). Your own search words
    // for this kind count too. What was left out, and as what, is kept so you can allow a category with one click.
    const kind = preset && settings.relatedOnly !== false ? { ...preset, keywords: [...preset.keywords, ...(myTerms[preset.name] || [])] } : null;
    const unrelatedCats = {};
    let unrelated = 0;
    let skipped = 0;
    const seen = (categorySeen[ctx.niche] = categorySeen[ctx.niche] || {});
    const touched = new Map();
    const fresh = [];
    let contacted = 0;
    for (const item of items || []) {
      if (!item || !item.name) continue;
      const keys = prospectKeys(item);
      if (!keys.length) continue;
      // Same phone, website, Instagram or Maps listing, else nearly the same name in the same area.
      let id = keys.map((k) => prospectIndex[k]).find(Boolean) || LH.findByName(prospectNames, item.name, ctx.area, settings.nameMatch);
      let lead = id ? touched.get(id) || (await getLead(id)) : null;
      const isNew = !lead;
      if (stats) stats.found++;
      if (!isNew && stats) stats.duplicate++;
      // Contacted, exported or in your imported contacts before: never added again (Reset on the lead undoes it).
      if (isNew && LH.historyHit({ pageName: item.name, area: ctx.area, phones: [...(item.phones || []), ...(item.whatsapp || [])], website: item.website, sources: item.instagram ? { instagram: item.instagram } : {} }, contactHistory)) {
        if (stats) stats.contacted++;
        contacted++;
        continue;
      }
      if (isNew && preset && item.maps) {
        const reviews = item.maps.reviews || 0;
        // A listing Google marks as new has few reviews by nature: the lower limit never drops it.
        const isNewListing = !!(item.maps && item.maps.open);
        const why = reviews < preset.minReviews && !isNewListing ? 'fewReviews' : reviews > preset.maxReviews ? 'manyReviews' : LH.excludeHit(preset, item.name, item.category) ? 'excluded' : '';
        if (why) {
          if (stats) stats[why]++;
          skipped++;
          continue;
        }
      }
      if (isNew && kind && item.category && !LH.related(item.category, kind, related[kind.name]).ok) {
        unrelated++;
        unrelatedCats[item.category] = (unrelatedCats[item.category] || 0) + 1;
        if (stats) stats.unrelated++;
        continue;
      }
      if (isNew && item.category && ctx.niche) seen[item.category] = (seen[item.category] || 0) + 1;
      if (isNew) {
        const site = item.website && LH.linkKind(LH.safeUrl(item.website)) === 'website' ? LH.rootDomain(item.website) : '';
        id = item.maps && item.maps.placeId ? `p:m:${item.maps.placeId}` : item.instagram ? `p:i:${item.instagram.username.toLowerCase()}` : site ? `p:w:${site}` : (item.emails || [])[0] ? `p:e:${String(item.emails[0]).toLowerCase()}` : `p:x:${LH.normName(item.name).replace(/[^a-z0-9]/g, '')}`;
        lead = touched.get(id) || (await getLead(id)) || newProspect(id);
      }
      mergeProspect(lead, item, ctx);
      for (const k of prospectKeys({ ...item, website: lead.website, phones: lead.phones.map((p) => p.number) })) prospectIndex[k] = id;
      LH.addName(prospectNames, lead);
      touched.set(id, lead);
      if (isNew && !fresh.includes(id)) fresh.push(id);
    }
    const writes = { prospectIndex, prospectNames, categorySeen };
    for (const [id, l] of touched) writes[leadKey(id)] = l;
    const counted = fresh;
    if (run && unrelated) {
      run.unrelatedCats = { ...(run.unrelatedCats || {}) };
      run.unrelatedKinds = { ...(run.unrelatedKinds || {}) }; // which kind each was left out of (All types mixes them)
      for (const [c, n] of Object.entries(unrelatedCats)) {
        run.unrelatedCats[c] = (run.unrelatedCats[c] || 0) + n;
        run.unrelatedKinds[c] = ctx.niche;
      }
    }
    if (run && ['running', 'paused'].includes(run.status)) {
      run.added += counted.length;
      run.found += (items || []).length;
      stats.kept += counted.length;
      stats.opened = (stats.opened || 0) + counted.filter((id) => LH.opening(touched.get(id), settings)).length;
      run.lastActivity = now();
      writes.finder = run;
    }
    for (const id of counted) {
      const l = touched.get(id);
      if (!siteFromEmail(l) && LH.ownWebsite(l)) l.site = { state: 'queued' };
    }
    await store.set(writes);
    const websites = counted.filter((id) => LH.ownWebsite(touched.get(id)));
    const opened = counted.filter((id) => LH.opening(touched.get(id), settings)).length;
    return { added: counted.length, ids: counted, websites, contacted, unrelated, unrelatedCats, skipped, opened, leads: counted.map((id) => touched.get(id)) };
  });
  igAuto(result.leads, settings);
  igFindAuto(result.leads.filter((l) => !LH.ownWebsite(l)), settings); // with a website: after its check, which may find it
  // No website: nothing else will find an email, so their Facebook page is next. With a website, after its check.
  fbEmailAuto(result.leads.filter((l) => !LH.ownWebsite(l)), settings);
  if (result.websites.length) enqueue(result.websites);
  return result;
}

/* -------------------------------------------------------------- check tab */
// One background tab for pages Lead Hunter opens on Facebook (a business's page, for the email in its Intro).
/** One page at a time in the check tab. */
let checkTabChain = Promise.resolve();
function withCheckTab(fn) {
  const run = checkTabChain.then(fn, fn);
  checkTabChain = run.catch(() => {});
  return run;
}

async function checkTab() {
  const { checkTabId } = await store.get('checkTabId');
  if (checkTabId) {
    try {
      const t = await chrome.tabs.get(checkTabId);
      if (t) return t.id;
    } catch {}
  }
  const t = await chrome.tabs.create({ url: 'about:blank', active: false });
  await store.set({ checkTabId: t.id });
  return t.id;
}

/* ----------------------------------------------------- per source problems */
/* Every problem a source hits, newest first (Settings > Your data), and a pause with an alert when a site shows a
   login wall, checkpoint, captcha or block. Nothing tries to get past it. */
/** The toolbar badge: a red ! while any source is paused. */
async function refreshBadge() {
  const { alerts = {} } = await store.get('alerts');
  try {
    chrome.action.setBadgeBackgroundColor({ color: '#d93025' });
    chrome.action.setBadgeText({ text: Object.keys(alerts).length ? '!' : '' });
  } catch {}
}
async function logProblem(source, text) {
  await locked(async () => {
    const { problems = {} } = await store.get('problems');
    problems[source] = [[now(), String(text).slice(0, 300)], ...(problems[source] || [])].slice(0, 20);
    await store.set({ problems });
  });
}
const SOURCE_NAMES = { adlib: 'Meta Ad Library', google: 'Google search', maps: 'Google Maps', instagram: 'Instagram API', fbpage: 'Facebook pages', bing: 'Bing search' };
async function alertSource(source, text, url, hint = 'Open the tab, sort it out, then press Resume in Lead Hunter.') {
  await logProblem(source, text);
  await locked(async () => {
    const { alerts = {} } = await store.get('alerts');
    alerts[source] = { at: now(), text, url: url || '', hint };
    await store.set({ alerts });
  });
  await refreshBadge();
  notify(`${SOURCE_NAMES[source] || source} paused`, `${text}. ${hint}`);
}
async function clearAlert(source) {
  await locked(async () => {
    const { alerts = {} } = await store.get('alerts');
    delete alerts[source];
    await store.set({ alerts });
  });
  await refreshBadge();
}

/* -------------------------------------------------------- Instagram (API) */
/* Meta's official Instagram Graph API (Business Discovery), with your own token: nothing is read from
   instagram.com. For a business or creator account it gives followers, the bio (often with their email), the link
   in the bio and their latest posts, which say whether they just opened. A personal account, or a handle that does
   not exist, is saved as not found. A bad token, a missing permission or a rate limit pauses the lookups. */
async function igApi(settings, path, fields) {
  const u = new URL(`https://graph.facebook.com/${settings.igApiVersion || 'v23.0'}/${String(path).split('/').map(encodeURIComponent).join('/')}`);
  u.searchParams.set('fields', fields);
  u.searchParams.set('access_token', settings.igToken);
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => ({}));
  if (data && data.error) return { error: data.error.message || 'Instagram API error', code: data.error.code, sub: data.error.error_subcode };
  if (!res.ok) return { error: `Instagram API answered ${res.status}` };
  return data;
}
// Token expired or wrong (190, 102), no permission (10, 200), rate limits (4, 17, 32, 613, 80002), your account id unknown (100/33).
const igStop = (r) => [190, 102, 10, 200, 4, 17, 32, 613, 80002].includes(r.code) || (r.code === 100 && r.sub === 33);
// Business Discovery (other accounts' followers) needs more than reading your own account does.
const IG_PERMS = 'instagram_basic, instagram_manage_insights, pages_show_list, pages_read_engagement and business_management';
/** What to do about a stopping error, in words. */
function igHint(r) {
  if ([10, 200].includes(r.code)) return `Your token is missing a permission. In the Graph API Explorer make a new token with ${IG_PERMS}, extend it, paste it in Settings > Instagram, then press Resume.`;
  if ([190, 102].includes(r.code)) return 'Your token has expired or was changed. Make a new one (Settings > Instagram has the steps), then press Resume.';
  if (r.code === 100) return 'Check your Instagram business account id in Settings > Instagram, then press Resume.';
  return 'Meta is limiting requests for now. Wait an hour, then press Resume.';
}
const igTime = (t) => Date.parse(String(t || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) || null; // "2026-10-20T10:00:00+0000"
async function igLookup(handle, settings) {
  const r = await igApi(settings, settings.igAccountId, `business_discovery.username(${handle}){followers_count,media_count,username,name,biography,website,media.limit(12){caption,timestamp,permalink}}`);
  if (r.error) return r;
  const b = r.business_discovery || {};
  const posts = (((b.media || {}).data) || []).map((m) => ({ caption: String(m.caption || '').slice(0, 600), at: igTime(m.timestamp), url: String(m.permalink || '') })).filter((m) => m.at);
  const media = typeof b.media_count === 'number' ? b.media_count : null;
  return {
    followers: typeof b.followers_count === 'number' ? b.followers_count : null,
    media,
    lastPostAt: posts.length ? Math.max(...posts.map((m) => m.at)) : null,
    // Every post they ever made came back: the oldest one is when the account started.
    firstPostAt: posts.length && media != null && media <= posts.length ? Math.min(...posts.map((m) => m.at)) : null,
    bio: String(b.biography || '').slice(0, 1000),
    link: String(b.website || ''),
    posts,
  };
}
/** What the lookup says, onto the lead: emails in the bio, the link, and proof of an opening. */
function applyIg(l, handle, r) {
  l.igStats = { handle, followers: r.followers, media: r.media, lastPostAt: r.lastPostAt, firstPostAt: r.firstPostAt, at: now(), from: 'api' };
  if (r.bio) l.sources = { ...(l.sources || {}), instagram: { username: handle, ...((l.sources || {}).instagram || {}), bio: r.bio } };
  const found = LH.emailsInText(r.bio);
  if (found.length) {
    l.emails = [...new Set([...(l.emails || []), ...found])].slice(0, 5);
    l.emailFrom = { ...Object.fromEntries(found.map((e) => [e, 'instagram'])), ...(l.emailFrom || {}) };
  }
  const u = r.link ? LH.unwrapLink(r.link) : null;
  const kind = u && LH.linkKind(u);
  let newSite = false;
  if (kind === 'website' && !l.website) {
    l.website = `${u.protocol}//${u.hostname}/`;
    l.landingUrl = LH.cleanUrl(u);
    l.websiteSource = 'instagram';
    l.destinationKind = 'website';
    l.site = { state: 'queued' };
    newSite = true;
  } else if (kind === 'whatsapp') addPhone(l, LH.whatsappNumber(u), 'whatsapp-ig');
  else if (kind === 'linkinbio' && !(l.socials || {}).linkinbio) l.socials = { ...(l.socials || {}), linkinbio: LH.cleanUrl(u) };
  // Their own words in a recent post, and a brand new account, are proof. The bio alone is only a hint.
  for (const m of r.posts) {
    const said = now() - m.at < 120 * LH.DAY ? LH.openingWords(m.caption) : '';
    if (said) LH.addOpenSignal(l, { kind: 'caption', text: said, at: m.at, openedAt: m.at, url: m.url });
  }
  if (r.firstPostAt && now() - r.firstPostAt < 90 * LH.DAY) {
    const days = Math.max(1, Math.round((now() - r.firstPostAt) / LH.DAY));
    LH.addOpenSignal(l, { kind: 'newig', text: `Their Instagram started ${days < 14 ? `${days} day${days === 1 ? '' : 's'}` : `${Math.round(days / 7)} weeks`} ago`, at: now(), openedAt: r.firstPostAt });
  }
  if (LH.openingWords(r.bio)) LH.addOpenSignal(l, { kind: 'bio', text: LH.openingWords(r.bio), at: now() });
  return newSite;
}
const igReady = (settings) => !!(settings.igToken && settings.igAccountId);

async function queueIg(ids) {
  if (!ids.length) return;
  await locked(async () => {
    const { igQueue = [] } = await store.get('igQueue');
    await store.set({ igQueue: [...new Set([...igQueue, ...ids])] });
  });
  runIg();
}
/** New businesses with an Instagram handle and no lookup yet, when the API is set up and Look up automatically is on. */
function igAuto(leads, settings) {
  if (!igReady(settings) || !settings.igAuto) return;
  queueIg((leads || []).filter((l) => l && l.kind === 'prospect' && LH.igHandle(l) && !l.igStats).map((l) => l.id));
}
let igBusy = false;
async function runIg() {
  if (igBusy) return;
  igBusy = true;
  try {
    for (;;) {
      const settings = await getSettings();
      const { igQueue = [], igPaused } = await store.get(['igQueue', 'igPaused']);
      if (!igQueue.length || igPaused || !igReady(settings)) break;
      const id = igQueue[0];
      const lead = await getLead(id);
      const handle = lead && LH.igHandle(lead).toLowerCase();
      if (handle) {
        const r = await igLookup(handle, settings).catch((e) => ({ error: String(e.message || e) }));
        if (r.error && igStop(r)) {
          await store.set({ igPaused: true });
          await alertSource('instagram', `Instagram API: ${r.error}`, '', igHint(r));
          break;
        }
        if (r.error) logProblem('instagram', `@${handle}: ${r.error}`);
        let newSite = false;
        const after = await updateLead(id, (l) => {
          if (r.error) l.igStats = { handle, error: r.error, at: now() };
          else newSite = applyIg(l, handle, r);
        });
        if (newSite) enqueue([id]);
        if (after && !r.error) {
          await afterEmails(id);
          fbEmailAuto([await getLead(id)], settings);
        }
      }
      await locked(async () => {
        const { igQueue: q = [] } = await store.get('igQueue');
        await store.set({ igQueue: q.filter((x) => x !== id) });
      });
      await sleep(jitter(1500, 3000));
    }
  } finally {
    igBusy = false;
  }
}
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && runIg());

/* ------------------------------------------------ emails on Facebook pages */
/* Leads with no email, and no website or a weak one: their Facebook page opens in the check tab, the way you would
   open it yourself, and an email shown on it (its Intro) is kept. One page every few seconds. A login wall,
   checkpoint or block pauses these lookups with an alert: nothing tries to get past it. */
let fbBusy = false;
let pendingFb = null; // { id, tabId, resolve }
async function queueFbEmails(ids, front = false) {
  if (!ids.length) return;
  for (const id of ids) await updateLead(id, (l) => (l.fbEmail = { state: 'queued' }));
  await locked(async () => {
    const { fbEmailQueue = [] } = await store.get('fbEmailQueue');
    const rest = fbEmailQueue.filter((x) => !ids.includes(x));
    await store.set({ fbEmailQueue: front ? [...ids, ...rest] : [...rest, ...ids] });
  });
  runFbEmails();
}
/** New or newly checked leads worth a look, when Look for emails on Facebook pages is on. */
function fbEmailAuto(leads, settings) {
  if (!settings.fbEmailAuto) return;
  queueFbEmails((leads || []).filter((l) => LH.wantsFacebookEmail(l, settings)).map((l) => l.id));
}
/** Open their page in the check tab and wait for the content script (content/social-scan.js) to read it. */
async function readFacebookPage(lead, url) {
  const tabId = await checkTab();
  const res = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), 40000);
    pendingFb = { id: lead.id, tabId, resolve: (r) => (clearTimeout(timer), resolve(r)) };
    chrome.tabs.update(tabId, { url }).catch(() => resolve({ error: 'tab' }));
  });
  pendingFb = null;
  if (res.timeout || res.error) {
    // A login or checkpoint page may never run the reader: the tab's address says it.
    const at = await chrome.tabs.get(tabId).then((t) => t.url || '').catch(() => '');
    if (/facebook\.com\/(login|checkpoint)/.test(at)) return { blocked: /checkpoint/.test(at) ? 'Facebook showed a security check' : 'Facebook asked you to log in' };
    return { loaded: false };
  }
  return res;
}
async function runFbEmails() {
  if (fbBusy) return;
  fbBusy = true;
  try {
    for (;;) {
      const { fbEmailQueue = [], alerts = {} } = await store.get(['fbEmailQueue', 'alerts']);
      if (!fbEmailQueue.length || alerts.fbpage) break;
      const id = fbEmailQueue[0];
      const lead = await getLead(id);
      const url = lead && LH.facebookPageUrl(lead);
      if (url && !LH.goodEmails(lead)[0]) {
        const r = await withCheckTab(() => readFacebookPage(lead, url)).catch((e) => ({ loaded: false, error: String(e.message || e) }));
        if (r.blocked) {
          // This lead stays first in the queue and the lookups wait until you press Resume.
          await alertSource('fbpage', r.blocked, url, 'Sort it out in the tab Lead Hunter opened, then press Resume on the Leads tab.');
          break;
        }
        const emails = LH.emailsInPage((r.emails || []).join(' ') + ' ' + (r.text || ''));
        if (!r.loaded) logProblem('fbpage', `${lead.pageName || url}: the page did not load`);
        await updateLead(id, (l) => {
          l.fbEmail = { state: emails.length ? 'found' : r.loaded ? 'none' : 'error', at: now(), url };
          if (!emails.length) return;
          l.emails = [...new Set([...(l.emails || []), ...emails])].slice(0, 5);
          l.emailFrom = { ...Object.fromEntries(emails.map((e) => [e, 'facebook'])), ...(l.emailFrom || {}) };
        });
        if (emails.length) await afterEmails(id);
        await sleep(jitter(4000, 9000)); // human pace on Facebook
      } else if (lead && (lead.fbEmail || {}).state === 'queued') await updateLead(id, (l) => delete l.fbEmail);
      await locked(async () => {
        const { fbEmailQueue: q = [] } = await store.get('fbEmailQueue');
        await store.set({ fbEmailQueue: q.filter((x) => x !== id) });
      });
    }
  } finally {
    fbBusy = false;
  }
}
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && runFbEmails());

/* ---------------------------------------------------------- Ad Library check */
/* Research before the email: each email lead is looked up in the Meta Ad Library by its name, in the check tab, one
   every few seconds. Whether it's running ads goes in the cold email file (ads_check), so the Meta ads email opens
   with what's true for that business. A login wall or a security check pauses the checks with an alert. */
let pendingAds = null;
let adsBusy = false;
const adsCheckFor = (tabId) => !!(pendingAds && pendingAds.tabId === tabId);
const wantsAdsCheck = (l, settings) => !!l && !l.adsCheck && LH.coldEmailOpen(l) && !!LH.sendableEmail(l).email && LH.fit(l, settings).fit
  && (!l.foundFor || !l.foundFor.length || l.foundFor.includes('email'));
async function queueAdsCheck(ids, front = false) {
  if (!ids.length) return;
  await locked(async () => {
    const { adsCheckQueue = [] } = await store.get('adsCheckQueue');
    const rest = adsCheckQueue.filter((x) => !ids.includes(x));
    await store.set({ adsCheckQueue: front ? [...ids, ...rest] : [...rest, ...ids] });
  });
  runAdsCheck();
}
/** Every few minutes: email leads with no Ad Library check yet join the queue. */
async function sweepAdsCheck() {
  const settings = await getSettings();
  if (!settings.adsCheckAuto) return;
  const { adsCheckQueue = [] } = await store.get('adsCheckQueue');
  const ids = (await allLeads()).filter((l) => wantsAdsCheck(l, settings) && !adsCheckQueue.includes(l.id)).map((l) => l.id);
  await queueAdsCheck(ids.slice(0, 200));
}
async function lookUpAds(lead) {
  const tabId = await checkTab();
  const url = LH.adLibraryUrl({ keyword: LH.shortName(lead.pageName) || lead.pageName, country: 'AE', activeOnly: true });
  const res = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true }), 30000);
    pendingAds = { tabId, resolve: (r) => (clearTimeout(timer), resolve(r)) };
    chrome.tabs.update(tabId, { url }).catch(() => resolve({ error: 'tab' }));
  });
  pendingAds = null;
  if (res.timeout || res.error) {
    const at = await chrome.tabs.get(tabId).then((t) => t.url || '').catch(() => '');
    if (/facebook\.com\/(login|checkpoint)/.test(at)) return { blocked: /checkpoint/.test(at) ? 'Facebook showed a security check' : 'Facebook asked you to log in', url };
    return { failed: true, url };
  }
  return { ...res, url };
}
async function runAdsCheck() {
  if (adsBusy) return;
  adsBusy = true;
  try {
    for (;;) {
      const { adsCheckQueue = [], alerts = {} } = await store.get(['adsCheckQueue', 'alerts']);
      if (!adsCheckQueue.length || alerts.adlib) break;
      const id = adsCheckQueue[0];
      const lead = await getLead(id);
      if (lead && lead.pageName && !lead.adsCheck) {
        const r = await withCheckTab(() => lookUpAds(lead)).catch((e) => ({ failed: true, error: String(e.message || e) }));
        if (r.blocked) {
          // This lead stays first in the queue; the checks wait until you sort it out and dismiss the alert.
          await alertSource('adlib', r.blocked, r.url || '', 'Sort it out in the tab Lead Hunter opened, then press Dismiss.');
          break;
        }
        const v = r.failed ? { state: 'unknown', count: 0, since: null, pageName: '' } : LH.adsVerdict(lead, r.ads || [], !!r.answered);
        if (r.failed) logProblem('adlib', `${lead.pageName}: the Ad Library search did not load`);
        await updateLead(id, (l) => (l.adsCheck = { ...v, at: now(), url: r.url }));
        await sleep(jitter(4000, 8000)); // human pace on Facebook
      }
      await locked(async () => {
        const { adsCheckQueue: q = [] } = await store.get('adsCheckQueue');
        await store.set({ adsCheckQueue: q.filter((x) => x !== id) });
      });
    }
  } finally {
    adsBusy = false;
  }
}
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && sweepAdsCheck());

/* ---------------------------------------------------------- Google Maps */
/* Searches run in a Google Maps tab and the results list is read: it is the only place that shows Google's
   "Recently opened" label. (The Places API key in Settings is only used to look single businesses up.)
   Those lookups count towards a monthly limit so the free allowance is not passed by accident. */
async function placesBudget() {
  const month = new Date().toISOString().slice(0, 7);
  const { placesUsage } = await store.get('placesUsage');
  return placesUsage && placesUsage.month === month ? placesUsage : { month, count: 0 };
}
async function placesSpend() {
  const u = await placesBudget();
  await store.set({ placesUsage: { month: u.month, count: u.count + 1 } });
}

/* ------------------------------------------------------------- the finder */
let finderBusy = false;

/* A run works through a preset's keyword x area searches in order ("ppf Al Quoz Industrial Area 3, Dubai"), at most
   `cap` searches per run. Finished searches are remembered per preset (`searchDone`), so the next run carries on
   where the last one stopped. */
const comboKey = (keyword, area) => `${keyword.toLowerCase()}|${area.toLowerCase()}`;
/* Each tab's Find keeps its own list of finished searches: an email run never uses up the WhatsApp run's searches. */
const bucket = (preset, mode) => (mode === 'contact' ? `${preset}#contact` : preset);
async function searchesDone(preset) {
  const { searchDone = {} } = await store.get('searchDone');
  return searchDone[preset] || {};
}
async function markSearchDone(preset, q) {
  if (!preset) return;
  await locked(async () => {
    const { searchDone = {} } = await store.get('searchDone');
    searchDone[preset] = { ...(searchDone[preset] || {}), [doneKey(q)]: now() };
    await store.set({ searchDone });
  });
}
/* Where a run searches. Email leads: Google Maps, Google (business websites, and results that show an email),
   Bing (the same two), and Instagram profiles whose bio shows an email. WhatsApp leads: Google Maps, and Instagram
   profiles whose bio shows a WhatsApp number. Either can also search the Meta Ad Library for opening ads (adlib),
   which runs in its own tab at the start of a run. Each entry: { src, engine, kind, q, start, keyword, area }. */
const SOURCES = ['maps', 'web', 'mail', 'bing', 'ig', 'igwa', 'adlib'];
const MODE_SOURCES = { email: ['maps', 'web', 'mail', 'bing', 'ig', 'adlib'], contact: ['maps', 'igwa', 'adlib'] };
const doneKey = (x) => (x.src === 'maps' ? comboKey(x.keyword, x.area) : comboKey(`${x.src}:${x.keyword}`, x.area));
const FREE_MAIL_Q = '("@gmail.com" OR "@hotmail.com" OR "@yahoo.com" OR "@outlook.com")';
const IG_MAIL = '("@gmail.com" OR "@hotmail.com" OR "@outlook.com" OR "@yahoo.com" OR "email")';
const IG_WA = '("whatsapp" OR "wa.me" OR "+971" OR "call us")';
/** The searches for these keyword and area pairs, in order, for the chosen sources. */
const plainArea = (area) => String(area || '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
function buildQueue(pairs, sources) {
  const want = SOURCES.filter((x) => (sources || ['maps']).includes(x));
  const out = [];
  const once = new Set();
  // City-wide searches run once per search term and city (two result pages), not once per area.
  const perCity = (src, engine, kind, q, keyword, area, niche) => {
    const city = LH.cityOf(area, 'Dubai');
    for (const start of [0, 10]) {
      const key = `${src}|${keyword}|${city}|${start}`;
      if (once.has(key)) continue;
      once.add(key);
      out.push({ src, engine, kind, q: q(city), start, keyword, area: `${city}#${start}`, city, niche });
    }
  };
  for (const { keyword, area, niche, at } of pairs) {
    // A part of the map (Scan this map): the search term alone, inside the map on screen. Maps only.
    if (at) {
      if (want.includes('maps')) out.push({ src: 'maps', q: keyword, keyword, area, niche, at });
      continue;
    }
    if (want.includes('maps')) out.push({ src: 'maps', q: `${keyword} ${area}`, keyword, area, niche });
    if (want.includes('web')) out.push({ src: 'web', engine: 'google', kind: 'web', q: `${keyword} ${area}`, keyword, area, niche });
    if (want.includes('mail')) {
      out.push({ src: 'mail', engine: 'google', kind: 'mail', q: `"${keyword}" ${plainArea(area)} ${FREE_MAIL_Q}`, keyword, area, niche });
      perCity('mailfb', 'google', 'mail', (city) => `site:facebook.com "${keyword}" "${city}" ${FREE_MAIL_Q}`, keyword, area, niche);
    }
    if (want.includes('bing')) {
      out.push({ src: 'bing', engine: 'bing', kind: 'web', q: `${keyword} ${area}`, keyword, area, niche });
      out.push({ src: 'bingmail', engine: 'bing', kind: 'mail', q: `"${keyword}" ${plainArea(area)} ${FREE_MAIL_Q}`, keyword, area, niche });
    }
    if (want.includes('ig')) perCity('ig', 'google', 'ig', (city) => `site:instagram.com "${keyword}" "${city}" ${IG_MAIL}`, keyword, area, niche);
    if (want.includes('igwa')) perCity('igwa', 'google', 'ig', (city) => `site:instagram.com "${keyword}" "${city}" ${IG_WA}`, keyword, area, niche);
  }
  return out;
}
/* The searches' memory (searchStats): every search remembers how many times it ran, what it found and how many new,
   related businesses it brought. Tomorrow's run is planned from it (LH.planSearches): the proven searches come back
   every two weeks (new businesses open every week), a share of every run tests new ones, and searches that brought
   nothing wait two months. So a run never "runs out", and it gets better the more you use it. */
async function searchMemory() {
  const { searchStats = {}, searchDone = {}, searchStatsMigrated } = await store.get(['searchStats', 'searchDone', 'searchStatsMigrated']);
  if (!searchStatsMigrated) {
    // Searches finished before 4.3 have no record of what they brought: each counts as one run that brought one.
    for (const [b, done] of Object.entries(searchDone))
      for (const [k, at] of Object.entries(done || {})) if (!searchStats[memKey(k, b)]) searchStats[memKey(k, b)] = { runs: 1, found: 0, kept: 1, opened: 0, last: Number(at) || now(), niche: b.replace(/#contact$/, '') };
    await store.set({ searchStats, searchStatsMigrated: true });
  }
  return searchStats;
}
/** A search's memory key: the WhatsApp tab keeps its own (it looks for numbers, not emails). */
const memKey = (key, b) => (/#contact$/.test(b) ? `wa:${key}` : key);
async function rememberSearch(q, niche, mode, found, got) {
  const key = memKey(doneKey(q), bucket(niche, mode));
  await locked(async () => {
    const { searchStats = {} } = await store.get('searchStats');
    const next = LH.recordSearch(searchStats, key, { found, kept: got.added || 0, opened: got.opened || 0 }, now());
    Object.assign(next[key], { niche, keyword: q.keyword, area: q.area });
    await store.set({ searchStats: next });
  });
}
/** A kind's search terms: its own, mixed with the ones learned from Google's categories and your own Maps searches. */
async function termsFor(preset, keywords) {
  const { categorySeen = {}, myTerms = {} } = await store.get(['categorySeen', 'myTerms']);
  const extra = [...(myTerms[preset.name] || []), ...LH.learnedTerms(categorySeen[preset.name], preset)];
  const out = [];
  for (let i = 0; i < Math.max(keywords.length, extra.length); i++) {
    if (keywords[i]) out.push(keywords[i]);
    if (extra[i]) out.push(extra[i]);
  }
  return [...new Set(out.map((k) => String(k).toLowerCase()))];
}
/** Today's searches for a kind of business: { all, left (in order, at most cap), waiting, nextAt }. */
async function presetQueue(preset, keywords, areas, sources, mode = 'email', cap = 200, at = null) {
  const stats = await searchMemory();
  const terms = await termsFor(preset, keywords);
  const cands = buildQueue(terms.flatMap((keyword) => areas.map((area) => ({ keyword, area, niche: preset.name, at }))), sources).map((x) => ({ ...x, key: memKey(doneKey(x), bucket(preset.name, mode)) }));
  const plan = LH.planSearches(cands, stats, now(), { cap });
  return { all: cands.length, left: plan.list, ready: plan.ready, waiting: plan.waiting, nextAt: plan.nextAt };
}
/* "All types": area by area, the main keyword of every preset, then their second keyword. Each search is
   remembered under its own preset, so running that preset later carries on from here. */
const ALL_TYPES = 'All types';
async function mixQueue(presets, settings, sources, mode = 'email', cap = 200) {
  const stats = await searchMemory();
  const areas = LH.presetAreas(null, settings);
  const pairs = [];
  for (let round = 0; round < 2; round++)
    for (const area of areas)
      for (const p of presets) if (p.keywords[round]) pairs.push({ keyword: p.keywords[round], area, niche: p.name });
  const cands = buildQueue(pairs, sources).map((x) => ({ ...x, key: memKey(doneKey(x), bucket(x.niche, mode)) }));
  const plan = LH.planSearches(cands, stats, now(), { cap });
  return { all: cands.length, left: plan.list, ready: plan.ready, waiting: plan.waiting, nextAt: plan.nextAt };
}
const dayText = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** Every search ran recently: when they come back, and how to search more today. */
const allRanText = (name, q) =>
  `Every ${name} search ran recently. ${q.nextAt ? `The ones that brought leads come back from ${dayText(q.nextAt)}. ` : ''}To search more today, add areas, pick another kind of business, or press Scan this map on Google Maps.`;
const modeOf = (cfg) => (cfg && cfg.mode === 'contact' ? 'contact' : 'email');
const sourcesOf = (cfg) => {
  const allowed = MODE_SOURCES[modeOf(cfg)];
  const list = (Array.isArray(cfg && cfg.sources) ? cfg.sources : allowed).filter((x) => SOURCES.includes(x) && allowed.includes(x));
  return list.length ? list : ['maps'];
};

/* The Ad Library part of a run: businesses whose ad says "grand opening" or "now open". It opens in its own tab (the
   Ad Library only loads ads while its tab is on screen) and runs alongside the searches, at most every
   adlibEveryHours (Settings), so pressing Find twice does not search the same ads twice. */
async function autoAdlib(settings, country, mode = 'email') {
  const { hunt } = await store.get('hunt');
  if (hunt && hunt.status === 'running') return false;
  const every = Math.max(0, Number(settings.adlibEveryHours) || 0) * 3600000;
  if (hunt && hunt.startedAt && now() - hunt.startedAt < every) return false;
  const { alerts = {} } = await store.get('alerts');
  if (alerts.adlib) return false;
  try {
    await startHunt({ name: 'Opening ads', keywords: LH.OPENING_AD_KEYWORDS, country: country || settings.country, target: 150, maxLikes: 60000, maxDays: settings.newDays, mode });
    return true;
  } catch (e) {
    await logProblem('adlib', String(e.message || e));
    return false;
  }
}

/** "interior design companies in Business Bay": the kind of business it is (a new one when none fits) and where. */
async function targetConfig(cfg, settings) {
  const presets = LH.presetsFor(settings);
  const t = LH.parseTarget(cfg.target, presets, LH.presetAreas(null, settings));
  if (!t || !t.what) throw new Error('Type who you want, like "interior designers in Business Bay".');
  let preset = t.preset;
  if (!preset) {
    // Nothing like it yet: it becomes a kind of business of its own (Settings > Kinds of business), searched everywhere.
    const name = t.what.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 80);
    preset = LH.cleanPreset({ name, keywords: [t.what], areas: [] });
    const stored = (await store.get('settings')).settings || {};
    await store.set({ settings: { ...stored, niches: [...(Array.isArray(stored.niches) ? stored.niches : []), preset] } });
  }
  await addMyTerm(preset.name, t.what);
  return { ...cfg, niche: preset.name, keywords: [...new Set([t.what, ...preset.keywords])], areas: t.where ? [t.where] : cfg.areas, targetText: cfg.target };
}
/** Your own words for a kind of business (a Maps search you ran, a target you typed): searched, and they count as related. */
async function addMyTerm(niche, term) {
  const k = String(term || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!niche || !k || k.length > 60) return;
  await locked(async () => {
    const { myTerms = {} } = await store.get('myTerms');
    const list = myTerms[niche] || [];
    if (!list.includes(k)) myTerms[niche] = [k, ...list].slice(0, 40);
    await store.set({ myTerms });
  });
}

async function startFinder(cfg) {
  let settings = await getSettings();
  if (cfg.target) {
    cfg = await targetConfig(cfg, settings);
    settings = await getSettings(); // it may have added a kind of business
  }
  const presets = LH.presetsFor(settings);
  const mix = cfg.niche === ALL_TYPES;
  const preset = presets.find((n) => n.name === cfg.niche) || presets[0];
  const cap = Math.max(1, Math.min(2000, Math.round(Number(cfg.cap)) || 200));
  // Scan this map: the part of Google Maps on your screen instead of a list of areas, Maps searches only.
  const at = cfg.viewport && Number.isFinite(cfg.viewport.lat) ? { lat: cfg.viewport.lat, lng: cfg.viewport.lng, zoom: Math.max(10, Math.min(19, Math.round(cfg.viewport.zoom) || 14)) } : null;
  if (at) cfg = { ...cfg, sources: ['maps'] };
  let queue;
  const sources = sourcesOf(cfg);
  if (mix) queue = await mixQueue(presets, settings, sources, modeOf(cfg), cap);
  else {
    const keywords = LH.parseKeywords(cfg.keywords && cfg.keywords.length ? cfg.keywords : preset.keywords);
    if (!keywords.length) throw new Error('Pick a preset or add keywords.');
    const areas = at ? [LH.viewportName(at, cfg.areaLabel)] : cfg.areas && cfg.areas.length ? LH.parseLines(cfg.areas).slice(0, 300) : LH.presetAreas(preset, settings);
    queue = await presetQueue(preset, keywords, areas, sources, modeOf(cfg), cap, at);
  }
  const { all, left } = queue;
  const adlib = sources.includes('adlib');
  const searching = sources.some((x) => x !== 'adlib');
  if (searching && !all) throw new Error('No areas to search. Add some in Settings.');
  if (searching && !left.length && !adlib) throw new Error(allRanText(mix ? ALL_TYPES : preset.name, queue));
  const adlibStarted = adlib ? await autoAdlib(settings, settings.country, modeOf(cfg)) : false;
  if (!searching || !left.length) {
    if (adlibStarted) return { mapsQ: [], adlib: true, mode: modeOf(cfg) };
    throw new Error(searching ? allRanText(mix ? ALL_TYPES : preset.name, queue) : `The Ad Library was searched less than ${settings.adlibEveryHours} hours ago. Tick another place to search.`);
  }
  const finder = {
    id: `f${now().toString(36)}`,
    status: 'running',
    niche: mix ? ALL_TYPES : preset.name,
    mode: modeOf(cfg),
    sources,
    adlib: adlibStarted,
    city: LH.cityOf(left[0].city || left[0].area, settings.adsCity || 'Dubai'),
    country: 'AE',
    cap,
    asked: cfg.targetText || '',
    at,
    mapsQ: left.slice(0, cap),
    mapsI: 0,
    mapsDone: false,
    mapsNote: '',
    planned: all,
    leftBefore: left.length,
    found: 0,
    added: 0,
    // What happened to everything found: the before and after of the filters, and how many Google says just opened.
    stats: { found: 0, duplicate: 0, fewReviews: 0, manyReviews: 0, excluded: 0, kept: 0, opened: 0 },
    startedAt: now(),
    lastActivity: now(),
  };
  await locked(() => store.set({ finder }));
  runFinder();
  return finder;
}

/** Forget a preset's finished searches, so the next run starts from its first keyword again. */
async function resetPreset(name, mode = 'email') {
  await locked(async () => {
    const { searchDone = {} } = await store.get('searchDone');
    if (name === ALL_TYPES) for (const k of Object.keys(searchDone)) if (k.endsWith('#contact') === (mode === 'contact')) delete searchDone[k];
    if (name !== ALL_TYPES) delete searchDone[bucket(name, mode)];
    const { searchStats = {} } = await store.get('searchStats');
    for (const [k, st] of Object.entries(searchStats)) if (k.startsWith('wa:') === (mode === 'contact') && (name === ALL_TYPES || st.niche === name)) delete searchStats[k];
    await store.set({ searchDone, searchStats });
  });
}

async function patchFinder(id, patch) {
  return locked(async () => {
    const { finder } = await store.get('finder');
    if (!finder || finder.id !== id) return null;
    Object.assign(finder, typeof patch === 'function' ? patch(finder) || {} : patch);
    finder.lastActivity = now();
    if (finder.status === 'running' && (finder.mapsDone || (finder.target && finder.added >= finder.target))) {
      finder.status = 'done';
      finder.finishedAt = now();
      notify('Business search finished', `${finder.added} new businesses from ${(finder.stats || {}).found || finder.found} found, ${(finder.stats || {}).opened || 0} that Google says just opened. Their websites and emails are being checked.`);
    }
    await store.set({ finder });
    return finder;
  });
}

async function currentFinder() {
  const { finder } = await store.get('finder');
  return finder && finder.status === 'running' ? finder : null;
}

async function runFinder() {
  if (finderBusy) return;
  finderBusy = true;
  try {
    const f = await currentFinder();
    if (!f) return;
    if (!f.mapsDone) await runMaps(f.id);
  } finally {
    finderBusy = false;
  }
}

let settingsNow = {};
async function runMaps(fid) {
  for (;;) {
    settingsNow = await getSettings();
    const f = await currentFinder();
    if (!f || f.id !== fid || f.mapsDone || (f.target && f.added >= f.target)) return;
    const q = f.mapsQ[f.mapsI];
    if (!q) return patchFinder(fid, { mapsDone: true });
    const niche = q.niche || f.niche;
    const engine = q.engine || (q.src === 'maps' ? '' : 'google'); // 3.x runs had no engine: theirs were all Google
    const ctx = { finderId: fid, niche, keyword: q.keyword, area: q.city || (q.src === 'ig' ? LH.cityOf(q.area, 'Dubai') : q.area), country: f.country, mode: f.mode || 'email' };
    try {
      let items;
      if (engine) {
        if ((await engineLeft(engine)) <= 0) {
          // This engine is done for today: its searches wait for the next run (not marked done), the rest carry on.
          await patchFinder(fid, (x) => ({ mapsI: x.mapsI + 1, mapsNote: `${ENGINES[engine].name}'s daily search limit (${ENGINES[engine].cap(settingsNow)}) is reached, so its searches wait for the next run. Raise it in Settings if you like` }));
          continue;
        }
        const results = await engineSearch(engine, q.q, q.start || 0);
        items = LH.googleItems(results, q.kind || q.src, f.country);
      } else items = await mapsBrowserSearch(q.q, q.at);
      const got = await ingestProspects(items, ctx);
      await markSearchDone(bucket(niche, f.mode), q);
      await rememberSearch(q, niche, f.mode, (items || []).length, got);
      await patchFinder(fid, (x) => ({ mapsI: x.mapsI + 1 }));
      await sleep(jitter(2500, 5000)); // one search at a time, a human pace between them
    } catch (e) {
      const text = String(e.message || e);
      if (e.blocked && e.engine) {
        // Google or Bing showed a captcha: that engine pauses with an alert, the other sources carry on.
        if (!e.paused) await alertSource(e.engine, text, e.url || '', `Open the ${ENGINES[e.engine].name} tab, sort it out (or wait an hour), then press Resume.`);
        await patchFinder(fid, (x) => ({ mapsI: x.mapsI + 1, mapsNote: text }));
        continue;
      } else if (e.blocked) {
        // Paused, not stopped: Resume carries on from this search once the page is sorted out.
        await patchFinder(fid, { status: 'paused', mapsNote: text });
        await alertSource('maps', text, e.url || '');
      } else if (e.skip) {
        // This one search failed: it is not marked done, so a later run tries it again. The run carries on.
        await logProblem('maps', `${q.q}: ${text}`);
        await patchFinder(fid, (x) => ({ mapsI: x.mapsI + 1, mapsNote: text }));
        continue;
      } else {
        await patchFinder(fid, { mapsDone: true, mapsNote: text });
        await logProblem('maps', `${q.q}: ${text}`);
      }
      return;
    }
  }
}

/* Run the search in a Google Maps tab and read the results list. */
let pendingMaps = null;
async function mapsTab() {
  const { mapsTabId } = await store.get('mapsTabId');
  if (mapsTabId) {
    try {
      return (await chrome.tabs.get(mapsTabId)).id;
    } catch {}
  }
  const t = await chrome.tabs.create({ url: 'about:blank', active: false });
  await store.set({ mapsTabId: t.id });
  return t.id;
}
async function mapsBrowserSearch(query, at = null) {
  let res;
  // A tab that never answers (it crashed, or loaded too slowly) is tried once more before the search is skipped.
  for (let attempt = 0; attempt < 2; attempt++) {
    const tabId = await mapsTab();
    res = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ timeout: true, items: [] }), 45000);
      pendingMaps = { tabId, query, resolve: (r) => (clearTimeout(timer), resolve(r)) };
      // hl=en keeps labels in English even when the Google account is set to Arabic.
      const url = at ? `${LH.mapsSearchUrl(query, at)}&lh=${attempt}` : `https://www.google.com/maps/search/${encodeURIComponent(query)}/?hl=en&lh=${attempt}`;
      chrome.tabs.update(tabId, { url }).catch(() => resolve({ timeout: true, items: [] }));
    });
    pendingMaps = null;
    if (!res.timeout) break;
    await logProblem('maps', `${query}: the Google Maps tab did not answer${attempt ? ', skipped' : ', trying again'}`);
  }
  if (res.blocked) throw Object.assign(new Error('Google Maps showed a consent or verification page'), { blocked: true });
  if (res.timeout || res.error) throw Object.assign(new Error(res.error ? `Google Maps: ${res.error}` : 'The Google Maps tab did not answer'), { skip: true });
  return (res.items || []).map((x) => ({ ...x, source: 'maps' }));
}

/* ------------------------------------------------------------- Google and Bing */
/* Each engine runs in its own background tab, one search at a time, a few seconds apart, at most its daily limit
   (Settings). A search engine shows a captcha to browsers that search too much: when one does, that engine pauses
   with an alert and Lead Hunter never tries to get past it. */
const ENGINES = {
  google: {
    name: 'Google',
    cap: (s) => Number(s.googleDailyCap) || 0,
    pace: [6000, 12000],
    url: (q, start) => `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en&gl=ae${start ? `&start=${start}` : ''}`,
  },
  bing: {
    name: 'Bing',
    cap: (s) => Number(s.bingDailyCap) || 0,
    pace: [5000, 10000],
    url: (q, start) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en&cc=AE${start ? `&first=${start + 1}` : ''}`,
  },
};
const pendingSearch = {};
const engineChain = {};
const lastSearchAt = {};
const googleDay = () => new Date().toISOString().slice(0, 10);
const usageKey = (engine) => `${engine}Usage`;
async function engineLeft(engine) {
  const settings = await getSettings();
  const got = await store.get(usageKey(engine));
  const u = got[usageKey(engine)];
  const used = u && u.day === googleDay() ? u.count : 0;
  return Math.max(0, ENGINES[engine].cap(settings) - used);
}
const googleLeft = () => engineLeft('google');
async function engineTab(engine) {
  const key = `${engine}TabId`;
  const got = await store.get(key);
  if (got[key]) {
    try {
      return (await chrome.tabs.get(got[key])).id;
    } catch {}
  }
  const t = await chrome.tabs.create({ url: 'about:blank', active: false });
  await store.set({ [key]: t.id });
  return t.id;
}
/** One search in the engine's tab: [{ url, title, text }]. Throws { blocked, engine } on a captcha. */
function engineSearch(engine, query, start = 0) {
  const E = ENGINES[engine];
  const run = (engineChain[engine] || Promise.resolve()).then(async () => {
    const { alerts = {} } = await store.get('alerts');
    if (alerts[engine]) throw Object.assign(new Error(`${E.name} searches are paused`), { blocked: true, engine, google: engine === 'google', paused: true });
    const { googlePace } = await store.get('googlePace'); // tests only: [min, max] ms between searches
    const wait = (lastSearchAt[engine] || 0) + jitter(...(Array.isArray(googlePace) ? googlePace : E.pace)) - now();
    if (wait > 0) await sleep(wait);
    await locked(async () => {
      const got = await store.get(usageKey(engine));
      const u = got[usageKey(engine)];
      const day = googleDay();
      await store.set({ [usageKey(engine)]: { day, count: (u && u.day === day ? u.count : 0) + 1 } });
    });
    const url = E.url(query, start);
    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
      const tabId = await engineTab(engine);
      res = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ timeout: true, results: [] }), 40000);
        pendingSearch[engine] = { tabId, resolve: (r) => (clearTimeout(timer), resolve(r)) };
        chrome.tabs.update(tabId, { url: attempt ? `${url}&lh=1` : url }).catch(() => resolve({ timeout: true, results: [] }));
      });
      pendingSearch[engine] = null;
      if (!res.timeout) break;
    }
    lastSearchAt[engine] = now();
    if (res.blocked) throw Object.assign(new Error(res.blocked), { blocked: true, engine, google: engine === 'google', url });
    if (res.timeout) throw Object.assign(new Error(`The ${E.name} tab did not answer`), { skip: true });
    return res.results || [];
  });
  engineChain[engine] = run.catch(() => {});
  return run;
}
const googleSearch = (query, start = 0) => engineSearch('google', query, start);

/* Instagram usernames found on Google: "Bloom Beauty Lounge" -> instagram.com/bloombeautydxb. Only a result whose
   name matches the business (or whose handle spells it) is taken. One search per business, for the ones that fit
   and have no Instagram yet, when Settings says so. */
let igFindBusy = false;
async function queueIgFind(ids, front = false) {
  if (!ids.length) return;
  await locked(async () => {
    const { igFindQueue = [] } = await store.get('igFindQueue');
    const rest = igFindQueue.filter((x) => !ids.includes(x));
    await store.set({ igFindQueue: front ? [...ids, ...rest] : [...rest, ...ids] });
  });
  runIgFind();
}
// Google searches are the scarce part: for an email lead, only a business with no email yet is worth one (its bio
// may have the email); a WhatsApp lead's Instagram is looked up to see whether the business is real and active.
const emailOnly = (l) => !!(l.foundFor && l.foundFor.length && !l.foundFor.includes('contact'));
const wantsIgFind = (l, settings) => !!l && !(emailOnly(l) && LH.goodEmails(l).length) && !LH.igHandle(l) && !(l.igFind && l.igFind.at) && !!l.pageName && LH.coldEmailOpen(l) && LH.fit(l, settings).fit;
function igFindAuto(leads, settings) {
  if (!settings.googleIgAuto) return;
  queueIgFind((leads || []).filter((l) => wantsIgFind(l, settings)).map((l) => l.id));
}
async function runIgFind() {
  if (igFindBusy) return;
  igFindBusy = true;
  try {
    for (;;) {
      const { igFindQueue = [], alerts = {} } = await store.get(['igFindQueue', 'alerts']);
      const id = igFindQueue[0];
      if (!id || alerts.google || (await googleLeft()) <= 0) break;
      const lead = await getLead(id);
      if (lead && !LH.igHandle(lead) && lead.pageName) {
        const city = LH.cityOf(lead.area || '', 'Dubai');
        let results;
        try {
          results = await googleSearch(`site:instagram.com "${LH.shortName(lead.pageName)}" ${city}`);
        } catch (e) {
          if (e.blocked) {
            if (!(await store.get('alerts')).alerts?.google) await alertSource('google', e.message, e.url || '', 'Open the Google tab, sort it out (or wait an hour), then press Resume.');
            break;
          }
          results = null;
          logProblem('google', `${lead.pageName}: ${e.message}`);
        }
        const hit = results ? LH.pickInstagram(results, lead.pageName) : null;
        let found = [];
        const after = await updateLead(id, (l) => {
          l.igFind = { at: now(), state: hit ? 'found' : results ? 'none' : 'error' };
          if (!hit) return;
          l.socials = { ...(l.socials || {}), instagram: `https://www.instagram.com/${hit.handle}/` };
          l.sources = { ...(l.sources || {}), instagram: { username: hit.handle, fullName: hit.title, bio: hit.text, from: 'google', ...((l.sources || {}).instagram || {}) } };
          found = LH.emailsInText(hit.text, 3);
          if (found.length) {
            l.emails = [...new Set([...(l.emails || []), ...found])].slice(0, 5);
            l.emailFrom = { ...Object.fromEntries(found.map((e) => [e, 'instagram'])), ...(l.emailFrom || {}) };
          }
          for (const n of LH.phonesInText(hit.text, 'AE').slice(0, 2)) addPhone(l, n, 'instagram');
        });
        if (hit && after) {
          const settings = await getSettings();
          igAuto([after], settings); // the official API reads their bio and posts
          if (found.length) await afterEmails(id);
        }
      }
      await locked(async () => {
        const { igFindQueue: q = [] } = await store.get('igFindQueue');
        await store.set({ igFindQueue: q.filter((x) => x !== id) });
      });
    }
  } finally {
    igFindBusy = false;
  }
}
chrome.alarms.onAlarm.addListener((a) => a.name === 'tick' && runIgFind());

/* ---------------------------------------------------------- Instagram */
/* A profile saved with the "Add to Lead Hunter" button on instagram.com. The page is read only when Samil presses
   the button, so nothing crawls Instagram. Phones, WhatsApp and emails come from the bio and its links. */
const escHtml = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
async function addFromInstagram(p) {
  const username = String((p && p.username) || '').replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(username)) return { error: 'This is not an Instagram profile' };
  const bio = String(p.bio || '').slice(0, 1000);
  const links = (Array.isArray(p.links) ? p.links : []).map(String).slice(0, 10);
  const contacts = LH.extractContacts(`<p>${escHtml(bio)}</p>${links.map((h) => `<a href="${escHtml(h)}">link</a>`).join('')}`, `https://www.instagram.com/${username}/`, 'AE');
  // The public business email on the profile (its Email or Contact button, or the profile's own data).
  const shown = LH.emailsInPage((Array.isArray(p.emails) ? p.emails : []).map(String).join(' '));
  const site = links.map((h) => LH.unwrapLink(h)).find((u) => u && LH.linkKind(u) === 'website');
  const name = String(p.name || '').trim().slice(0, 160) || username;
  const item = {
    name,
    source: 'instagram',
    instagram: { username, fullName: name, bio, followers: String(p.followers || '').slice(0, 20) },
    website: site ? site.toString() : (links.map((h) => LH.unwrapLink(h)).find((u) => u && ['whatsapp', 'linkinbio'].includes(LH.linkKind(u))) || '').toString(),
    phones: contacts.phones,
    whatsapp: contacts.whatsapp,
    emails: [...new Set([...shown, ...contacts.emails])],
    emailFrom: Object.fromEntries(shown.map((e) => [e, 'instagram'])),
  };
  const settings = await getSettings();
  const niche = LH.nicheOf({ keywords: [`${name} ${bio}`.toLowerCase()] }, settings);
  const r = await ingestProspects([item], { niche, country: 'AE', mode: ['email', 'contact'] }); // added by you: both tabs
  return { added: r.added, ids: r.ids, contacted: r.contacted };
}

/* ------------------------------------------------------------- messages */
Object.assign(handlers, {
  'instagram:add': (msg) => addFromInstagram(msg.profile),
  'finder:start': async (msg) => ({ finder: await startFinder(msg.config || {}) }),
  'finder:stop': async () => {
    const { finder: f } = await store.get('finder');
    if (f && ['running', 'paused'].includes(f.status)) await patchFinder(f.id, { status: 'stopped', finishedAt: now() });
    return { ok: true };
  },
  'finder:pause': async () => {
    const f = await currentFinder();
    if (f) await patchFinder(f.id, { status: 'paused' });
    return { ok: true };
  },
  'finder:resume': async () => {
    const { finder: f } = await store.get('finder');
    if (f && f.status === 'paused') {
      await patchFinder(f.id, { status: 'running', mapsNote: null });
      await clearAlert('maps');
      await clearAlert('google');
      await clearAlert('bing');
      runFinder();
    }
    return { ok: true };
  },
  'google:resume': async () => {
    await clearAlert('google');
    runIgFind();
    const { finder: f } = await store.get('finder');
    if (f && f.status === 'paused') await handlers['finder:resume']();
    return { ok: true };
  },
  'google:hello': async (msg, sender) => ({ search: !!(pendingSearch.google && sender.tab && sender.tab.id === pendingSearch.google.tabId) }),
  'google:results': async (msg, sender) => {
    if (pendingSearch.google && sender.tab && sender.tab.id === pendingSearch.google.tabId) pendingSearch.google.resolve(msg);
    return { ok: true };
  },
  'bing:hello': async (msg, sender) => ({ search: !!(pendingSearch.bing && sender.tab && sender.tab.id === pendingSearch.bing.tabId) }),
  'bing:results': async (msg, sender) => {
    if (pendingSearch.bing && sender.tab && sender.tab.id === pendingSearch.bing.tabId) pendingSearch.bing.resolve(msg);
    return { ok: true };
  },
  'bing:resume': async () => {
    await clearAlert('bing');
    const { finder: f } = await store.get('finder');
    if (f && f.status === 'paused') await handlers['finder:resume']();
    return { ok: true };
  },
  /** Find these leads' Instagram on Google now (the bulk action and the lead panel button). */
  'igfind:check': async (msg) => {
    const ids = [];
    for (const id of msg.ids || []) {
      const l = await getLead(id);
      if (l && !LH.igHandle(l) && l.pageName) ids.push(id);
    }
    for (const id of ids) await updateLead(id, (l) => delete l.igFind);
    await queueIgFind(ids, true);
    return { queued: ids.length, left: await googleLeft() };
  },
  'finder:reset': async (msg) => (await resetPreset(String(msg.preset || ''), modeOf(msg)), { ok: true }),
  /** How far each preset has got: searches in total and finished, for these sources. */
  'finder:progress': async (msg) => {
    const settings = await getSettings();
    const sources = sourcesOf(msg);
    const presets = LH.presetsFor(settings);
    const name = String(msg.preset || '');
    const p = presets.find((x) => x.name === name);
    const q = name === ALL_TYPES ? await mixQueue(presets, settings, sources, modeOf(msg), 100000) : p ? await presetQueue(p, p.keywords, LH.presetAreas(p, settings), sources, modeOf(msg), 100000) : null;
    if (!q) return { progress: {} };
    const { searchStats = {} } = await store.get('searchStats');
    const wa = modeOf(msg) === 'contact';
    const best = LH.bestSearches(Object.fromEntries(Object.entries(searchStats).filter(([k, st]) => k.startsWith('wa:') === wa && (name === ALL_TYPES || st.niche === name))), 3);
    return { progress: { [name]: { total: q.all, ready: q.ready, waiting: q.waiting, nextAt: q.nextAt, best } } };
  },
  'maps:hello': async (msg, sender) => ({ search: pendingMaps && sender.tab && sender.tab.id === pendingMaps.tabId ? pendingMaps.query : null }),
  /* The panel on your own Google Maps tabs. It only reads the page you are looking at (and scrolls its list when you
     press Read the whole list): no clicks on Google's buttons, nothing sent to anyone. */
  'maps:panel': async (msg, sender) => {
    const settings = await getSettings();
    const { myTerms = {}, related = {}, mapsPanel = {} } = await store.get(['myTerms', 'related', 'mapsPanel']);
    const { mapsTabId } = await store.get('mapsTabId');
    if (sender && sender.tab && sender.tab.id === mapsTabId) return { off: true }; // Lead Hunter's own search tab
    const presets = LH.presetsFor(settings).map((p) => ({ name: p.name, keywords: [...p.keywords, ...(myTerms[p.name] || [])], exclude: p.exclude, minReviews: p.minReviews, maxReviews: p.maxReviews }));
    return { presets, areas: LH.presetAreas(null, settings), related, relatedOnly: settings.relatedOnly !== false, newDays: settings.newDays, mode: mapsPanel.mode || 'email', niche: mapsPanel.niche || '', open: mapsPanel.open !== false, autoSave: !!mapsPanel.autoSave };
  },
  'maps:panel-state': async (msg) => {
    const { mapsPanel = {} } = await store.get('mapsPanel');
    const next = { ...mapsPanel };
    for (const k of ['mode', 'niche', 'open', 'autoSave']) if (k in msg) next[k] = msg[k];
    await store.set({ mapsPanel: next });
    return { ok: true };
  },
  /** Which of these Maps listings are already in Lead Hunter. */
  'maps:known': async (msg) => {
    const { prospectIndex = {} } = await store.get('prospectIndex');
    return { known: (msg.placeIds || []).filter((id) => prospectIndex[`m:${id}`]) };
  },
  /** Save what you are looking at on Google Maps. The words you searched become search terms for that kind. */
  'maps:capture': async (msg) => {
    const settings = await getSettings();
    const presets = LH.presetsFor(settings);
    const preset = presets.find((p) => p.name === msg.niche);
    if (!preset) return { error: 'Pick the kind of business first.' };
    const t = msg.query ? LH.parseTarget(msg.query, presets, LH.presetAreas(null, settings)) : null;
    const area = String(msg.area || (t && t.where) || '').slice(0, 80);
    const items = (Array.isArray(msg.items) ? msg.items : []).slice(0, 200);
    const got = await ingestProspects(items, { capture: true, niche: preset.name, keyword: (t && t.what) || preset.keywords[0] || '', area, country: settings.country, mode: modeOf(msg) });
    if (t && t.what && got.added && !preset.keywords.includes(t.what) && t.preset && t.preset.name === preset.name) await addMyTerm(preset.name, t.what);
    return { added: got.added, contacted: got.contacted, unrelated: got.unrelated, unrelatedCats: got.unrelatedCats, skipped: got.skipped, known: items.length - got.added - got.contacted - got.unrelated - got.skipped };
  },
  /** Google stopped your own Maps tab with a check: Lead Hunter stops reading it and tells you. */
  'maps:blocked': async (msg) => {
    await alertSource('maps', 'Google Maps showed a check on your tab', String(msg.url || '').slice(0, 300), 'Sort it out in that tab yourself. Lead Hunter has stopped reading it.');
    return { ok: true };
  },
  /** "Car wash" is (or is not) what you hunt when you hunt this kind: the filter learns it. */
  'related:set': async (msg) => {
    const niche = String(msg.niche || '');
    const cat = String(msg.category || '').toLowerCase().trim().slice(0, 80);
    if (!niche || !cat) return { error: 'Missing the kind or the category.' };
    await locked(async () => {
      const { related = {}, finder } = await store.get(['related', 'finder']);
      const r = (related[niche] = { allow: [], block: [], ...(related[niche] || {}) });
      r.allow = r.allow.filter((x) => x !== cat);
      r.block = r.block.filter((x) => x !== cat);
      (msg.allow ? r.allow : r.block).push(cat);
      const writes = { related };
      if (finder && finder.unrelatedCats) {
        finder.unrelatedCats = Object.fromEntries(Object.entries(finder.unrelatedCats).filter(([c]) => c.toLowerCase() !== cat || ((finder.unrelatedKinds || {})[c] || finder.niche) !== niche));
        writes.finder = finder;
      }
      await store.set(writes);
    });
    return { ok: true };
  },
  'maps:results': async (msg, sender) => {
    if (pendingMaps && sender.tab && sender.tab.id === pendingMaps.tabId) pendingMaps.resolve(msg);
    return { ok: true };
  },
  'ig:lookup': async (msg) => {
    const settings = await getSettings();
    if (!igReady(settings)) return { error: 'Add your Instagram account id and token in Settings > Instagram first.' };
    const got = await store.get((msg.ids || []).map(leadKey));
    const ids = Object.values(got).filter((l) => LH.igHandle(l)).map((l) => l.id);
    await queueIg(ids);
    return { queued: ids.length, noHandle: (msg.ids || []).length - ids.length };
  },
  /* Connect: from the token alone, find your Instagram business account (the one linked to your Facebook page) and,
     with your app id and secret, swap a short token for a long lived one. Then a real lookup to prove it works. */
  'ig:test': async () => {
    let settings = await getSettings();
    const token = String(settings.igToken || '').trim();
    if (!token) return { error: 'Paste your access token first.' };
    if (/^IG/.test(token)) return { error: 'That is an Instagram Login token. Looking up other businesses needs a Facebook one (it starts with EAA): make it in the Graph API Explorer, see the steps above.' };
    const save = async (patch) => {
      await locked(async () => {
        const { settings: s = {} } = await store.get('settings');
        await store.set({ settings: { ...s, ...patch } });
      });
      settings = await getSettings();
    };
    let longLived = false;
    if (settings.igAppId && settings.igAppSecret) {
      const u = new URL(`https://graph.facebook.com/${settings.igApiVersion || 'v23.0'}/oauth/access_token`);
      u.searchParams.set('grant_type', 'fb_exchange_token');
      u.searchParams.set('client_id', String(settings.igAppId).trim());
      u.searchParams.set('client_secret', String(settings.igAppSecret).trim());
      u.searchParams.set('fb_exchange_token', token);
      const x = await fetch(u, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()).catch(() => ({}));
      if (x && x.access_token) {
        await save({ igToken: x.access_token });
        longLived = true;
      }
    }
    if (!settings.igAccountId) {
      const pages = await igApi(settings, 'me/accounts', 'name,instagram_business_account{id,username}').catch((e) => ({ error: String(e.message || e) }));
      if (pages.error) return { error: igStop(pages) ? `${pages.error}. ${igHint(pages)}` : pages.error };
      const page = (pages.data || []).find((pg) => pg.instagram_business_account && pg.instagram_business_account.id);
      if (!page) return { error: 'None of your Facebook pages has an Instagram business account linked. In Instagram switch to a business or creator account, link it to your Facebook page, then press Connect again (and give the token access to that page).' };
      await save({ igAccountId: page.instagram_business_account.id });
    }
    const r = await igApi(settings, settings.igAccountId, 'username,followers_count').catch((e) => ({ error: String(e.message || e) }));
    if (r.error) return { error: igStop(r) ? `${r.error}. ${igHint(r)}` : r.error };
    // A real lookup, as on any business (your own account works too): it needs more permissions than the read above.
    const d = await igLookup(String(r.username || '').toLowerCase(), settings).catch((e) => ({ error: String(e.message || e) }));
    if (d.error) return { error: `Your account reads fine, but looking up other businesses failed: ${d.error}. ${igStop(d) ? igHint(d) : ''}`.trim() };
    await clearAlert('instagram');
    return { username: r.username, followers: r.followers_count, accountId: settings.igAccountId, longLived };
  },
  /** The check tab loaded a Facebook page: is it one Lead Hunter asked for? */
  'adscheck:result': async (msg, sender) => {
    if (pendingAds && sender.tab && sender.tab.id === pendingAds.tabId) pendingAds.resolve(msg);
    return { ok: true };
  },
  /** Look these leads up in the Ad Library now (the lead panel), even if they were looked up before. */
  'adscheck:check': async (msg) => {
    for (const id of msg.ids || []) await updateLead(id, (l) => delete l.adsCheck);
    await queueAdsCheck(msg.ids || [], true);
    return { queued: (msg.ids || []).length };
  },
  'fbpage:hello': async (msg, sender) => ({ read: !!(pendingFb && sender.tab && sender.tab.id === pendingFb.tabId), id: pendingFb && pendingFb.id }),
  'fbpage:result': async (msg, sender) => {
    if (pendingFb && sender.tab && sender.tab.id === pendingFb.tabId && msg.id === pendingFb.id) pendingFb.resolve(msg);
    return { ok: true };
  },
  /** Look on these leads' Facebook pages now (the lead panel button). */
  'fbemail:check': async (msg) => {
    const ids = [];
    for (const id of msg.ids || []) {
      const l = await getLead(id);
      if (l && LH.facebookPageUrl(l)) ids.push(id);
    }
    if (!ids.length) return { error: 'No Facebook page known for them.' };
    for (const id of ids) await updateLead(id, (l) => delete l.fbEmail);
    await queueFbEmails(ids, true);
    return { queued: ids.length };
  },
  'fbemail:resume': async () => {
    await clearAlert('fbpage');
    runFbEmails();
    return { ok: true };
  },
  /** Dismiss an alert that has no queue of its own to resume (the Ad Library search stopped at a wall). */
  'alert:clear': async (msg) => (await clearAlert(String(msg.source || '')), { ok: true }),
  'ig:resume': async () => {
    await store.set({ igPaused: false });
    await clearAlert('instagram');
    runIg();
    return { ok: true };
  },
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { checkTabId, mapsTabId, googleTabId } = await store.get(['checkTabId', 'mapsTabId', 'googleTabId']);
  if (tabId === checkTabId) await store.remove('checkTabId');
  if (tabId === mapsTabId) await store.remove('mapsTabId');
  if (tabId === googleTabId) await store.remove('googleTabId');
});

// Resume after the worker restarts (Chrome stops idle service workers).
chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name !== 'tick') return;
  if (await currentFinder()) runFinder();
});
runFinder();
