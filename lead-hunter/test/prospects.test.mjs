// Unit tests for businesses found on Google Maps and Instagram: `node --test lead-hunter/test/*.test.mjs`
import test from 'node:test';
import assert from 'node:assert/strict';

await import('../lib/common.js');
await import('../lib/emails.js');
await import('../lib/fit.js');
await import('../lib/prospects.js');
const LH = globalThis.LH;

const prospect = (o) => ({ kind: 'prospect', pageName: o.name, website: o.website || null, phones: (o.phones || []).map((n) => ({ number: n, source: 'google' })), countries: ['AE'], sources: o.sources || {}, keywords: [], emails: [], ...o.extra });

test('nameMatch treats plurals and company suffixes as the same name', () => {
  assert.ok(LH.nameMatch('Glow Aesthetics Clinic LLC', 'Glow Aesthetic Clinic') >= 0.85);
  assert.ok(LH.nameMatch('Glow', 'Glow Aesthetic Clinic') < 0.85, 'a one-word name alone is not enough');
});

test('prospectKeys de-duplicate across Maps, domain and phone', () => {
  const keys = LH.prospectKeys({ maps: { placeId: 'ChIJ1' }, website: 'https://www.glow.example/x', phones: ['+971501234567'] });
  assert.deepEqual(keys, ['m:ChIJ1', 'd:glow.example', 'p:+971501234567']);
  assert.deepEqual(LH.prospectKeys({ maps: { placeId: 'x' }, website: 'https://instagram.com/glow' }), ['m:x'], 'social links are not websites');
});

test('a business from Google Maps: the cold email row says Google Maps, and what its ads do no longer matters', () => {
  const settings = { ...LH.DEFAULT_SETTINGS };
  const p = prospect({ name: 'Shine PPF', website: 'https://shine.example/', phones: ['+971501234567'], sources: { maps: { placeId: 'x', reviews: 120, rating: 4.7 } }, extra: { niche: 'Car detailing & PPF', status: 'new' } });
  // No website, Google says they just opened, found on Google Maps: in the cold email file, and it says so.
  const r = LH.coldEmailExport([{ ...p, id: 'p1', website: null, emails: ['hi@shine.example'], emailCheck: { 'hi@shine.example': { s: 'dns' } }, openSignals: [{ kind: 'google', text: 'Recently opened', at: Date.now() }], adCheck: { state: 'running' } }], settings);
  const col = (name) => r.rows[0][LH.COLD_EMAIL_HEAD.indexOf(name)];
  assert.deepEqual([col('business_name'), col('email'), col('website'), col('source'), col('niche'), col('status')], ['Shine PPF', 'hi@shine.example', '', 'Google Maps', 'Car', 'New']);
});

test('a website Google Maps lists that is really an Instagram profile is not a website', () => {
  assert.equal(LH.linkKind('https://www.instagram.com/glossyppf/'), 'instagram');
  assert.equal(LH.igFromUrl(LH.unwrapLink('https://l.instagram.com/?u=https%3A%2F%2Fwww.instagram.com%2Fglossyppf%2F')), 'glossyppf');
  assert.deepEqual(LH.prospectKeys({ maps: { placeId: 'x' }, website: 'https://www.instagram.com/glossyppf/' }), ['m:x']);
});


test('Google results: Instagram profiles with the email in their bio, business websites, never directories or lists', () => {
  const r = [
    { url: 'https://www.instagram.com/bloombeautydxb/', title: 'Bloom Beauty Lounge (@bloombeautydxb) • Instagram photos and videos', text: 'Ladies salon in JLT. Bookings bloom.beauty.dxb@gmail.com or 050 111 2201' },
    { url: 'https://www.instagram.com/p/C1x2y3/', title: 'A post', text: 'someone@gmail.com' },
    { url: 'https://glowsalon.ae/contact', title: 'Glow Salon | Hair and nails in JLT', text: 'Email info@glowsalon.ae, or partner@other.com' },
    { url: 'https://www.timeoutdubai.com/x', title: 'Glow Salon review', text: '' },
    { url: 'https://example.ae/', title: 'Top 10 salons in JLT', text: '' },
    { url: 'https://www.yellowpages-uae.com/x', title: 'Salons in JLT', text: '' },
  ];
  const items = LH.googleItems(r, 'web');
  assert.deepEqual(items.map((x) => x.name), ['Bloom Beauty Lounge', 'Glow Salon']);
  assert.deepEqual([items[0].instagram.username, items[0].emails, items[0].phones], ['bloombeautydxb', ['bloom.beauty.dxb@gmail.com'], ['+971501112201']]);
  assert.deepEqual([items[1].website, items[1].emails], ['https://glowsalon.ae/', ['info@glowsalon.ae']], 'only an email at their own domain');
  assert.deepEqual(LH.googleItems(r, 'ig').map((x) => x.name), ['Bloom Beauty Lounge'], 'an Instagram search keeps only profiles');
  assert.equal(LH.prospectKeys(items[1]).join(), 'd:glowsalon.ae,e:info@glowsalon.ae', 'the same email elsewhere is the same business');
  // Finding a business's own Instagram: the name has to match, or the handle has to spell it.
  assert.equal(LH.pickInstagram(r, 'Bloom Beauty Lounge').handle, 'bloombeautydxb');
  assert.equal(LH.pickInstagram([{ url: 'https://www.instagram.com/velvethair.dxb/', title: 'VH (@velvethair.dxb) • Instagram', text: '' }], 'Velvet Hair').handle, 'velvethair.dxb');
  assert.equal(LH.pickInstagram(r, 'Rose Petal Spa'), null, 'another business is not theirs');
});

test('email searches: Facebook pages and directory listings that show an email, never the directory\'s own or a list', () => {
  const r = [
    { url: 'https://www.facebook.com/glowladiessalon/', title: 'Glow Ladies Salon - Home | Facebook', text: 'Glow Ladies Salon, Al Barsha. Email glowsalon.dxb@gmail.com · Call 055 123 4567' },
    { url: 'https://www.yellowpages-uae.com/uae/fixit-ac', title: 'FixIt AC Services | Al Quoz, Dubai - Yellow Pages UAE', text: 'FixIt AC Services. fixit.ac@hotmail.com. Contact info@yellowpages-uae.com' },
    { url: 'https://www.dubaibizdirectory.com/salons', title: 'Salons in Dubai', text: 'a@gmail.com b@gmail.com c@gmail.com' },
    { url: 'https://bloomnails.ae/', title: 'Bloom Nails | Nail studio in JLT', text: 'Book on bloomnails@gmail.com or info@bloomnails.ae, not partner@other.com' },
    { url: 'https://www.facebook.com/somepage/', title: 'Best salons in Dubai | Facebook', text: 'x.salon@gmail.com' },
    { url: 'https://www.timeoutdubai.com/x', title: 'Salon news', text: 'no email here' },
  ];
  const items = LH.googleItems(r, 'mail');
  assert.deepEqual(items.map((x) => x.name), ['Glow Ladies Salon', 'FixIt AC Services', 'Bloom Nails']);
  assert.deepEqual([items[0].website, items[0].emails, items[0].phones], ['https://www.facebook.com/glowladiessalon/', ['glowsalon.dxb@gmail.com'], ['+971551234567']], 'the Facebook page is kept, as their Facebook');
  assert.deepEqual([items[1].website, items[1].emails], [null, ['fixit.ac@hotmail.com']], "the directory's own address is never theirs");
  assert.deepEqual([items[2].website, items[2].emails], ['https://bloomnails.ae/', ['bloomnails@gmail.com', 'info@bloomnails.ae']]);
  assert.equal(LH.prospectKeys(items[1]).join(), 'e:fixit.ac@hotmail.com');
});

test('the Ad Library check: their own ads by name or Facebook page, never a stranger\'s, and no claim when it did not load', () => {
  const lead = { pageName: 'Glow Ladies Salon', socials: { facebook: 'https://www.facebook.com/glowladiessalon/' } };
  const t0 = Date.UTC(2026, 9, 1);
  const ads = [
    { pageId: '1', pageName: 'Glow Ladies Salon', pageUrl: 'https://www.facebook.com/glowladiessalon', active: true, start: t0 },
    { pageId: '1', pageName: 'Glow Ladies Salon', pageUrl: 'https://www.facebook.com/glowladiessalon', active: true, start: t0 + 864e5 },
    { pageId: '2', pageName: 'Glow Car Wash', pageUrl: 'https://www.facebook.com/glowcarwash', active: true, start: t0 },
  ];
  assert.deepEqual(LH.adsVerdict(lead, ads), { state: 'running', count: 2, since: t0, pageName: 'Glow Ladies Salon' });
  assert.equal(LH.adsVerdict({ pageName: 'Rose Petal Spa' }, ads).state, 'none', 'other businesses with ads are not theirs');
  assert.equal(LH.adsVerdict({ pageName: 'Bloom' }, [{ pageName: 'Something else', pageUrl: 'https://www.facebook.com/bloomdxb', active: true }].concat([]), true).state, 'none');
  assert.equal(LH.adsVerdict({ pageName: 'Bloom', socials: { facebook: 'https://www.facebook.com/bloomdxb/' } }, [{ pageName: 'Bloom Dubai Official', pageUrl: 'https://www.facebook.com/bloomdxb', active: true }]).state, 'running', 'their own page');
  assert.equal(LH.adsVerdict(lead, [], false).state, 'unknown', 'the search did not load: no claim');
  assert.equal(LH.adsVerdict(lead, [], true).state, 'none');
  assert.equal(LH.adsCheckText({ adsCheck: { state: 'running' } }), 'running ads');
  assert.equal(LH.adsCheckText({ adsCheck: { state: 'none' } }), 'not running ads');
  assert.equal(LH.adsCheckText({ adsCheck: { state: 'unknown' } }), '');
});
