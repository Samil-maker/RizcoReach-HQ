/* Lead Hunter: what to search next, and which businesses belong to what you hunt. Pure helpers (unit-tested in node),
   loaded after lib/common.js and lib/catalog.js.

   Built on Alex Hormozi's lead rules: the right list beats a bigger list (only businesses related to what you hunt,
   ranked), find out what works and do more of it (every search remembers how many new leads it brought, the best
   come back, the dead ones are dropped), keep testing new ones (a share of every run tries new search terms, many
   learned from Google's own categories), and volume (a daily goal). */
(function (root) {
  const LH = (root.LH = root.LH || {});
  const DAY = 864e5;

  /* ------------------------------------------------------------------- words */
  // Words that say nothing about the kind of business.
  const STOP = new Set('the and of for in a an at on to by with near me best top cheap uae dubai sharjah abu dhabi ajman al llc fze company companies co services service center centre shop shops store stores provider providers agency agencies'.split(' '));
  /** "Interior designers" -> "interior design": enough stemming to match Google's categories to search terms. */
  const stem = (w) =>
    w
      .replace(/ies$/, 'y')
      .replace(/(ers|er|ings|ing|ions|ion|s)$/, '')
      .replace(/(.)\1$/, '$1');
  /** The meaningful words of a phrase, stemmed. */
  LH.words = (s) =>
    new Set(
      String(s || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w && !STOP.has(w) && (w.length > 2 || /^(ac|pr|it|tv|3d)$/.test(w)))
        .map(stem)
        .filter((w) => w.length > 1),
    );
  const overlap = (a, b) => [...a].some((w) => b.has(w));

  /* --------------------------------------------------------------- relevance */
  // Kinds that are about when a business opened, not what it does: every category belongs.
  const ANY_KIND = /new openings/i;
  /** Every word that says a business belongs to this kind: its name, its search terms, the categories you allowed. */
  LH.kindWords = (preset, rel = {}) => {
    const out = new Set();
    for (const phrase of [preset && preset.name, ...((preset && preset.keywords) || []), ...(rel.allow || [])]) for (const w of LH.words(phrase)) out.add(w);
    return out;
  };
  /**
   * Does a business with this Google category belong to what you hunt? { ok, why }. No category: it can't be said, so
   * it stays. A category you allowed or blocked for this kind wins; otherwise a shared word with the kind decides.
   */
  LH.related = (category, preset, rel = {}) => {
    const c = String(category || '').trim();
    if (!c || !preset || ANY_KIND.test(preset.name || '')) return { ok: true, why: '' };
    const lc = c.toLowerCase();
    if ((rel.block || []).some((x) => String(x).toLowerCase() === lc)) return { ok: false, why: `You left out "${c}"` };
    if ((rel.allow || []).some((x) => String(x).toLowerCase() === lc)) return { ok: true, why: '' };
    return overlap(LH.words(c), LH.kindWords(preset, rel)) ? { ok: true, why: '' } : { ok: false, why: `"${c}" is not ${preset.name}` };
  };

  /** New search terms from what Google calls the businesses you kept: categories seen twice or more that no search
      term covers yet, most seen first. */
  LH.learnedTerms = (categoryCounts, preset, max = 30) => {
    const have = new Set(((preset && preset.keywords) || []).map((k) => String(k).toLowerCase()));
    const kind = LH.kindWords(preset || {});
    return Object.entries(categoryCounts || {})
      .filter(([c, n]) => n >= 2 && !have.has(c.toLowerCase()) && !(preset && LH.excludeHit && LH.excludeHit(preset, '', c)) && (!preset || ANY_KIND.test(preset.name) || overlap(LH.words(c), kind)))
      .sort((a, b) => b[1] - a[1])
      .slice(0, max)
      .map(([c]) => c.toLowerCase());
  };

  /* ------------------------------------------------------------------ target */
  const TAIL = /\s+(with|without|that|who|which|having|no website|just opened|recently opened|opening soon)\b.*$/i;
  /**
   * "interior design companies in Business Bay" -> { what: 'interior design', where: 'Business Bay, Dubai', preset }.
   * where is matched to an area you search (the typed words when none matches); preset is the kind of business whose
   * search terms use every word of what (null when none does: it becomes a kind of its own).
   */
  LH.parseTarget = (text, presets = [], areas = []) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    const m = t.match(/^(.*?)\s+(?:in|near|around|at)\s+(.+)$/i);
    let what = (m ? m[1] : t).replace(TAIL, '').trim();
    let where = m ? m[2].replace(TAIL, '').trim() : '';
    what = what.replace(/\b(companies|company|businesses|business|shops|services|firms|places)\b/gi, '').replace(/\s+/g, ' ').trim() || what;
    if (where) {
      const w = where.toLowerCase();
      const hit = areas.find((a) => a.toLowerCase() === w) || areas.find((a) => a.split(',')[0].trim().toLowerCase() === w) || areas.find((a) => a.toLowerCase().startsWith(w));
      if (hit) where = hit;
    }
    const want = LH.words(what);
    let preset = null;
    let best = 0;
    for (const p of presets) {
      if (ANY_KIND.test(p.name || '')) continue; // "New openings" lists every kind of business: never the best match
      const kw = LH.kindWords(p);
      // Every word must be one this kind uses ("calligraphy artists" is not Salons for "makeup artist"). Then one search
      // term with all of them, and the kind's own name, decide between kinds.
      if (!want.size || ![...want].every((x) => kw.has(x))) continue;
      const phrase = (p.keywords || []).some((k) => [...want].every((x) => LH.words(k).has(x)));
      const named = [...LH.words(p.name || '')].some((x) => want.has(x));
      const score = 1 + (phrase ? 2 : 0) + (named ? 1 : 0);
      if (score > best) (best = score), (preset = p);
    }
    return { what: what.toLowerCase(), where, preset };
  };

  /* --------------------------------------------------------------- the map */
  /** Where the map is: { lat, lng, zoom } from a Google Maps address ("…/@25.18,55.27,15z"), or null. */
  LH.mapsViewport = (url) => {
    const s = decodeURIComponent(String(url || ''));
    const z = s.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+),(\d{1,2}(?:\.\d+)?)z/);
    if (z) return { lat: Number(z[1]), lng: Number(z[2]), zoom: Math.round(Number(z[3])) };
    // Satellite view gives the height in metres instead of a zoom level.
    const m = s.match(/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+),(\d+(?:\.\d+)?)m/);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]), zoom: Math.max(3, Math.min(20, Math.round(Math.log2(35200000 / Number(m[3]))))) };
    return null;
  };
  /** A Maps search inside that part of the map. */
  LH.mapsSearchUrl = (query, vp) =>
    `https://www.google.com/maps/search/${encodeURIComponent(query)}/${vp ? `@${vp.lat.toFixed(5)},${vp.lng.toFixed(5)},${vp.zoom}z` : ''}?hl=en`;
  /** How a part of the map is named on leads and in the search memory. */
  LH.viewportName = (vp, label = '') => (label ? String(label).trim() : vp ? `Map ${vp.lat.toFixed(3)},${vp.lng.toFixed(3)} z${vp.zoom}` : '');

  /* ----------------------------------------------------------- search memory */
  /**
   * When a search may run again and how good it is. st: { runs, found, kept, opened, last } (kept: new businesses it
   * brought that belonged). Never run: ready, to be tried. Brought leads: back after rerunDays (businesses open every
   * week), the more per run the better. Brought nothing: dead, tried again only after deadDays.
   */
  LH.searchState = (st, now = Date.now(), { rerunDays = 14, deadDays = 60 } = {}) => {
    if (!st || !st.runs) return { ready: true, fresh: true, score: 0 };
    const perRun = (st.kept || 0) / st.runs + 2 * ((st.opened || 0) / st.runs);
    const dead = !st.kept;
    const wait = (dead ? deadDays : rerunDays) * DAY;
    const at = (st.last || 0) + wait;
    return { ready: now >= at, fresh: false, dead, score: perRun, readyAt: at };
  };
  /** How good a search term is across every area it ran in: { runs, kept, dead }. */
  LH.termRecord = (stats, keyword) => {
    const k = String(keyword || '').toLowerCase();
    let runs = 0;
    let kept = 0;
    for (const [key, st] of Object.entries(stats || {})) {
      if (key.split('|')[0].replace(/^([a-z]+:)+/, '') !== k) continue;
      runs += st.runs || 0;
      kept += st.kept || 0;
    }
    return { runs, kept, dead: runs >= 3 && !kept };
  };
  /**
   * Today's searches, best first. cands: searches in the order you'd run them, each with its memory key. The proven
   * ones (most new leads per run) and new ones to test are mixed, explore of every run going to new ones. New ones
   * from search terms that already work elsewhere go first, and terms that brought nothing three times go last.
   * Returns { list, ready, waiting, nextAt }.
   */
  LH.planSearches = (cands, stats, now = Date.now(), { cap = 200, explore = 0.3, rerunDays, deadDays } = {}) => {
    const terms = new Map();
    const term = (kw) => (terms.has(kw) ? terms.get(kw) : terms.set(kw, LH.termRecord(stats, kw)).get(kw));
    const known = [];
    const fresh = [];
    let waiting = 0;
    let nextAt = 0;
    for (const [i, c] of cands.entries()) {
      const s = LH.searchState((stats || {})[c.key], now, { rerunDays, deadDays });
      if (!s.ready) {
        waiting++;
        if (!nextAt || s.readyAt < nextAt) nextAt = s.readyAt;
        continue;
      }
      if (s.fresh) {
        const t = term(String(c.keyword || '').toLowerCase());
        fresh.push({ c, i, rank: t.dead ? 2 : t.kept ? 0 : 1, perTerm: t.runs ? t.kept / t.runs : 0 });
      } else known.push({ c, score: s.score });
    }
    known.sort((a, b) => b.score - a.score);
    fresh.sort((a, b) => a.rank - b.rank || b.perTerm - a.perTerm || a.i - b.i);
    const nNew = Math.min(fresh.length, Math.max(known.length ? Math.round(cap * explore) : cap, cap - known.length));
    const nKnown = Math.min(known.length, cap - nNew);
    const a = known.slice(0, nKnown).map((x) => x.c);
    const b = fresh.slice(0, nNew).map((x) => x.c);
    // Mixed, so a short run still gets some of each.
    const list = [];
    for (let i = 0; list.length < a.length + b.length; i++) {
      if (i < a.length) list.push(a[i]);
      if (i < b.length) list.push(b[i]);
    }
    return { list, ready: known.length + fresh.length, waiting, nextAt };
  };
  /** The memory after a search: one more run, what it found and kept. */
  LH.recordSearch = (stats, key, { found = 0, kept = 0, opened = 0 } = {}, now = Date.now()) => {
    const st = { runs: 0, found: 0, kept: 0, opened: 0, ...((stats || {})[key] || {}) };
    st.runs++;
    st.found += found;
    st.kept += kept;
    st.opened += opened;
    st.last = now;
    return { ...(stats || {}), [key]: st };
  };
  /** The searches that brought the most new leads, for the Today screen: [{ keyword, area, kept, runs, perRun }]. One
      row per search term and area, whatever it was searched on (Maps, Google, Bing): their leads add up. */
  LH.bestSearches = (stats, max = 8) => {
    const rows = new Map();
    for (const [key, st] of Object.entries(stats || {})) {
      if (!st || !st.kept) continue;
      const [kw, area] = key.split('|');
      const keyword = kw.replace(/^([a-z]+:)+/, '');
      const place = (area || '').replace(/#\d+$/, '');
      const id = `${keyword}|${place}`;
      const row = rows.get(id) || { keyword: st.keyword || keyword, area: st.area || place, kept: 0, runs: 0 };
      if (st.area) row.area = st.area; // as you typed it, not the lower case key
      if (st.keyword) row.keyword = st.keyword;
      row.kept += st.kept;
      row.runs = Math.max(row.runs, st.runs || 1);
      rows.set(id, row);
    }
    return [...rows.values()]
      .map((r) => ({ ...r, perRun: r.kept / r.runs }))
      .sort((a, b) => b.perRun - a.perRun || b.kept - a.kept)
      .slice(0, max);
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
