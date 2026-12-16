// What to search next and which businesses belong to what you hunt (lib/plan.js).
//   node --test lead-hunter/test/plan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../lib/common.js');
await import('../lib/catalog.js');
await import('../lib/plan.js');
const LH = globalThis.LH;
const DAY = 864e5;
const NOW = new Date(2026, 11, 15, 12).getTime();
const preset = (name) => LH.presetsFor({}).find((p) => p.name === name);

test('only businesses related to what you hunt', () => {
  const interior = preset('Interior and fit-out');
  assert.equal(LH.related('Interior designer', interior).ok, true);
  assert.equal(LH.related('Kitchen remodeler', interior).ok, true); // "kitchen cabinets" is one of its terms
  assert.equal(LH.related('Hotel', interior).ok, false);
  assert.match(LH.related('Hotel', interior).why, /not Interior and fit-out/);
  assert.equal(LH.related('', interior).ok, true, 'no category: it stays');
  // What you allow or leave out for this kind wins.
  assert.equal(LH.related('Hotel', interior, { allow: ['hotel'] }).ok, true);
  assert.equal(LH.related('Interior designer', interior, { block: ['Interior designer'] }).ok, false);
  // New openings is about when, not what: every kind belongs.
  assert.equal(LH.related('Hotel', preset('New openings')).ok, true);
  const salons = preset('Salons');
  assert.equal(LH.related('Beauty salon', salons).ok, true);
  assert.equal(LH.related('Car repair and maintenance service', salons).ok, false);
  assert.equal(LH.related('Dentist', preset('Dental clinics')).ok, true);
});

test('new search terms learned from Google categories', () => {
  const interior = preset('Interior and fit-out');
  const learned = LH.learnedTerms({ 'Kitchen remodeler': 4, 'Interior designer': 9, Hotel: 5, 'Cabinet maker': 1 }, interior);
  assert.ok(learned.includes('kitchen remodeler'), 'seen 4 times, related, no term yet');
  assert.ok(!learned.includes('interior designer'), 'already a search term');
  assert.ok(!learned.includes('hotel'), 'not related');
  assert.ok(!learned.includes('cabinet maker'), 'seen once only');
});

test('a target in plain words', () => {
  const presets = LH.presetsFor({});
  const t = LH.parseTarget('interior design companies in Business Bay with no website', presets, LH.DEFAULT_AREAS);
  assert.equal(t.what, 'interior design');
  assert.equal(t.where, 'Business Bay, Dubai');
  assert.equal(t.preset.name, 'Interior and fit-out');
  const u = LH.parseTarget('dog groomers near Al Barsha', presets, LH.DEFAULT_AREAS);
  assert.equal(u.where, 'Al Barsha, Dubai');
  assert.match(u.preset.name, /Pets|Vets/);
  assert.equal(LH.parseTarget('ppf', presets, []).where, '');
  assert.equal(LH.parseTarget('calligraphy artists in JLT', presets, []).preset, null, 'not Salons because of "makeup artist": a kind of its own');
  assert.equal(LH.parseTarget('  ', presets, []), null);
});

test('the part of the map on screen', () => {
  assert.deepEqual(LH.mapsViewport('https://www.google.com/maps/search/salon/@25.1855,55.2635,15z?entry=ttu'), { lat: 25.1855, lng: 55.2635, zoom: 15 });
  assert.equal(LH.mapsViewport('https://www.google.com/maps/@25.2,55.3,3000m/data=!3m1!1e3').zoom, 14);
  assert.equal(LH.mapsViewport('https://www.google.com/maps'), null);
  assert.equal(LH.mapsSearchUrl('nail salon', { lat: 25.18551, lng: 55.26349, zoom: 15 }), 'https://www.google.com/maps/search/nail%20salon/@25.18551,55.26349,15z?hl=en');
});

test('searches remember what they brought: the best come back, dead ones wait', () => {
  let stats = {};
  stats = LH.recordSearch(stats, 'ppf|al quoz, dubai', { found: 20, kept: 8 }, NOW - 20 * DAY);
  stats = LH.recordSearch(stats, 'car wrap|al quoz, dubai', { found: 12, kept: 0 }, NOW - 20 * DAY);
  stats = LH.recordSearch(stats, 'tinting|al quoz, dubai', { found: 10, kept: 2 }, NOW - 3 * DAY);
  assert.equal(LH.searchState(stats['ppf|al quoz, dubai'], NOW).ready, true, 'good, and 14 days have passed');
  assert.equal(LH.searchState(stats['car wrap|al quoz, dubai'], NOW).ready, false, 'brought nothing: waits 60 days');
  assert.equal(LH.searchState(stats['tinting|al quoz, dubai'], NOW).ready, false, 'ran 3 days ago');
  const cands = ['ppf', 'car wrap', 'tinting', 'ceramic coating', 'detailing'].map((k) => ({ keyword: k, key: `${k}|al quoz, dubai` }));
  const plan = LH.planSearches(cands, stats, NOW, { cap: 10 });
  assert.deepEqual(plan.list.map((x) => x.keyword), ['ppf', 'ceramic coating', 'detailing']);
  assert.equal(plan.waiting, 2);
  assert.ok(plan.nextAt > NOW);
});

test('new searches from terms that work elsewhere go first, dead terms last', () => {
  let stats = {};
  for (const a of ['a', 'b', 'c']) stats = LH.recordSearch(stats, `dead term|${a}`, { found: 5, kept: 0 }, NOW - DAY);
  stats = LH.recordSearch(stats, 'good term|a', { found: 9, kept: 6 }, NOW - DAY);
  const cands = ['dead term', 'untried', 'good term'].map((k) => ({ keyword: k, key: `${k}|z` }));
  assert.deepEqual(LH.planSearches(cands, stats, NOW, { cap: 3 }).list.map((x) => x.keyword), ['good term', 'untried', 'dead term']);
  assert.equal(LH.termRecord(stats, 'dead term').dead, true);
  assert.deepEqual(LH.bestSearches(stats)[0], { keyword: 'good term', area: 'a', kept: 6, runs: 1, perRun: 6 });
  // The same search on Maps and Bing is one row, spelled the way it was searched.
  const two = { 'nail bar|jlt, dubai': { runs: 1, kept: 3, keyword: 'nail bar', area: 'JLT, Dubai' }, 'bing:nail bar|jlt, dubai': { runs: 1, kept: 1 } };
  assert.deepEqual(LH.bestSearches(two), [{ keyword: 'nail bar', area: 'JLT, Dubai', kept: 4, runs: 1, perRun: 4 }]);
});

test('a run mixes proven searches with new ones to test', () => {
  let stats = {};
  const cands = [];
  for (let i = 0; i < 10; i++) {
    stats = LH.recordSearch(stats, `old${i}|x`, { kept: 10 - i }, NOW - 30 * DAY);
    cands.push({ keyword: `old${i}`, key: `old${i}|x` });
  }
  for (let i = 0; i < 10; i++) cands.push({ keyword: `new${i}`, key: `new${i}|x` });
  const plan = LH.planSearches(cands, stats, NOW, { cap: 10, explore: 0.3 });
  assert.equal(plan.list.length, 10);
  assert.equal(plan.list.filter((x) => x.keyword.startsWith('new')).length, 3);
  assert.equal(plan.list[0].keyword, 'old0', 'the best one first');
});
