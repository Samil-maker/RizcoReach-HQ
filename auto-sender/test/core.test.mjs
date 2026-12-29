import test from 'node:test';
import assert from 'node:assert/strict';
import '../lib/lists.js';
import '../lib/core.js';
const AS = globalThis.AS;
const S = (patch) => AS.settings(patch);
const DAY = 86400000;
const noon = (d = 5) => new Date(2026, 0, d, 12, 0).getTime(); // 5 January 2026 is a Monday
const person = (patch = {}, settings = S()) => AS.person({ phone: '050 123 4567', business: 'Glow Salon', instagram: 'glow.ae', ...patch }, settings, noon());

test('phone numbers, however they are written', () => {
  for (const t of ['050 123 4567', '+971 50 123 4567', '00971501234567', '971501234567', '+971 (0)50 123 4567', '501234567', '٠٥٠١٢٣٤٥٦٧']) assert.equal(AS.phone(t), '+971501234567', t);
  assert.equal(AS.phone('04 123 4567'), '+97141234567');
  assert.equal(AS.phone('+44 7700 900123'), '+447700900123');
  for (const t of ['', '12345', '2024', '800 1234', '+971 50 123', 'call us']) assert.equal(AS.phone(t), '', t);
  assert.deepEqual(AS.phonesIn('Book: 050-123-4567 / wa.me/971551112222, est. 2019, 1,234 Followers'), ['+971501234567', '+971551112222']);
  assert.equal(AS.pickPhone(['+97141234567', '+971501234567']), '+971501234567');
  assert.equal(AS.pickPhone(['+447700900123', '+97141234567']), '', 'only a UAE mobile');
  for (const t of ['04 123 4567', '06 123 4567', '02 123 4567', '+971 4 123 4567', '800 1234', '+971 800 1234', '600 123 456', '+44 7700 900123', '']) assert.equal(AS.isMobile(AS.phone(t)), false, t);
  assert.equal(AS.waLinkPhone('https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F971501234567&e=x'), '+971501234567');
  assert.equal(AS.waLinkPhone('https://api.whatsapp.com/send?phone=971501234567&text=hi'), '+971501234567');
  assert.equal(AS.waLinkPhone('https://wa.me/message/ABC123'), '');
});

test('the three messages are filled in, keep the house style and never invent', () => {
  const s = S();
  for (const offer of Object.keys(AS.OFFERS)) {
    const all = AS.messagesFor(person({ offer }), s, noon());
    assert.equal(all.length, 3);
    for (const m of all) {
      assert.ok(!/[{}[\]]/.test(m), `${offer} has something left to fill in: ${m}`);
      assert.ok(!/[;—–]| - /.test(m), `${offer} has a dash or a semicolon`);
      assert.ok(!/\bfree\b|just following up|https?:/i.test(m), offer);
    }
    assert.ok(all.join(' ').split(/\s+/).length <= 100, `${offer} is long`);
    assert.equal(all[0], 'Hello, good afternoon');
    assert.match(all[1], /^It's Samil from RizcoReach\n\nCame across Glow Salon on Instagram/);
    assert.match(all[2], /^Let me know .*no is fine/);
    for (const part of AS.PARTS) assert.equal(AS.messageProblem(AS.template(s, offer, part)), '');
  }
  const hello = (h) => AS.messagesFor(person(), s, new Date(2026, 0, 5, h).getTime())[0];
  assert.deepEqual([hello(9), hello(12), hello(17), hello(1)], ['Hello, good morning', 'Hello, good afternoon', 'Hello, good evening', 'Hello, good evening']);
  const line = (p) => AS.messagesFor(person(p), s)[1].split('\n\n')[1];
  assert.match(line({ offer: 'website', website: false }), /no website in your bio/);
  for (const website of [true, null]) assert.doesNotMatch(line({ offer: 'website', website }), /no website/);
  assert.doesNotMatch(line({ instagram: '' }), /Instagram and had/);
  assert.equal(AS.messagesFor(person(), S({ messages: { ads: { main: 'We help {business}[[ {first_name}]]' } } }))[1], 'We help Glow Salon');
  assert.match(AS.messageProblem('Hi {nmae}'), /nmae/);
  assert.match(AS.messageProblem('👋'), /words/);
});

test('a message is recognised in the chat, whatever WhatsApp did to it', () => {
  const m = AS.messagesFor(person(), S(), noon())[1];
  assert.ok(AS.sameStart(m.replace(/\s+/g, ' ').slice(0, 120) + '… Read more', m));
  assert.ok(AS.sameStart('Hello, good afternoon 14:05', 'Hello, *good* afternoon'));
  assert.ok(!AS.sameStart('', 'Hello'));
  assert.ok(!AS.sameStart('Hello, good evening', 'Hello, good afternoon'));
});

test('who is next, and when nothing may be sent', () => {
  const s = S({ perDay: 2, days: [1, 2, 3, 4, 5, 6] });
  const one = (id, addedAt, patch) => ({ [id]: { id, phone: '+971501234567', status: 'queued', addedAt, out: 0, ...patch } });
  const people = { ...one('a', 2), ...one('b', 1), ...one('office', 0, { phone: '+97141234567' }), ...one('d', 0, { status: 'done' }) };
  assert.equal(AS.next(people).id, 'b', 'longest waiting first, never an office number');
  const wait = (patch) => AS.waitReason({ settings: s, people, sentToday: 0, nextAt: 0, now: noon(), ...patch });
  assert.equal(wait(), '');
  assert.equal(wait({ now: new Date(2026, 0, 5, 23, 30).getTime() }), '', 'no closing time');
  assert.match(wait({ now: noon(4) }), /day off/); // Sunday
  assert.match(wait({ sentToday: 2 }), /Today's 2/);
  assert.match(wait({ nextAt: noon() + 1 }), /Waiting/);
  assert.match(wait({ people: {} }), /Looking/);
  const half = { ...people, ...one('c', 9, { out: 1 }) };
  assert.equal(AS.next(half).id, 'c', 'who got the hello gets the rest first');
  assert.equal(wait({ people: half, sentToday: 2, nextAt: noon() + 1, now: noon(4) }), '', 'without waiting');
  assert.deepEqual([S({ perDay: 500 }).perDay, S().perDay, S({ gapMin: 9, gapMax: 2 }).gapMax], [100, 100, 9]);
  for (const r of [0, 0.5, 1]) assert.ok(AS.gap(S(), r) >= 4 * 60000 && AS.gap(S(), r) <= 9 * 60000);
});

test('your own wording from version 1 becomes three messages', () => {
  const up = (first) => AS.upgrade({ settings: { messages: { ads: { first } }, perDay: 20, gapMin: 6 }, people: {} }).settings;
  assert.deepEqual(up('Hi there\n\nWe do ads\n\nFor {business}\n\nInterested?').messages.ads, { hello: 'Hi there', main: 'We do ads\n\nFor {business}', close: 'Interested?' });
  assert.deepEqual(up('Hi, want ads?').messages.ads, { main: 'Hi, want ads?' });
  assert.deepEqual([up('x').perDay, up('x').gapMin], [100, 6]);
});

test('adding people: nobody twice, by number or Instagram', () => {
  const s = S();
  const list = AS.parseList('business_name,phone,instagram,website\n"Glow, Salon",050 123 4567,https://www.instagram.com/glow.ae/,\nFit Gym,0551112222,@fit,fit.ae\nNo Number,,,');
  assert.deepEqual(list.map((p) => [p.business, p.phone, p.instagram, p.website]), [['Glow, Salon', '+971501234567', 'glow.ae', null], ['Fit Gym', '+971551112222', 'fit', true], ['No Number', '', '', null]]);
  let r = AS.add({}, {}, list, s, 1);
  assert.deepEqual([r.added, r.known, r.bad], [2, 0, 1]);
  const any = S({ onlyInstagram: false });
  const office = AS.add({}, {}, AS.parseList('Office, 04 123 4567\nToll, 800 1234\nBoth, 04 123 4567, 050 123 4567\nphone in name 06 123 4567 / 052 111 2222'), any);
  assert.deepEqual([Object.keys(office.people), office.office, office.bad], [['+971501234567', '+971521112222'], 1, 1]);
  const removed = { '+971501234567': 'removed', '+971551112222': 5 };
  assert.equal(AS.add({}, removed, [{ phone: '0501234567' }, { phone: '0551112222' }], any).added, 1, 'you can add back who you removed before they got anything');
  assert.equal(AS.add({}, removed, [{ phone: '0501234567', source: 'found' }], any).known, 1, 'it is not found again by itself');
  r = AS.add(r.people, { '+971521112222': 1, '@seen': 1 }, [{ phone: '0501234567' }, { phone: '0521112222' }, { phone: '0523334444', instagram: 'Glow.ae' }, { phone: '0523334445', instagram: 'seen' }], any);
  assert.deepEqual([r.added, r.known], [0, 4]);
  assert.deepEqual(AS.parseList('Glow Salon, 050 123 4567\n0551112222\nCafe Nine 052 111 2222').map((p) => [p.business, p.phone]), [['Glow Salon', '+971501234567'], ['', '+971551112222'], ['Cafe Nine', '+971521112222']]);
  const auto = S({ offer: 'auto' });
  assert.deepEqual([person({ website: false }, auto).offer, person({ website: true }, auto).offer, person({}, auto).offer], ['website', 'ads', 'ads']);
});

test('only businesses from Instagram, and what it finds only with a recent post', () => {
  const s = S();
  const list = AS.parseList('Glow Interiors, @glow.ae, 050 123 4567\nBlue Pools (@blue_pools) 052 111 2222\nhttps://www.instagram.com/oak.joinery/?hl=en, 055 111 2222\nFrom Maps, 056 111 2222, info@maps.ae');
  assert.deepEqual(list.map((p) => [p.business, p.instagram]), [['Glow Interiors', 'glow.ae'], ['Blue Pools', 'blue_pools'], ['', 'oak.joinery'], ['From Maps', '']]);
  const own = AS.add({}, {}, list, s, noon());
  assert.deepEqual([own.added, own.noinsta], [3, 1]);
  assert.equal(AS.add({}, {}, list, S({ onlyInstagram: false }), noon()).added, 4);
  const found = (lastPostAt) => ({ phone: '0501234567', instagram: 'glow.ae', source: 'found', lastPostAt });
  const status = (at) => Object.values(AS.add({}, {}, [found(at)], s, noon()).people)[0].status;
  assert.deepEqual([0, noon() - 40 * DAY, noon() - 29 * DAY].map(status), ['checking', 'checking', 'queued']);
  const first = AS.add({}, {}, [found(0)], s, noon());
  assert.deepEqual([first.added, first.check, AS.next(first.people), AS.nextCheck(first.people).instagram], [0, 1, null, 'glow.ae']);
  const later = AS.add(first.people, {}, [{ ...found(noon() - DAY), phone: '0559998888' }], s, noon());
  assert.deepEqual([later.added, Object.keys(later.people).length, AS.next(later.people).phone], [1, 1, '+971501234567'], 'a post seen later gets them in, once');
  // The rules on who waits already
  const one = (id, patch) => ({ [id]: { id, status: 'queued', source: 'found', instagram: 'x', out: 0, ...patch } });
  const all = { ...one('old'), ...one('proven', { lastPostAt: 5 }), ...one('half', { out: 1 }), ...one('maps', { source: 'list', instagram: '' }), ...one('own', { source: 'list' }), ...one('sent', { status: 'done' }), ...one('busy') };
  assert.deepEqual(Object.values(AS.sortOut(all, s, 'busy')).map((p) => p.status), ['checking', 'queued', 'queued', 'noinsta', 'queued', 'done', 'queued']);
  assert.equal(AS.sortOut(AS.sortOut(all, s), S({ onlyInstagram: false })).maps.status, 'queued');
});

test('when their last post was', () => {
  const now = new Date(2026, 11, 29, 12).getTime();
  const days = (text) => { const t = AS.postedAt(text, now); return t ? Math.round((now - t) / DAY) : null; };
  assert.deepEqual(['120+ likes · 3 days ago', 'Instagram · x\n9 likes · 3 weeks ago\nPool', '4 weeks ago', '1 month ago', '5 hours ago — New villa'].map(days), [3, 27, 34, 59, 0], 'the oldest it can be');
  assert.deepEqual(['12 Dec 2026 — New villa', 'Dec 12, 2026 · New villa', 'x\nDecember 12, 2026'].map(days), [18, 18, 18]);
  assert.deepEqual(['We started 3 days ago in Dubai', 'Offer until 12 Dec 2026 only', 'Opening · 12 Mar 2027', '1,204 followers'].map(days), [null, null, null, null], 'a date in a caption says nothing');
  const s = S();
  const r = (url, text) => ({ url: `https://www.instagram.com/${url}`, title: 't', text });
  const proof = (engine, ...results) => AS.provenBy(results, 'Glow.ae', engine, s, now) > 0;
  assert.equal(proof('google', r('glow.ae/p/1/', 'no date')), true, 'Google was asked for recent ones only');
  assert.equal(proof('bing', r('glow.ae/p/1/', 'no date')), false);
  assert.equal(proof('bing', r('glow.ae/reel/1/', '2 days ago · x')), true);
  assert.equal(proof('google', r('glow.ae/p/1/', '3 months ago')), false);
  assert.equal(proof('google', r('glow.ae/', '2 days ago'), r('other/p/1/', '2 days ago')), false, 'their page is no post, and somebody else is not them');
  assert.match(decodeURIComponent(AS.checkUrl('glow.ae', 'google', s, now)), /q=site:instagram\.com glow\.ae after:2026-11-29&/);
  assert.match(decodeURIComponent(AS.checkUrl('glow.ae', 'bing', s, now)), /q=site:instagram\.com glow\.ae&/);
});

test('what it searches for out of the box', () => {
  const { kinds, areas, exclude, searchesPerDay } = S();
  assert.ok(kinds.length >= 500 && kinds.length <= 1000, String(kinds.length));
  assert.ok(areas.length > 100 && exclude.length > 50);
  assert.equal(searchesPerDay, 500);
  assert.equal(S({ searchesPerDay: 900 }).searchesPerDay, 900);
  assert.deepEqual(S({ kinds: [''], exclude: [] }).kinds, kinds, 'emptied: the built-in list again');
  assert.deepEqual(S({ exclude: [''] }).exclude, []);
  for (const x of ['interior design company', 'villa renovation', 'fit out company', 'swimming pool contractor', 'landscaping company', 'garden design', 'pergola', 'joinery']) assert.ok(kinds.includes(x), x);
});

test('which search comes next', () => {
  const s = S({ kinds: ['pool builder', 'pergola'], areas: ['Dubai', 'JLT'] });
  const memory = {};
  const order = [];
  for (let x; (x = AS.nextSearch(s, memory, noon())); memory[x.key] = { at: noon() + order.length, added: 1 }) order.push(x.key);
  assert.deepEqual(order.slice(0, 5), ['pool builder|dubai|0', 'pergola|dubai|0', 'pool builder|jlt|0', 'pergola|jlt|0', 'pool builder|dubai|1']);
  assert.equal(new Set(order).size, 12);
  assert.equal(AS.nextSearch(s, memory, noon() + 13 * DAY), null);
  assert.equal(AS.nextSearch(s, memory, noon() + 15 * DAY).key, order[0], 'longest ago first');
  const first = { kind: 'pool builder', area: 'Dubai', page: 0, prefix: '050' };
  assert.match(decodeURIComponent(AS.searchUrl(first)), /google\.com\/search\?q=site:instagram\.com pool builder Dubai whatsapp 050&hl=en&gl=ae$/, 'no month, no quotes: those hid nearly everyone');
  assert.match(AS.searchUrl({ ...first, page: 2 }), /&start=20$/);
  assert.match(AS.searchUrl({ ...first, page: 1 }, 'bing'), /bing\.com.*&first=11$/);
  // A kind that brings nobody lets the others go first, and still gets its turn.
  const dry = Object.fromEntries(['dubai|0', 'jlt|0', 'dubai|1'].map((k) => [`pool builder|${k}`, { at: noon(), added: 0 }]));
  const rest = [];
  for (let x; (x = AS.nextSearch(s, { ...dry }, noon())) && rest.length < 9; dry[x.key] = { at: noon(), added: 1 }) rest.push(x.kind);
  assert.deepEqual(rest.slice(0, 6), Array(6).fill('pergola'));
  assert.deepEqual(rest.slice(6), Array(3).fill('pool builder'));
});

test("reading a results page", () => {
  const s = S();
  const r = (url, title, text = '') => ({ url: `https://www.instagram.com/${url}`, title, text });
  const got = AS.readResults(
    [
      r('glow.ae/', '✨ GLOW Interiors | Best in Dubai (@glow.ae) • Instagram photos and videos', '1,234 followers · Book on WhatsApp +971 50 123 4567'),
      r('glow.ae/?hl=en', 'GLOW Interiors (@glow.ae)', '050 999 9999'),
      r('p/XYZ/', 'Before and after of a villa', 'Instagram · opal_landscaping\n120+ likes · 3 weeks ago\nCall 𝟎𝟓𝟓𝟓𝟔𝟎𝟑𝟗𝟑𝟕'),
      r('p/QRS/', 'Pool in Mirdif', '0501112222 nobody says whose post this is'),
      r('fixwell/reel/abc/', '𝗙𝗶𝘅 𝗪𝗲𝗹𝗹 on Instagram: "Villa renovation"', 'no number here'),
      r('fixwell/', 'Fix Well (@fixwell)', 'Renovation. 0\ufe0f\u20e35\ufe0f\u20e35\ufe0f\u20e3 111 2223'),
      r('dxb.jobs/', 'Interior Design Jobs (@dxb.jobs)', '0503334444'),
      r('ranches/', 'Ranches Homes (@ranches)', 'Villa with pool for sale 0503334443'),
      r('sara/', 'Sara (@sara)', 'Mum in Dubai 0503334442'),
      { url: 'https://www.facebook.com/x', title: 'Pools', text: '0503334445' },
      r('tiny/', 'Tiny Pools (@tiny)', '80 Followers, 10 Following, 6 Posts 0503334446'),
      r('big/', 'Big Pools (@big)', '12K Followers, 10 Following, 1,204 Posts. 04 333 4447'),
      r('ceil/', 'contact :- 7999309033 (@ceil)', 'False ceiling 0503334448'),
    ],
    s,
  );
  assert.deepEqual(got.map((g) => [g.business, g.instagram, g.phone]), [
    ['GLOW Interiors', 'glow.ae', '+971501234567'],
    ['', 'opal_landscaping', '+971555603937'],
    ['Fix Well', 'fixwell', '+971551112223'],
    ['Big Pools', 'big', ''],
    ['', 'ceil', '+971503334448'],
  ]);
  assert.match(AS.messagesFor(person({ business: '', instagram: 'ceil' }), s)[1], /Came across your business on Instagram/);
  assert.equal(AS.fits(S({ kinds: ['ladies salon'] }), 'x', 'Best salon in town'), true, 'a kind you added yourself');
});

test('from 2.0 to 2.1', () => {
  const before = { me: 'Sam from RizcoReach', perDay: 60, searchesPerDay: 40, kinds: ['yacht refit', 'ladies salon', 'gym', 'interior design'], areas: ['Dubai', 'Liwa'], exclude: ['spa', 'rival co'], messages: { ads: { main: "It's {me}\n\nHi", hello: '' } }, igToken: 't' };
  const s = AS.upgradeSearch(before);
  assert.deepEqual([s.kinds[0], s.areas[0], s.searchesPerDay, s.perDay, s.igToken, s.me], ['yacht refit', 'Liwa', 500, 60, 't', undefined]);
  assert.ok(!s.kinds.includes('ladies salon') && !s.kinds.includes('gym') && s.kinds.includes('villa renovation'));
  assert.ok(s.exclude.includes('rival co') && s.exclude.includes('jobs'));
  assert.equal(s.messages.ads.main, "It's Sam from RizcoReach\n\nHi");
  assert.deepEqual(AS.upgradeSearch(s).areas.slice(0, 3), ['Liwa', 'Dubai', 'Abu Dhabi'], 'yours, then the built-in order');
});

test("what Meta's API says decides who is active and has a website", () => {
  const s = S({ activeDays: 30 });
  const found = { business: 'Glow', instagram: 'glow.ae', phone: '', website: null };
  assert.equal(AS.withInstagram(found, { bio: '0501234567', link: '', lastPostAt: noon() - 40 * DAY }, s, noon()), null);
  const kept = AS.withInstagram(found, { bio: 'WhatsApp 0501234567', link: 'https://linktr.ee/glow', lastPostAt: noon() - DAY }, s, noon());
  assert.deepEqual([kept.phone, kept.website], ['+971501234567', false]);
  assert.equal(AS.withInstagram(found, { bio: '0501234567', link: '', lastPostAt: noon(), posts: 29 }, s, noon()), null, 'fewer than 30 posts');
  assert.equal(AS.withInstagram(found, { bio: '04 123 4567', link: 'https://wa.me/97141234567', lastPostAt: noon(), posts: 30 }, s, noon()).phone, '');
  assert.equal(AS.withInstagram(found, { bio: '', link: 'https://wa.me/971551112222', lastPostAt: noon() }, s, noon()).phone, '+971551112222');
  assert.equal(AS.withInstagram(found, { bio: '', link: 'https://glow.ae', lastPostAt: noon() }, s, noon()).website, true);
});
