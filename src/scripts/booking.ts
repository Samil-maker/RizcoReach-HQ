import { slotStart, BOOKING } from '../lib/booking-rules';
import { submitLead, isEmail, readPrefill } from './lead';

/**
 * Strategy-call booking widget: month calendar → time → details → booked.
 * Slots come from /api/booking (netlify/functions/booking.mts). After a booking, the details are also sent to
 * the Netlify "contact" form (lead_source "booking:…") so the site owner gets the usual email.
 */

type Day = { date: string; times: string[] };
type Copy = Record<string, any>;

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const el = <T extends HTMLElement = HTMLElement>(tag: string, cls = '', text = '') => {
  const n = document.createElement(tag) as T;
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};

export function initBooking(root: HTMLElement) {
  const t: Copy = JSON.parse(root.dataset.i18n!);
  const ar = root.dataset.lang === 'ar';
  const loc = ar ? 'ar-AE-u-nu-latn' : 'en-GB';
  const source = root.dataset.source || 'book';
  const wa = root.dataset.wa!;
  const q = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s)!;

  const fmtDay = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const fmtMonth = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const fmtTime = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Dubai' });
  const fmtDow = new Intl.DateTimeFormat(loc, { weekday: 'short', timeZone: 'UTC' });
  const dayLabel = (date: string) => fmtDay.format(new Date(`${date}T12:00:00Z`));
  const timeLabel = (date: string, time: string) => fmtTime.format(new Date(slotStart(date, time)));
  const whenLabel = (date: string, time: string) => `${dayLabel(date)}, ${timeLabel(date, time)}`;

  let days = new Map<string, string[]>();
  let ym: [number, number] = [0, 0]; // year, month (0-based) shown
  let range: [string, string] = ['', '']; // first / last month with open days, as YYYY-MM
  let date = '';
  let time = '';

  const steps = Array.from(root.querySelectorAll<HTMLElement>('[data-bk-step]'));
  const status = q('[data-bk-status]');
  const show = (name: string) => {
    steps.forEach((s) => (s.hidden = s.dataset.bkStep !== name));
    root.dataset.step = name;
  };
  const picked = q('[data-bk-picked]');
  const setPicked = () => {
    picked.hidden = !(date && time);
    if (date && time) q('[data-bk-picked-text]').textContent = whenLabel(date, time);
  };

  // ---- Calendar ----------------------------------------------------------
  const dow = q('[data-bk-dow]');
  for (let i = 0; i < 7; i++) dow.appendChild(el('span', '', fmtDow.format(new Date(Date.UTC(2026, 11, 14 + i))))); // Mon…Sun
  const grid = q('[data-bk-days]');
  const monthEl = q('[data-bk-month]');
  const prev = q<HTMLButtonElement>('[data-bk-prev]');
  const next = q<HTMLButtonElement>('[data-bk-next]');
  const ymKey = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`;

  const renderMonth = () => {
    const [y, m] = ym;
    monthEl.textContent = fmtMonth.format(new Date(Date.UTC(y, m, 1)));
    prev.disabled = ymKey(y, m) <= range[0];
    next.disabled = ymKey(y, m) >= range[1];
    grid.innerHTML = '';
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday first
    for (let i = 0; i < lead; i++) grid.appendChild(el('span', 'bk__day bk__day--blank'));
    const count = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= count; d++) {
      const iso = `${ymKey(y, m)}-${String(d).padStart(2, '0')}`;
      const open = (days.get(iso) || []).length > 0;
      const b = el<HTMLButtonElement>('button', 'bk__day', String(d));
      b.type = 'button';
      b.disabled = !open;
      b.setAttribute('aria-label', dayLabel(iso));
      if (open) b.classList.add('is-open');
      if (iso === date) {
        b.classList.add('is-selected');
        b.setAttribute('aria-pressed', 'true');
      }
      b.addEventListener('click', () => pickDate(iso));
      grid.appendChild(b);
    }
  };
  prev.addEventListener('click', () => {
    ym = ym[1] === 0 ? [ym[0] - 1, 11] : [ym[0], ym[1] - 1];
    renderMonth();
  });
  next.addEventListener('click', () => {
    ym = ym[1] === 11 ? [ym[0] + 1, 0] : [ym[0], ym[1] + 1];
    renderMonth();
  });

  // ---- Times -------------------------------------------------------------
  const timesEl = q('[data-bk-times]');
  const dateLabel = q('[data-bk-date-label]');
  const renderTimes = () => {
    timesEl.innerHTML = '';
    if (!date) {
      dateLabel.textContent = t.pickDay;
      return;
    }
    dateLabel.textContent = dayLabel(date);
    const list = days.get(date) || [];
    if (!list.length) timesEl.appendChild(el('p', 'small', t.noTimes));
    list.forEach((tm) => {
      const row = el('div', 'bk__slot' + (tm === time ? ' is-selected' : ''));
      const b = el<HTMLButtonElement>('button', 'bk__time', timeLabel(date, tm));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(tm === time));
      b.addEventListener('click', () => {
        time = tm;
        setPicked();
        renderTimes();
        root.querySelector<HTMLButtonElement>('.bk__slot.is-selected .bk__go')?.focus();
      });
      row.appendChild(b);
      if (tm === time) {
        const go = el<HTMLButtonElement>('button', 'bk__go', t.next);
        go.type = 'button';
        go.addEventListener('click', toDetails);
        row.appendChild(go);
      }
      timesEl.appendChild(row);
    });
  };
  const pickDate = (iso: string) => {
    q('[data-bk-pick-error]').textContent = '';
    date = iso;
    time = '';
    setPicked();
    renderMonth();
    renderTimes();
  };

  // ---- Details -----------------------------------------------------------
  const form = q<HTMLFormElement>('[data-bk-form]');
  const sendErr = q('[data-bk-error]');
  const field = (n: string) => form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${n}"]`)!;
  const pre = readPrefill();
  if (pre.name) field('name').value = pre.name;
  if (pre.email) field('email').value = pre.email;
  if (pre.phone) field('phone').value = pre.phone;
  if (pre.business) field('business').value = pre.business;

  const toDetails = () => {
    q('[data-bk-when]').textContent = whenLabel(date, time);
    sendErr.hidden = true;
    show('details');
    status.textContent = t.detailsTitle;
    const first = (['name', 'email', 'phone'] as const).find((n) => !field(n).value.trim()) || 'name';
    field(first).focus();
  };
  q('[data-bk-back]').addEventListener('click', () => {
    show('pick');
    renderTimes();
  });

  const fieldErr = (n: string, msg: string) => {
    const e = form.querySelector<HTMLElement>(`[data-err="${n}"]`);
    if (e) e.textContent = msg;
    field(n).setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  const validate = () => {
    const name = field('name').value.trim();
    const email = field('email').value.trim();
    const phone = field('phone').value.replace(/\D/g, '');
    fieldErr('name', name.length < 2 ? t.errors.name : '');
    fieldErr('email', isEmail(email) ? '' : t.errors.email);
    fieldErr('phone', phone.length >= 7 && phone.length <= 15 ? '' : t.errors.phone);
    const bad = form.querySelector<HTMLElement>('[aria-invalid="true"]');
    bad?.focus();
    return !bad;
  };

  const submitBtn = q<HTMLButtonElement>('[data-bk-submit]');
  const setSending = (on: boolean) => {
    submitBtn.disabled = on;
    submitBtn.querySelectorAll('.btn__label > span').forEach((s) => (s.textContent = on ? t.sending : t.confirm));
  };
  const fail = (msg: string) => {
    sendErr.textContent = msg;
    sendErr.hidden = false;
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validate()) return;
    setSending(true);
    sendErr.hidden = true;
    const v = (n: string) => field(n).value.trim();
    try {
      const res = await fetch('/api/booking', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          date,
          time,
          name: v('name'),
          email: v('email'),
          phone: v('phone'),
          business: v('business'),
          notes: v('notes'),
          website: v('website'),
          lang: ar ? 'ar' : 'en',
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && (body.error === 'slot_taken' || body.error === 'slot_unavailable')) {
        setSending(false);
        await load();
        show('pick');
        status.textContent = body.error === 'slot_taken' ? t.errors.taken : t.errors.unavailable;
        q('[data-bk-pick-error]').textContent = status.textContent;
        return;
      }
      if (res.status === 409 && body.error === 'already_booked') {
        setSending(false);
        return fail(fill(t.errors.already, { when: whenLabel(body.date, body.time) }));
      }
      if (!res.ok) throw new Error(String(res.status));

      // Tell the team through the usual Netlify form email. The slot is already held either way.
      const [first, ...rest] = v('name').split(/\s+/);
      const end = slotStart(date, time) + BOOKING.durationMin * 60_000;
      const endLabel = fmtTime.format(new Date(end));
      const lead = {
        first_name: first,
        last_name: rest.join(' '),
        email: v('email'),
        phone: v('phone'),
        service_type: pre.service_type || 'meta-ads',
        business_type: pre.business_type || '',
        challenge: v('notes'),
        lead_source: `booking:${source}`,
        tool_details: [fill(t.bookedLine, { when: `${dayLabel(date)} ${timeLabel(date, time)}`, end: endLabel }), v('business') && `Business: ${v('business')}`]
          .filter(Boolean)
          .join(' · '),
      };
      await submitLead(lead).catch(() => submitLead(lead).catch(() => undefined));
      done(end);
    } catch {
      setSending(false);
      fail(t.errors.send);
    }
  });

  // ---- Booked ------------------------------------------------------------
  const done = (end: number) => {
    const start = slotStart(date, time);
    const when = whenLabel(date, time);
    q('[data-bk-done-sub]').textContent = fill(t.doneSub, { when });
    const details = fill(t.eventDetails, { phone: field('phone').value.trim() });
    const g = new URL('https://calendar.google.com/calendar/render');
    g.searchParams.set('action', 'TEMPLATE');
    g.searchParams.set('text', t.eventTitle);
    g.searchParams.set('dates', `${stamp(start)}/${stamp(end)}`);
    g.searchParams.set('details', details);
    q<HTMLAnchorElement>('[data-bk-gcal]').href = g.toString();
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//RizcoReach//Booking//EN',
      'BEGIN:VEVENT',
      `UID:${date}T${time.replace(':', '')}-${Math.random().toString(36).slice(2, 10)}@rizcoreach.ae`,
      `DTSTAMP:${stamp(Date.now())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${t.eventTitle}`,
      `DESCRIPTION:${details.replace(/[,;]/g, (c) => '\\' + c)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const icsLink = q<HTMLAnchorElement>('[data-bk-ics]');
    icsLink.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    icsLink.download = 'rizcoreach-strategy-call.ics';
    q<HTMLAnchorElement>('[data-bk-wa]').href = `${wa}?text=${encodeURIComponent(fill(t.waChange, { when }))}`;
    show('done');
    status.textContent = t.doneTitle;
    root.dispatchEvent(new CustomEvent('booking:done', { bubbles: true }));
    q('[data-bk-done-title]').focus();
  };

  // ---- Load --------------------------------------------------------------
  const state = q('[data-bk-state]');
  async function load() {
    state.hidden = false;
    state.textContent = t.loading;
    try {
      const res = await fetch('/api/booking', { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { days: Day[] };
      days = new Map(body.days.map((d) => [d.date, d.times]));
      const open = body.days.map((d) => d.date);
      if (!open.length) throw new Error('empty');
      range = [open[0].slice(0, 7), open[open.length - 1].slice(0, 7)];
      if (!date || !days.get(date)?.length) date = open[0];
      if (!(days.get(date) || []).includes(time)) time = '';
      const [y, m] = date.split('-').map(Number);
      ym = [y, m - 1];
      state.hidden = true;
      setPicked();
      renderMonth();
      renderTimes();
    } catch {
      state.innerHTML = '';
      state.appendChild(el('p', '', t.loadError));
      const a = el<HTMLAnchorElement>('a', 'link', t.waUs);
      a.href = wa;
      a.target = '_blank';
      a.rel = 'noopener';
      state.appendChild(a);
    }
  }

  show('pick');
  load();
}
