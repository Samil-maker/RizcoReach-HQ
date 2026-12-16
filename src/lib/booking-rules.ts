/**
 * When strategy calls can be booked. Shared by the booking API (netlify/functions/booking.mts) and the
 * booking widget, so both always agree on which times exist.
 *
 * EDIT HERE to change your hours. Times are Dubai time (UTC+4, no daylight saving).
 */
export const BOOKING = {
  /** Days you take calls: 0 = Sunday, 1 = Monday … 6 = Saturday. */
  days: [1, 2, 3, 4, 5, 6],
  /** First call starts at… */
  start: '10:00',
  /** Last call ends by… */
  end: '19:00',
  /** Length of a call, in minutes (also the gap between start times). */
  durationMin: 30,
  /** How soon someone can book, in minutes from now. */
  minNoticeMin: 120,
  /** How far ahead people can book, in days. */
  windowDays: 21,
  /** Days off, e.g. public holidays: 'YYYY-MM-DD'. */
  blocked: [] as string[],
};

const OFFSET_MIN = 240; // Dubai is UTC+4 all year
const DAY_MS = 86_400_000;

const pad = (n: number) => String(n).padStart(2, '0');
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^\d{2}:\d{2}$/;

/** The calendar date (YYYY-MM-DD) in Dubai for a moment in time. */
export function dubaiDate(epochMs: number): string {
  const d = new Date(epochMs + OFFSET_MIN * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The exact moment a Dubai date + time starts, in epoch milliseconds. */
export function slotStart(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d) + (toMin(time) - OFFSET_MIN) * 60_000;
}

/** Day of the week (0 = Sunday) for a Dubai calendar date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Every start time on a date under the rules, before notice and bookings are taken into account. */
export function timesFor(date: string, rules = BOOKING): string[] {
  if (!DATE_RE.test(date) || !rules.days.includes(weekday(date)) || rules.blocked.includes(date)) return [];
  const out: string[] = [];
  for (let t = toMin(rules.start); t + rules.durationMin <= toMin(rules.end); t += rules.durationMin) {
    out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  }
  return out;
}

export const slotKey = (date: string, time: string) => `${date}T${time}`;

/** Bookable days from now, each with its open times (taken slots removed). Days with no times are left out. */
export function schedule(now: number, taken: Set<string>, rules = BOOKING): { date: string; times: string[] }[] {
  const earliest = now + rules.minNoticeMin * 60_000;
  const today = dubaiDate(now);
  const out: { date: string; times: string[] }[] = [];
  for (let i = 0; i <= rules.windowDays; i++) {
    const date = dubaiDate(slotStart(today, '12:00') + i * DAY_MS);
    const times = timesFor(date, rules).filter((t) => slotStart(date, t) >= earliest && !taken.has(slotKey(date, t)));
    if (times.length) out.push({ date, times });
  }
  return out;
}

/** Whether a date + time is a real, open slot under the rules right now (ignoring existing bookings). */
export function isBookable(date: string, time: string, now: number, rules = BOOKING): boolean {
  if (!DATE_RE.test(date) || !TIME_RE.test(time) || !timesFor(date, rules).includes(time)) return false;
  const start = slotStart(date, time);
  return start >= now + rules.minNoticeMin * 60_000 && start <= now + (rules.windowDays + 1) * DAY_MS;
}
