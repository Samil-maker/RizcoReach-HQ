// Tests for the strategy-call booking API (netlify/functions/booking.mts): `node --test tests/booking.test.mjs`
// Times are written in Dubai time (UTC+4, no daylight saving).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../netlify/functions/booking.mts';
import { BOOKING, schedule, isBookable, slotStart, timesFor, dubaiDate } from '../src/lib/booking-rules.ts';

const at = (s) => Date.parse(s.replace(' ', 'T') + ':00+04:00');
const MON_9 = at('2026-12-14 09:00'); // a Monday morning, before opening

/** An in-memory stand-in for a Netlify Blobs store (list, get, setJSON with onlyIfNew). */
function memStore() {
  const data = new Map();
  return {
    async list({ prefix }) {
      return { blobs: [...data.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
    async get(key) {
      return data.has(key) ? JSON.parse(data.get(key)) : null;
    },
    async setJSON(key, value, o = {}) {
      if (o.onlyIfNew && data.has(key)) return { modified: false };
      data.set(key, JSON.stringify(value));
      return { modified: true };
    },
    peek: (key) => (data.has(key) ? JSON.parse(data.get(key)) : null),
  };
}

const post = (body) => new Request('https://x.test/api/booking', { method: 'POST', body: JSON.stringify(body) });
const get = () => new Request('https://x.test/api/booking');
const person = (extra = {}) => ({ date: '2026-12-15', time: '10:30', name: 'Omar Saeed', email: 'omar@biz.example', phone: '+971 55 123 4567', ...extra });

test('rules: times run from opening until the last call fits, Dubai time', () => {
  const times = timesFor('2026-12-15'); // Tuesday
  assert.equal(times[0], BOOKING.start);
  assert.equal(times.length, ((19 - 10) * 60) / BOOKING.durationMin);
  assert.ok(!times.includes(BOOKING.end), 'no call starts at closing time');
  assert.deepEqual(timesFor('2026-12-13'), [], 'Sunday is closed'); // Sunday
  assert.equal(new Date(slotStart('2026-12-15', '10:30')).toISOString(), '2026-12-15T06:30:00.000Z');
  assert.equal(dubaiDate(Date.parse('2026-12-14T21:30:00Z')), '2026-12-15', 'after 20:00 UTC it is already tomorrow in Dubai');
});

test('rules: minimum notice and the booking window', () => {
  const now = at('2026-12-15 10:00');
  assert.equal(isBookable('2026-12-15', '10:30', now), false, 'too soon');
  assert.equal(isBookable('2026-12-15', '12:00', now), true);
  assert.equal(isBookable('2026-12-15', '12:15', now), false, 'not a real start time');
  assert.equal(isBookable('2027-02-01', '12:00', now), false, 'beyond the window');
  const days = schedule(now, new Set());
  assert.equal(days[0].date, '2026-12-15');
  assert.equal(days[0].times[0], '12:00');
  assert.ok(days.every((d) => new Date(d.date + 'T00:00:00Z').getUTCDay() !== 0), 'no Sundays offered');
});

test('GET lists open days and hides booked slots', async () => {
  const store = memStore();
  await handle(post(person()), store, MON_9);
  const res = await handle(get(), store, MON_9);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.timezone, 'Asia/Dubai');
  const tue = body.days.find((d) => d.date === '2026-12-15');
  assert.ok(tue && !tue.times.includes('10:30'), 'the booked time is gone');
  assert.ok(tue.times.includes('11:00'));
});

test('POST books a slot once, and the same time cannot be booked twice', async () => {
  const store = memStore();
  const ok = await handle(post(person()), store, MON_9);
  assert.equal(ok.status, 201);
  const body = await ok.json();
  assert.equal(body.start, '2026-12-15T06:30:00.000Z');
  assert.equal(body.end, '2026-12-15T07:00:00.000Z');
  assert.equal(store.peek('slot/2026-12-15T10:30').name, 'Omar Saeed');

  const again = await handle(post(person({ email: 'someone@else.example' })), store, MON_9);
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error, 'slot_taken');
});

test('one upcoming booking per email, a new one is fine once it has passed', async () => {
  const store = memStore();
  await handle(post(person()), store, MON_9);
  const second = await handle(post(person({ time: '11:00', email: 'OMAR@biz.example' })), store, MON_9);
  assert.equal(second.status, 409);
  assert.deepEqual(await second.json(), { error: 'already_booked', date: '2026-12-15', time: '10:30' });

  const later = at('2026-12-16 09:00');
  const next = await handle(post(person({ date: '2026-12-17', time: '11:00' })), store, later);
  assert.equal(next.status, 201);
});

test('validation: details, unknown times and the honeypot', async () => {
  const store = memStore();
  const bad = await handle(post(person({ name: 'A', email: 'nope', phone: '12' })), store, MON_9);
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).fields, ['name', 'email', 'phone']);

  const sunday = await handle(post(person({ date: '2026-12-20' })), store, MON_9);
  assert.equal(sunday.status, 409);
  assert.equal((await sunday.json()).error, 'slot_unavailable');

  const bot = await handle(post(person({ website: 'http://spam.example' })), store, MON_9);
  assert.equal(bot.status, 201);
  assert.equal(store.peek('slot/2026-12-15T10:30'), null, 'a bot never takes a slot');

  const notJson = await handle(new Request('https://x.test/api/booking', { method: 'POST', body: '{' }), store, MON_9);
  assert.equal(notJson.status, 400);
  const put = await handle(new Request('https://x.test/api/booking', { method: 'PUT' }), store, MON_9);
  assert.equal(put.status, 405);
});
