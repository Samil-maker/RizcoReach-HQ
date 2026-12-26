import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.equal(AS.pickPhone(['+447700900123']), '');
  assert.equal(AS.waLinkPhone('https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F971501234567&e=x'), '+971501234567');
  assert.equal(AS.waLinkPhone('https://api.whatsapp.com/send?phone=971501234567&text=hi'), '+971501234567');
  assert.equal(AS.waLinkPhone('https://wa.me/message/ABC123'), '');
});

test('every message is filled in, keeps the house style and never invents', () => {
  const s = S();
  for (const offer of Object.keys(AS.OFFERS)) {
    for (const key of Object.keys(AS.MESSAGE_LABELS)) {
      const m = AS.messageFor(person({ offer }), s, key);
      assert.ok(!/[{}[\]]/.test(m), `${offer} ${key} has something left to fill in`);
      assert.ok(!/[;—–]| - /.test(m), `${offer} ${key} has a dash or a semicolon`);
      assert.ok(!/\bfree\b|just following up/i.test(m), `${offer} ${key}`);
      assert.equal(AS.messageProblem(AS.template(s, offer, key)), '');
      assert.ok(m.split(/\s+/).length <= 100, `${offer} ${key} is long`);
    }
    const first = AS.messageFor(person({ offer }), s);
    assert.ok(!/https?:/.test(first), 'no link in the first message');
    assert.match(first, /Samil from RizcoReach/);
    assert.match(first, /no is fine/);
  }
  const line = (p) => AS.messageFor(person(p), s).split('\n\n')[1];
  assert.match(line({ offer: 'website', website: false }), /no website in your bio/);
  for (const website of [true, null]) assert.doesNotMatch(line({ offer: 'website', website }), /no website/);
  assert.doesNotMatch(line({ instagram: '' }), /Instagram and had/);
  assert.equal(AS.messageFor(person(), S({ messages: { ads: { first: 'Hello {business}[[ {first_name}]]' } } })), 'Hello Glow Salon');
  assert.match(AS.messageProblem('Hi {nmae}'), /nmae/);
});

test('replies are read by plain rules, and anything unclear is left alone', () => {
  const means = {
    yes: ['Yes', 'yes please', 'Sure', 'Ok', '👍', 'No problem, send it', 'Can you send me details', 'Interested', 'نعم', 'tell me more'],
    no: ['No', 'No thanks', 'not interested', 'Stop', 'please dont message me', 'who gave you my number', 'لا شكرا', 'Please stop', 'where did you get my number?'],
    later: ['not now', 'Not yet', 'maybe after eid', 'contact me next month'],
    price: ['how much?', 'What are your prices', 'send me the price', 'بكم'],
    who: ['Who is this?', 'who are you', 'Hi who is this'],
    ask: ['Do you do TikTok?', 'How does it work?', 'What do you need from us?'],
    other: ['we already have an agency', 'Good morning', 'Hello', 'Ahmed handles this'],
    auto: ['Thank you for contacting Glow Salon! Please let us know how we can help you.', 'Welcome to Glow! Our working hours are 9 to 9'],
  };
  for (const [want, list] of Object.entries(means)) for (const t of list) assert.equal(AS.readReply(t), want, t);
  assert.equal(AS.readReply(['Thank you for contacting us', 'Yes send it']), 'yes');
  assert.equal(AS.readReply(['Yes', 'actually no thanks']), 'no');
});

test('what happens to someone after each result', () => {
  const s = S({ followUps: 1 });
  let p = AS.after(person(), { kind: 'sent', key: 'first', text: 'x' }, s, noon());
  assert.deepEqual([p.status, p.step, p.dueAt], ['waiting', 1, noon() + 3 * DAY]);
  const greeting = AS.after(p, { kind: 'reply', replies: ['Thank you for contacting us'] }, s, noon());
  assert.deepEqual([greeting.status, greeting.dueAt], ['waiting', p.dueAt], 'an automatic greeting changes nothing');
  assert.equal(AS.after(p, { kind: 'reply', replies: ['no'] }, s).status, 'no');
  assert.equal(AS.after(p, { kind: 'reply', replies: ['ok we will see'] }, S({ autoReply: false })).status, 'replied');
  let r = AS.after(p, { kind: 'reply', replies: ['yes'] }, s);
  assert.deepEqual([r.status, r.answer], ['answering', 'yes']);
  r = AS.after(r, { kind: 'sent', key: 'yes', text: 'y' }, s);
  assert.deepEqual([r.status, r.answers], ['answered', ['yes']]);
  assert.equal(AS.after(r, { kind: 'reply', replies: ['how much'] }, s).answer, 'price', 'a new question gets its answer');
  assert.equal(AS.after(r, { kind: 'reply', replies: ['yes'] }, s).status, 'replied', 'the same answer is never given twice');
  p = AS.after(p, { kind: 'sent', key: 'follow1', text: 'x' }, s, noon());
  assert.equal(p.status, 'done');
  assert.equal(AS.after(person(), { kind: 'unsure', key: 'first', text: 'x' }, s).status, 'check');
  assert.equal(AS.after(p, { kind: 'human' }, s).human, true);
});

test('who is next, and when nothing may be sent', () => {
  const s = S({ perDay: 2, days: [1, 2, 3, 4, 5], from: '09:00', to: '18:00' });
  const people = { a: { id: 'a', status: 'queued', step: 0, dueAt: 1 }, b: { id: 'b', status: 'waiting', step: 1, dueAt: 5 }, c: { id: 'c', status: 'waiting', step: 1, dueAt: noon() + DAY }, d: { id: 'd', status: 'no', step: 1, dueAt: 0 } };
  assert.equal(AS.next(people, noon()).id, 'b', 'a due follow up first');
  assert.equal(AS.next(people, noon(), 0).id, 'a', 'follow ups turned off');
  const wait = (patch) => AS.waitReason({ settings: s, people, sentToday: 0, nextAt: 0, now: noon(), ...patch });
  assert.equal(wait(), '');
  assert.match(wait({ now: noon(4) }), /Outside/); // Sunday
  assert.match(wait({ now: new Date(2026, 0, 5, 18, 0).getTime() }), /Outside/);
  assert.match(wait({ sentToday: 2 }), /Today's 2/);
  assert.match(wait({ nextAt: noon() + 1 }), /Waiting/);
  assert.match(wait({ people: {} }), /Looking/);
  assert.equal(S({ perDay: 500 }).perDay, AS.MAX_PER_DAY);
  assert.deepEqual([S({ gapMin: 9, gapMax: 2 }).gapMax, S({ from: '25:00' }).from], [9, '09:00']);
  for (const r of [0, 0.5, 1]) assert.ok(AS.gap(S(), r) >= 4 * 60000 && AS.gap(S(), r) <= 9 * 60000);
});

test('adding people: nobody twice, by number or Instagram', () => {
  const s = S();
  const list = AS.parseList('business_name,phone,instagram,website\n"Glow, Salon",050 123 4567,https://www.instagram.com/glow.ae/,\nFit Gym,0551112222,@fit,fit.ae\nNo Number,,,');
  assert.deepEqual(list.map((p) => [p.business, p.phone, p.instagram, p.website]), [['Glow, Salon', '+971501234567', 'glow.ae', null], ['Fit Gym', '+971551112222', 'fit', true], ['No Number', '', '', null]]);
  let r = AS.add({}, {}, list, s, 1);
  assert.deepEqual([r.added, r.known, r.bad], [2, 0, 1]);
  r = AS.add(r.people, { '+971521112222': 1, '@seen': 1 }, [{ phone: '0501234567' }, { phone: '0521112222' }, { phone: '0523334444', instagram: 'Glow.ae' }, { phone: '0523334445', instagram: 'seen' }], s);
  assert.deepEqual([r.added, r.known], [0, 4]);
  assert.deepEqual(AS.parseList('Glow Salon, 050 123 4567\n0551112222\nCafe Nine 052 111 2222').map((p) => [p.business, p.phone]), [['Glow Salon', '+971501234567'], ['', '+971551112222'], ['Cafe Nine', '+971521112222']]);
  const auto = S({ offer: 'auto' });
  assert.deepEqual([person({ website: false }, auto).offer, person({ website: true }, auto).offer, person({}, auto).offer], ['website', 'ads', 'ads']);
});

test('searching Google and reading its results', () => {
  const s = S({ kinds: ['ladies salon', 'gym'], areas: ['Dubai', 'JLT'] });
  const all = AS.searches(s);
  assert.equal(all.length, 12);
  assert.equal(new Set(all.map((x) => x.key)).size, 12);
  const first = AS.nextSearch(s, {}, noon());
  assert.match(decodeURIComponent(AS.searchUrl(first)), /site:instagram\.com "ladies salon" "Dubai".*tbs=qdr:m/);
  const memory = Object.fromEntries(all.map((x) => [x.key, { at: noon(), added: 0 }]));
  assert.equal(AS.nextSearch(s, memory, noon() + 20 * DAY), null);
  memory[all[3].key].added = 2;
  assert.equal(AS.nextSearch(s, memory, noon() + 20 * DAY).key, all[3].key);

  const r = (url, title, text = '') => ({ url, title, text });
  const got = AS.readResults(
    [
      r('https://www.instagram.com/glow.ae/', '✨ GLOW Salon | Best in Dubai (@glow.ae) • Instagram photos and videos', '1,234 followers · Book on WhatsApp +971 50 123 4567'),
      r('https://www.instagram.com/glow.ae/?hl=en', 'GLOW Salon (@glow.ae)', '050 999 9999'),
      r('https://www.instagram.com/p/XYZ/', 'Someone on Instagram: "salon"', '0501112222'),
      r('https://www.instagram.com/fitgym/reel/abc/', '𝗙𝗶𝘁 𝗚𝘆𝗺 on Instagram: "Join us"', 'no number here'),
      r('https://www.instagram.com/lotus.spa/', 'Lotus Spa (@lotus.spa)', '0503334444'),
      r('https://www.facebook.com/x', 'X', '0503334445'),
    ],
    s,
  );
  assert.deepEqual(got.map((g) => [g.business, g.instagram, g.phone]), [['GLOW Salon', 'glow.ae', '+971501234567'], ['Fit Gym', 'fitgym', '']]);
});

test("what Meta's API says decides who is active and has a website", () => {
  const s = S({ activeDays: 30 });
  const found = { business: 'Glow', instagram: 'glow.ae', phone: '', website: null };
  assert.equal(AS.withInstagram(found, { bio: '0501234567', link: '', lastPostAt: noon() - 40 * DAY }, s, noon()), null);
  const kept = AS.withInstagram(found, { bio: 'WhatsApp 0501234567', link: 'https://linktr.ee/glow', lastPostAt: noon() - DAY }, s, noon());
  assert.deepEqual([kept.phone, kept.website], ['+971501234567', false]);
  assert.equal(AS.withInstagram(found, { bio: '', link: 'https://wa.me/971551112222', lastPostAt: noon() }, s, noon()).phone, '+971551112222');
  assert.equal(AS.withInstagram(found, { bio: '', link: 'https://glow.ae', lastPostAt: noon() }, s, noon()).website, true);
});

test('which chats to open for a reply', () => {
  const sent = [{ at: 1, key: 'first', text: 'x' }];
  const people = { a: { id: 'a', phone: '+971501234567', business: 'Glow', status: 'done', sent, peek: 'old' }, b: { id: 'b', phone: '+971551112222', business: 'Fit Gym', status: 'waiting', sent, looks: [50, 90] }, c: { id: 'c', phone: '+971521112222', business: 'New', status: 'queued', sent: [] } };
  const ids = (chats, now = 10) => AS.repliesIn(chats, people, now).map((r) => r.id);
  assert.deepEqual(ids([{ title: '+971 50 123 4567', preview: 'yes', theirs: true }]), ['a']);
  assert.deepEqual(ids([{ title: '+971 50 123 4567', preview: 'old', theirs: true }]), [], 'read already');
  assert.deepEqual(ids([{ title: '+971 50 123 4567', preview: 'yes', theirs: false }]), [], 'the last message is ours');
  assert.deepEqual(ids([{ title: '~Fit Gym', preview: 'hi', theirs: true }, { title: 'Mum', preview: 'call me', theirs: true }, { title: '+971 52 111 2222', preview: 'hi', theirs: true }]), ['b']);
  assert.deepEqual(ids([], 60), ['b'], 'a planned look');
  people.b.human = true;
  assert.deepEqual(ids([], 60), []);
});
