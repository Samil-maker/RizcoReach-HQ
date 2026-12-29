import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../lib/lists.js';
import '../lib/core.js';
const AS = globalThis.AS;
const S = (patch) => AS.settings(patch);
const DAY = 86400000;
const noon = (d = 5) => new Date(2026, 0, d, 12, 0).getTime(); // 5 January 2026 is a Monday
const person = (patch = {}, settings = S()) => AS.person({ business: 'Glow Interiors', instagram: 'glow.ae', ...patch }, settings, noon());

test('what is the same in Auto Sender stays the same', () => {
  for (const f of ['lib/lists.js', 'content/search.js', 'dashboard/dashboard.css']) assert.equal(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), fs.readFileSync(new URL(`../../auto-sender/${f}`, import.meta.url), 'utf8'), f);
});

test('the three messages are filled in, fit in one, keep the house style and never invent', () => {
  for (const offer of Object.keys(AS.OFFERS)) {
    const all = AS.messagesFor(person({ offer }), S(), noon());
    assert.equal(all.length, 3);
    for (const m of all) {
      assert.ok(!/[{}[\]]/.test(m), `${offer} has something left to fill in: ${m}`);
      assert.ok(!/[;—–]| - /.test(m), `${offer} has a dash or a semicolon`);
      assert.ok(!/\bfree\b|just following up|https?:/i.test(m), offer);
    }
    assert.equal(all[0], 'Hello, good afternoon');
    assert.match(all[1], /^It's Samil from RizcoReach\n\nCame across Glow Interiors and/);
    assert.match(all[2], /^Let me know .*no is fine/);
    const one = AS.messagesFor(person({ offer }), S({ blocks: 'one' }), noon());
    assert.deepEqual(one, [all.join('\n\n')], 'all of it, in the same words');
    assert.ok(one[0].split(/\s+/).length <= 100 && one[0].length < 1000, `${offer} is long`);
    for (const part of AS.PARTS) assert.equal(AS.messageProblem(AS.template(S(), offer, part)), '');
  }
  const line = (p) => AS.messagesFor(person(p), S(), noon())[1].split('\n\n')[1];
  assert.match(line({ offer: 'website', website: false }), /no website in your bio/);
  for (const website of [true, null]) assert.doesNotMatch(line({ offer: 'website', website }), /no website/);
  assert.match(line({ business: '' }), /^Came across your page and/);
  assert.equal(AS.messagesFor(person(), S({ messages: { ads: { main: 'We help {business}[[ {first_name}]]' } } }), noon())[1], 'We help Glow Interiors');
  assert.match(AS.messageProblem('Hi {nmae}'), /nmae/);
  assert.match(AS.messageProblem('x'.repeat(500), 'y'.repeat(400)), /850/);
  assert.equal(S({ blocks: 'many' }).blocks, 'three');
  // What you wrote in 1.0, when it was one message
  assert.deepEqual(S({ messages: { ads: 'Hi\n\nWe do ads\n\nFor {business}\n\nInterested?', website: 'Hi, want a site?' } }).messages, { ads: { hello: 'Hi', main: 'We do ads\n\nFor {business}', close: 'Interested?' }, website: { main: 'Hi, want a site?' } });
});

test('a message is told apart from the same one to somebody else', () => {
  const a = AS.messagesFor(person(), S(), noon())[1];
  const b = AS.messagesFor(person({ business: 'Blue Pools', instagram: 'blue' }), S(), noon())[1];
  assert.ok(AS.has(`Today 3:45 PM ${a.replace(/\s+/g, ' ')} Seen`, a));
  assert.ok(!AS.has(b, a));
  assert.ok(!AS.has('', a) && !AS.has('x', ''));
});

test('Instagram names, however they are written', () => {
  for (const t of ['glow.ae', '@glow.ae', ' https://www.instagram.com/glow.ae/?hl=en', 'instagram.com/glow.ae', 'https://ig.me/m/glow.ae']) assert.equal(AS.handle(t), 'glow.ae', t);
  for (const t of ['', 'two words', 'https://www.instagram.com/p/AbC/', 'glow@mail.ae', 'https://glow.ae']) assert.equal(AS.handle(t), '', t);
});

test('adding people: nobody twice', () => {
  const list = AS.parseList('business_name,phone,instagram,website\n"Glow, Interiors",050 123 4567,https://www.instagram.com/Glow.ae/,\nFit Out,0551112222,@fit,fit.ae\nNo Name,,,');
  assert.deepEqual(list.map((p) => [p.business, p.instagram, p.website]), [['Glow, Interiors', 'Glow.ae', null], ['Fit Out', 'fit', true], ['No Name', '', null]]);
  let r = AS.add({}, {}, list, S(), 1);
  assert.deepEqual([Object.keys(r.people), r.added, r.known, r.bad], [['glow.ae', 'fit'], 2, 0, 1]);
  r = AS.add(r.people, { old: 5, off: 'removed' }, [{ instagram: 'GLOW.AE' }, { instagram: 'old' }, { instagram: 'off', source: 'found' }], S());
  assert.deepEqual([r.added, r.known], [0, 3]);
  assert.equal(AS.add({}, { off: 'removed' }, [{ instagram: 'off' }], S()).added, 1, 'you can add back who you removed yourself');
  assert.deepEqual(AS.parseList('Glow, @glow.ae\nfit.out\nhttps://www.instagram.com/pool.co/\nJust a name').map((p) => [p.business, p.instagram]), [['Glow', 'glow.ae'], ['', 'fit.out'], ['', 'pool.co'], ['', '']]);
});

test('your accounts share the businesses out', () => {
  const three = S({ accounts: ['@One', 'two', 'https://www.instagram.com/three/', 'one', ''] }).accounts;
  assert.deepEqual(three, ['one', 'two', 'three']);
  const names = Array.from({ length: 3000 }, (_, i) => `business.${i}`);
  const share = Object.groupBy(names, (n) => AS.owner(n, three));
  for (const a of three) assert.ok(share[a].length > 850 && share[a].length < 1150, `${a} has ${share[a].length}`);
  for (const n of names.slice(0, 200)) assert.equal(AS.owner(n.toUpperCase(), [...three].reverse()), AS.owner(n, three), 'whatever the order of the list');
  const four = names.filter((n) => AS.owner(n, [...three, 'four']) !== AS.owner(n, three));
  assert.ok(four.every((n) => AS.owner(n, [...three, 'four']) === 'four'), 'a new account takes some over, the others keep theirs');
  assert.deepEqual([AS.owner('x', ['one']), AS.owner('x', [])], ['one', '']);
});

test('only pages that still post', () => {
  const want = { minPosts: 30, activeDays: 30 };
  const alt = (t) => `Photo by Glow on ${new Date(t).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. May be an image of pool.`;
  const active = (posts, ...ages) => AS.isActive({ posts, alts: ages.map((d) => alt(noon() - d * DAY)) }, want, noon());
  assert.equal(active(300, 700, 5, 40), true, 'an old one pinned on top changes nothing');
  assert.equal(active(300, 700, 45), false);
  assert.equal(active(29, 1), false);
  assert.equal(active(300), true, 'dates that are not shown are not held against it');
  assert.equal(active(null, 1), true);
  assert.deepEqual([AS.postsIn('1,234 posts'), AS.postsIn('12K Followers, 9 Posts'), AS.postsIn('1.2K posts'), AS.postsIn('no')], [1234, 9, 1200, null]);
});

test('what came of the messages', () => {
  const p = (sent, reply = '') => ({ sent: sent ? [{}] : [], reply });
  assert.deepEqual(AS.results([p(1), p(1, 'replied'), p(1, 'booked'), p(0), p(1)]), { sent: 4, replied: 2, booked: 1, rate: 50 });
  assert.equal(AS.results([]).rate, 0);
});

test('who is next, and when nothing may be sent', () => {
  const s = S({ perDay: 2, days: [1, 2, 3, 4, 5, 6] });
  const one = (id, addedAt, patch) => ({ [id]: { id, instagram: id, status: 'queued', addedAt, ...patch } });
  const people = { ...one('a', 2), ...one('b', 1), ...one('d', 0, { status: 'done' }) };
  assert.equal(AS.next(people).id, 'b');
  const wait = (patch) => AS.waitReason({ settings: s, people, sentToday: 0, nextAt: 0, now: noon(), ...patch });
  assert.equal(wait(), '');
  assert.match(wait({ now: noon(4) }), /day off/); // Sunday
  assert.match(wait({ sentToday: 2 }), /Today's 2/);
  assert.match(wait({ nextAt: noon() + 1 }), /Waiting/);
  assert.match(wait({ people: {} }), /Looking/);
  assert.equal(AS.next({ ...people, ...one('c', 9, { doubt: true }) }).id, 'c', 'a chat that has to be looked at again goes first');
  assert.equal(AS.next({ ...people, ...one('e', 9, { out: 1 }) }).id, 'e', 'and so does who got only the hello');
  assert.deepEqual([S({ perDay: 500 }).perDay, S().perDay], [50, 50]);
});

test('searching, and reading what comes back', () => {
  const s = S();
  assert.ok(s.kinds.length >= 500 && s.areas.length > 100);
  const first = AS.nextSearch(s, {}, noon());
  assert.match(decodeURIComponent(AS.searchUrl(first)), /google\.com\/search\?q=site:instagram\.com interior design company Dubai&hl=en&gl=ae$/);
  const r = (url, title, text = '') => ({ url: `https://www.instagram.com/${url}`, title, text });
  const got = AS.readResults(
    [
      r('glow.ae/', '✨ GLOW Interiors | Best in Dubai (@glow.ae) • Instagram photos and videos', '1,234 followers'),
      r('p/XYZ/', 'Before and after of a villa', 'Instagram · opal_landscaping\nGarden in Jumeirah'),
      r('p/QRS/', 'Pool in Mirdif', 'nobody says whose post this is'),
      r('lofts/', 'London Lofts (@lofts)', 'Renovation in Camden'),
      r('dxbfitout/', 'Fit Out Pro (@dxbfitout)', 'Joinery and gypsum'),
      r('nine/', 'Nine Pools (@nine)', 'Call 050 123 4567'),
      r('ranches/', 'Ranches Homes (@ranches)', 'Villa with pool for sale in Dubai'),
      r('sara/', 'Sara (@sara)', 'Mum in Dubai'),
      r('tiny/', 'Tiny Pools (@tiny)', '80 Followers, 6 Posts. Dubai'),
      r('jobs/', 'Interior Design Jobs (@jobs.uae)', 'Dubai'),
    ],
    s,
  );
  assert.deepEqual(got.map((g) => [g.business, g.instagram]), [['GLOW Interiors', 'glow.ae'], ['', 'opal_landscaping'], ['Fit Out Pro', 'dxbfitout'], ['Nine Pools', 'nine']]);
  const pool = AS.readResults([r('blue/', 'Blue Pools (@blue)', 'Dubai'), r('oak/', 'Oak Joinery (@oak)', 'Dubai')], s, { kind: 'swimming pool contractor', area: 'The Springs Dubai' });
  assert.deepEqual(pool.map((p) => p.looking), ['pool companies in The Springs', ''], 'only when their page says so too');
  assert.match(AS.messagesFor(person({ business: 'Blue Pools', looking: pool[0].looking }), s, noon())[1], /\n\nCame across Blue Pools while looking at pool companies in The Springs and had a quick question about Facebook and Instagram ads\n/);
  assert.equal(AS.looking({ kind: 'villa renovation', area: 'UAE' }, 'Renovation'), 'renovation companies in the UAE');
  assert.equal(AS.looking({ kind: 'villa renovation', area: 'Dubai' }, 'renovations'), 'renovation companies in Dubai');
  assert.equal(AS.withInstagram(got[0], { lastPostAt: noon() - 40 * DAY }, s, noon()), null);
  assert.equal(AS.withInstagram(got[0], { link: 'https://linktr.ee/glow', lastPostAt: noon(), posts: 90 }, s, noon()).website, false);
});
