import type { Config, Context } from '@netlify/functions';
import { getStore } from '@netlify/blobs';
import { createHash } from 'node:crypto';
import { BOOKING, schedule, isBookable, slotStart, slotKey } from '../../src/lib/booking-rules.ts';

/**
 * Strategy-call booking for the website's own booking page (no Calendly).
 *
 * GET  /api/booking  → the open slots for the next few weeks (Dubai time).
 * POST /api/booking  → books one slot: { date, time, name, email, phone, business?, notes?, website? (honeypot) }.
 *
 * Each booked slot is its own create-once blob (`slot/<date>T<time>`), so two people can never get the same
 * time. One upcoming booking per email (`who/<hash>`). The site owner is told about each booking through the
 * Netlify "contact" form, which the widget submits after a successful booking.
 */

export interface BookingStore {
  list(opts: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
  get(key: string, opts: { type: 'json' }): Promise<unknown>;
  setJSON(key: string, value: unknown, opts?: { onlyIfNew?: boolean }): Promise<{ modified: boolean }>;
}

const MAX_BODY = 8_000;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);

async function takenSlots(store: BookingStore): Promise<Set<string>> {
  const { blobs } = await store.list({ prefix: 'slot/' });
  return new Set(blobs.map((b) => b.key.slice('slot/'.length)));
}

export async function handle(req: Request, store: BookingStore, now = Date.now()): Promise<Response> {
  try {
    if (req.method === 'GET') {
      const days = schedule(now, await takenSlots(store));
      return json({ timezone: 'Asia/Dubai', durationMin: BOOKING.durationMin, days });
    }

    if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

    const raw = await req.text();
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413);
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(raw);
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    if (!b || typeof b !== 'object') return json({ error: 'bad_json' }, 400);

    // Honeypot: bots fill every field. Pretend it worked.
    if (str(b.website, 200)) return json({ ok: true }, 201);

    const date = str(b.date, 10);
    const time = str(b.time, 5);
    const name = str(b.name, 80);
    const email = str(b.email, 120).toLowerCase();
    const phone = str(b.phone, 30);
    const digits = phone.replace(/\D/g, '');
    const errors: string[] = [];
    if (name.length < 2) errors.push('name');
    if (!EMAIL_RE.test(email)) errors.push('email');
    if (digits.length < 7 || digits.length > 15) errors.push('phone');
    if (errors.length) return json({ error: 'invalid', fields: errors }, 400);
    if (!isBookable(date, time, now)) return json({ error: 'slot_unavailable' }, 409);

    const who = `who/${hash(email)}`;
    const existing = (await store.get(who, { type: 'json' })) as { date?: string; time?: string; start?: number } | null;
    if (existing?.start && existing.start > now && existing.date && existing.time) {
      return json({ error: 'already_booked', date: existing.date, time: existing.time }, 409);
    }

    const start = slotStart(date, time);
    const booking = {
      date,
      time,
      start,
      end: start + BOOKING.durationMin * 60_000,
      name,
      email,
      phone,
      business: str(b.business, 120),
      notes: str(b.notes, 1000),
      lang: str(b.lang, 2) === 'ar' ? 'ar' : 'en',
      createdAt: now,
    };
    const { modified } = await store.setJSON(`slot/${slotKey(date, time)}`, booking, { onlyIfNew: true });
    if (!modified) return json({ error: 'slot_taken' }, 409);
    await store.setJSON(who, { date, time, start });

    return json({ ok: true, date, time, start: new Date(start).toISOString(), end: new Date(booking.end).toISOString() }, 201);
  } catch {
    return json({ error: 'server_error' }, 500);
  }
}

// Deploy previews and local runs get their own store, so testing never blocks a real slot.
export default async (req: Request, context: Context) => {
  const ctx = context.deploy?.context;
  const name = ctx === 'production' ? 'bookings' : `bookings-${ctx || 'dev'}`;
  return handle(req, getStore({ name, consistency: 'strong' }));
};

export const config: Config = {
  path: '/api/booking',
  method: ['GET', 'POST'],
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
