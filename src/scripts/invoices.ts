/**
 * The private invoices page (src/pages/invoices.astro). Talks to /api/pay (netlify/functions/pay.mts) with the owner's key.
 * Fee previews use the same maths as the server (netlify/billing/core.mts), so what this page shows is what checkout charges.
 */
import { aed, feeOn, fillTokens, fmtDay, isOverdue, money, priceWithFee, type FeeMode, type Invoice, type Item, type Plan, type Settings } from '../../netlify/billing/core.mts';

type Tab = 'invoices' | 'recurring' | 'clients' | 'settings';
type Filter = 'all' | 'unpaid' | 'overdue' | 'paid' | 'void';
type AdminInvoice = Omit<Invoice, 'attempts'> & { payTotal: number; attemptCount: number; lastAttemptAt: number | null };
interface Data {
  invoices: AdminInvoice[];
  plans: Plan[];
  settings: Settings;
  today: string;
  testMode: boolean;
  ziinaReady: boolean;
  mailReady: boolean;
  mailFrom: string;
}
interface Reply extends Data {
  result?: unknown;
  mail?: { ok: boolean; error: string } | null;
}

const KEY_STORE = 'rr-invoices-key';
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel));
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const state = {
  key: '',
  data: null as Data | null,
  tab: 'invoices' as Tab,
  filter: 'all' as Filter,
  search: '',
};

const store = {
  get() {
    try {
      return localStorage.getItem(KEY_STORE) || '';
    } catch {
      return '';
    }
  },
  set(v: string) {
    try {
      if (v) localStorage.setItem(KEY_STORE, v);
      else localStorage.removeItem(KEY_STORE);
    } catch {
      /* private mode: the key just won't be remembered */
    }
  },
};

/* ------------------------------------------------------------------ helpers */
const dubai = (ms: number) => new Date(ms + 4 * 3600_000).toISOString();
/** "2026-11-18" or a timestamp -> "18 Nov" (with the year when it isn't this year). */
function short(v: string | number | null): string {
  if (v === null || v === '') return '';
  const iso = typeof v === 'number' ? dubai(v) : v;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const thisYear = (state.data?.today || '').slice(0, 4) === String(y);
  return `${d} ${MONTHS[m - 1]}${thisYear ? '' : ` ${y}`}`;
}
const time = (ms: number) => dubai(ms).slice(11, 16);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const payLink = (inv: { token: string }) => `${location.origin}/pay/${inv.token}`;
const pdfLink = (inv: { token: string }) => `/api/pay/${inv.token}/pdf`;
const counts = (inv: AdminInvoice) => !(inv.status === 'paid' && inv.paidTest);

let toastTimer = 0;
function toast(text: string, bad = false) {
  const el = $('[data-toast]');
  el.textContent = text;
  el.classList.toggle('is-bad', bad);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), bad ? 6000 : 3600);
}

const ERRORS: Record<string, string> = {
  client_required: 'Add the client name.',
  amount_too_small: 'The total must be at least AED 2.',
  amount_too_large: 'That total is above AED 90,000, the most Ziina takes in one payment.',
  invalid_item: 'Check the lines: each needs a price, and a quantity above 0.',
  too_many_items: 'An invoice can have up to 20 lines.',
  invalid_email: 'That email address does not look right.',
  email_required: 'Add the client email first.',
  number_taken: 'That invoice number is already used.',
  due_in_past: 'The due date is in the past.',
  date_in_past: 'The first invoice date is in the past.',
  invalid_date: 'Check the dates.',
  invalid_schedule: 'Pick how often it repeats.',
  already_paid: 'This invoice is already paid.',
  cannot_delete_paid: "Paid invoices can't be deleted.",
  not_paid: 'This invoice is not paid yet.',
  void: 'This invoice was cancelled.',
  not_found: 'That item no longer exists. Refresh the page.',
  too_many_invoices: 'You have reached 2,000 invoices. Delete old test invoices to make room.',
  too_many_plans: 'You have reached 200 recurring invoices.',
  conflict: 'Something else changed at the same moment. Try again.',
  email_not_configured: 'Email is not set up yet. See Settings.',
};
const mailError = (e: string) => ERRORS[e] || (/535|auth|credential|login/i.test(e) ? 'The email login was refused. Check SMTP_USER and SMTP_PASS in Netlify.' : `The email could not be sent (${e}).`);

/* ---------------------------------------------------------------------- api */
class ApiError extends Error {}

async function api(method: 'GET' | 'POST', body?: unknown): Promise<Reply> {
  let res: Response;
  try {
    res = await fetch('/api/pay', {
      method,
      cache: 'no-store',
      headers: { authorization: `Bearer ${state.key}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('offline');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    store.set('');
    showPair('That key is not right.');
    throw new ApiError('unauthorized');
  }
  if (res.status === 503) {
    showPair('This page is off until LEAD_DESK_KEY (or INVOICE_ADMIN_KEY) is set in Netlify.');
    throw new ApiError('not_configured');
  }
  if (!res.ok) throw new ApiError(data.error || 'server_error');
  state.data = data as Data;
  return data as Reply;
}

/** Runs an admin action and redraws. Shows errors as a toast; returns null when it failed. */
async function act(body: Record<string, unknown>, btn?: HTMLElement | null): Promise<Reply | null> {
  btn?.classList.add('is-busy');
  try {
    const reply = await api('POST', body);
    render();
    return reply;
  } catch (e) {
    const code = (e as Error).message;
    if (!['unauthorized', 'not_configured'].includes(code)) toast(code === 'offline' ? "Couldn't reach the server. Check your connection." : ERRORS[code] || 'Something went wrong. Try again.', true);
    return null;
  } finally {
    btn?.classList.remove('is-busy');
  }
}

function showPair(msg = '') {
  $('[data-app]').hidden = true;
  $('[data-pair]').hidden = false;
  $('[data-pair-error]').textContent = msg;
}

async function load() {
  try {
    await api('GET');
    $('[data-pair]').hidden = true;
    $('[data-app]').hidden = false;
    render();
    fillSettings();
  } catch (e) {
    const code = (e as Error).message;
    if (!['unauthorized', 'not_configured'].includes(code)) {
      showPair(code === 'offline' ? "Couldn't reach the server. Check your connection." : 'Something went wrong. Try again.');
    }
  }
}

/* ------------------------------------------------------------------- render */
function render() {
  const d = state.data;
  if (!d) return;
  renderBanners(d);
  renderTiles(d);
  renderInvoices(d);
  renderPlans(d);
  renderClients(d);
  renderMailStatus(d);
  const active = d.plans.filter((p) => p.active).length;
  $('[data-count="recurring"]').textContent = active ? String(active) : '';
  $('[data-client-list]').innerHTML = clients(d)
    .map((c) => `<option value="${esc(c.name)}"></option>`)
    .join('');
}

function renderBanners(d: Data) {
  const out: string[] = [];
  if (!d.ziinaReady) out.push('<div class="banner banner--bad">Ziina is not connected: set ZIINA_API_KEY in Netlify, then redeploy.</div>');
  if (d.testMode) out.push('<div class="banner">Test mode is on: payments are not real. Set ZIINA_TEST_MODE to false in Netlify and redeploy before sending links to clients.</div>');
  if (!d.mailReady)
    out.push('<div class="banner banner--info"><span>Emailing invoices is not set up yet. You can still copy links and send them on WhatsApp.</span><button type="button" class="btn btn--sm" data-goto="settings">Set up email</button></div>');
  $('[data-banners]').innerHTML = out.join('');
}

function monthly(plan: Plan, fee: Settings['fee']) {
  const p = priceWithFee(plan.items, plan.feeMode, fee);
  const total = p.amount + p.onlineFee;
  return plan.every === 'week' ? (total * 52) / 12 : plan.every === 'quarter' ? total / 3 : plan.every === 'year' ? total / 12 : total;
}

function renderTiles(d: Data) {
  const real = d.invoices.filter(counts);
  const open = real.filter((i) => i.status === 'unpaid');
  const late = open.filter((i) => isOverdue(i, d.today));
  const month = d.today.slice(0, 7);
  const paidMonth = real.filter((i) => i.status === 'paid' && i.paidAt && dubai(i.paidAt).slice(0, 7) === month);
  const received = paidMonth.reduce((s, i) => s + (i.paidAmount || i.amount), 0);
  const fees = paidMonth.reduce((s, i) => s + (i.ziinaFee ?? 0), 0);
  const plans = d.plans.filter((p) => p.active);
  const mrr = Math.round(plans.reduce((s, p) => s + monthly(p, d.settings.fee), 0));
  const next = plans.map((p) => p.nextOn).sort()[0];
  const tile = (k: string, v: number, s: string, alert = false) =>
    `<div class="tile${alert ? ' tile--alert' : ''}"><span class="tile__k">${esc(k)}</span><span class="tile__v"><small>AED</small>${money(v)}</span><span class="tile__s">${esc(s)}</span></div>`;
  $('[data-tiles]').innerHTML = [
    tile('Outstanding', open.reduce((s, i) => s + i.payTotal, 0), `${open.length} unpaid ${open.length === 1 ? 'invoice' : 'invoices'}`),
    tile('Overdue', late.reduce((s, i) => s + i.payTotal, 0), late.length ? `${late.length} past the due date` : 'Nothing overdue', late.length > 0),
    tile(`Received in ${MONTHS[Number(month.slice(5)) - 1]}`, received, paidMonth.length ? `${paidMonth.length} paid${fees ? `, Ziina fees AED ${money(fees)}` : ''}` : 'No payments yet this month'),
    tile('Recurring per month', mrr, plans.length ? `${plans.length} active, next on ${short(next)}` : 'No recurring invoices'),
  ].join('');
}

function status(inv: AdminInvoice, today: string): { label: string; cls: string } {
  if (inv.status === 'void') return { label: 'Cancelled', cls: 'void' };
  if (inv.status === 'paid') return inv.paidTest ? { label: 'Paid (test)', cls: 'test' } : { label: 'Paid', cls: 'paid' };
  if (isOverdue(inv, today)) {
    const n = daysBetween(inv.dueOn, today);
    return { label: `Overdue ${n} ${n === 1 ? 'day' : 'days'}`, cls: 'overdue' };
  }
  if (inv.viewedAt) return { label: 'Viewed', cls: 'viewed' };
  if (inv.sentAt) return { label: 'Sent', cls: 'sent' };
  return { label: 'Not sent', cls: '' };
}

function matches(inv: AdminInvoice, d: Data) {
  if (state.filter === 'unpaid' && inv.status !== 'unpaid') return false;
  if (state.filter === 'overdue' && !isOverdue(inv, d.today)) return false;
  if (state.filter === 'paid' && inv.status !== 'paid') return false;
  if (state.filter === 'void' && inv.status !== 'void') return false;
  const q = state.search.trim().toLowerCase();
  return !q || [inv.client, inv.number, inv.clientEmail, inv.description].some((v) => v.toLowerCase().includes(q));
}

function renderInvoices(d: Data) {
  const n = (f: Filter) => d.invoices.filter((i) => (f === 'all' ? true : f === 'overdue' ? isOverdue(i, d.today) : i.status === f)).length;
  const labels: [Filter, string][] = [
    ['all', 'All'],
    ['unpaid', 'Unpaid'],
    ['overdue', 'Overdue'],
    ['paid', 'Paid'],
    ['void', 'Cancelled'],
  ];
  $('[data-filters]').innerHTML = labels
    .map(([f, l]) => `<button type="button" class="chip" data-filter="${f}" aria-pressed="${state.filter === f}">${l}<b>${n(f)}</b></button>`)
    .join('');

  const list = d.invoices.filter((i) => matches(i, d));
  if (!d.invoices.length) {
    $('[data-list]').innerHTML = '<p class="empty">No invoices yet. Tap <b>New invoice</b> to create your first one.</p>';
    return;
  }
  if (!list.length) {
    $('[data-list]').innerHTML = '<p class="empty">No invoices match.</p>';
    return;
  }
  const planNames = new Map(d.plans.map((p) => [p.id, p]));
  $('[data-list]').innerHTML = list.map((inv) => invoiceRow(inv, d, planNames.has(inv.planId))).join('');
}

function invoiceRow(inv: AdminInvoice, d: Data, recurring: boolean) {
  const st = status(inv, d.today);
  const unpaid = inv.status === 'unpaid';
  const paid = inv.status === 'paid';
  const meta: string[] = [`<span class="st st--${st.cls}">${st.label}</span>`, `<b>${esc(inv.number)}</b>`];
  if (recurring || inv.planId) meta.push('<span>Recurring</span>');
  meta.push(`<span>Issued ${short(inv.issuedOn)}</span>`);
  if (unpaid && inv.dueOn) meta.push(`<span>Due ${short(inv.dueOn)}</span>`);
  if (inv.sentAt) meta.push(`<span>Emailed ${short(inv.sentAt)}${inv.sendCount > 1 ? ` (${inv.sendCount}×)` : ''}</span>`);
  if (inv.reminders.length) meta.push(`<span>${inv.reminders.length} ${inv.reminders.length === 1 ? 'reminder' : 'reminders'}</span>`);
  if (unpaid && inv.viewedAt) meta.push(`<span>Opened ${short(inv.viewedAt)} ${time(inv.viewedAt)}</span>`);
  if (unpaid && inv.attemptCount) meta.push(`<span>Started checkout ${inv.attemptCount}×</span>`);
  if (paid && inv.paidAt) meta.push(`<span>Paid ${short(inv.paidAt)} ${inv.paidVia === 'manual' ? 'outside Ziina' : 'via Ziina'}</span>`);
  if (paid && inv.ziinaFee !== null) meta.push(`<span>Ziina fee AED ${money(inv.ziinaFee)}</span>`);

  const sub = paid
    ? inv.paidAmount && inv.paidAmount !== inv.amount
      ? `<small>AED ${money(inv.paidAmount)} paid</small>`
      : ''
    : inv.onlineFee
      ? `<small>incl. AED ${money(inv.onlineFee)} online fee</small>`
      : inv.feeCovered
        ? `<small>fee built in</small>`
        : '';
  const last = inv.mailLog[inv.mailLog.length - 1];
  const warn = last && !last.ok ? `<p class="row__warn">Last email to ${esc(last.to || 'the client')} failed on ${short(last.at)}: ${esc(mailError(last.error))}</p>` : '';

  const menu: string[] = [];
  const actions: string[] = [];
  if (unpaid) {
    actions.push(`<button type="button" class="btn btn--sm btn--primary" data-act="${inv.sentAt ? 'remind' : 'send'}">${inv.sentAt ? 'Send reminder' : 'Email invoice'}</button>`);
    actions.push('<button type="button" class="btn btn--sm" data-act="whatsapp">WhatsApp</button>');
    actions.push('<button type="button" class="btn btn--sm hide-sm" data-act="copy">Copy link</button>');
    menu.push('<button type="button" class="show-sm" data-act="copy">Copy payment link</button>');
    if (inv.sentAt) menu.push('<button type="button" data-act="send">Email the invoice again</button>');
    menu.push(`<a href="${esc(payLink(inv))}?preview=1" target="_blank" rel="noopener">Open payment page</a>`);
    menu.push(`<a href="${esc(pdfLink(inv))}" target="_blank" rel="noopener">Download PDF</a>`);
    menu.push('<button type="button" data-act="edit">Edit details</button>');
    menu.push('<button type="button" data-act="markPaid">Mark as paid</button>');
    menu.push('<button type="button" data-act="void">Cancel invoice</button>');
    menu.push('<button type="button" class="danger" data-act="delete">Delete</button>');
  } else if (paid) {
    actions.push(`<a class="btn btn--sm" href="${esc(pdfLink(inv))}" target="_blank" rel="noopener">Receipt PDF</a>`);
    actions.push(`<button type="button" class="btn btn--sm" data-act="receipt">Email receipt</button>`);
    menu.push(`<a href="${esc(payLink(inv))}?preview=1" target="_blank" rel="noopener">Open receipt page</a>`);
    if (inv.paidVia === 'ziina' && inv.paymentId) menu.push('<button type="button" data-act="copy-ref">Copy Ziina reference</button>');
    if (inv.paidTest) menu.push('<button type="button" class="danger" data-act="delete">Delete</button>');
  } else {
    actions.push('<button type="button" class="btn btn--sm" data-act="unvoid">Restore</button>');
    actions.push('<button type="button" class="btn btn--sm" data-act="delete">Delete</button>');
  }
  if (menu.length)
    actions.push(
      `<details class="menu"><summary class="btn btn--sm btn--ghost" aria-label="More actions">More</summary><div class="menu__list">${menu.join('')}</div></details>`,
    );

  return `<article class="row" data-id="${esc(inv.id)}">
    <div class="row__main">
      <div class="row__client">${esc(inv.client)}</div>
      <div class="row__amount">AED ${money(paid ? inv.paidAmount || inv.amount : inv.payTotal)}${sub}</div>
      ${inv.description ? `<p class="row__desc">${esc(inv.description)}</p>` : ''}
    </div>
    <div class="row__meta">${meta.join('')}</div>
    <div class="actions">${actions.join('')}</div>
    ${warn}
  </article>`;
}

const EVERY: Record<Plan['every'], string> = { week: 'Every week', month: 'Every month', quarter: 'Every 3 months', year: 'Every year' };

function renderPlans(d: Data) {
  if (!d.plans.length) {
    $('[data-plans]').innerHTML =
      '<p class="empty">No recurring invoices yet. Use one for retainers and monthly management: it creates the invoice on the same day every month and can email it for you.</p>';
    return;
  }
  $('[data-plans]').innerHTML = d.plans
    .map((plan) => {
      const p = priceWithFee(plan.items, plan.feeMode, d.settings.fee);
      const ended = !plan.active && !!plan.endOn && plan.nextOn > plan.endOn;
      const st = plan.active ? '<span class="st st--paid">Active</span>' : ended ? '<span class="st">Ended</span>' : '<span class="st st--test">Paused</span>';
      const when = plan.every === 'week' ? EVERY.week : `${EVERY[plan.every]} on the ${ordinal(plan.anchorDay)}`;
      const meta = [
        st,
        `<span>${esc(when)}</span>`,
        plan.active ? `<span>Next <b>${short(plan.nextOn)}</b></span>` : '',
        plan.endOn ? `<span>Until ${short(plan.endOn)}</span>` : '',
        `<span>${plan.autoEmail ? `Emails ${esc(plan.clientEmail)}` : 'You send each one'}</span>`,
        `<span>${plan.count} ${plan.count === 1 ? 'invoice' : 'invoices'} so far</span>`,
      ].filter(Boolean);
      const desc = plan.items
        .map((i) => fillTokens(i.description, plan.nextOn || d.today))
        .filter(Boolean)
        .join(', ');
      return `<article class="row" data-plan="${esc(plan.id)}">
        <div class="row__main">
          <div class="row__client">${esc(plan.client)}</div>
          <div class="row__amount">AED ${money(p.amount + p.onlineFee)}<small>${plan.every === 'week' ? 'a week' : plan.every === 'month' ? 'a month' : plan.every === 'quarter' ? 'a quarter' : 'a year'}</small></div>
          ${desc ? `<p class="row__desc">${esc(desc)}</p>` : ''}
        </div>
        <div class="row__meta">${meta.join('')}</div>
        <div class="actions">
          <button type="button" class="btn btn--sm" data-plan-act="edit">Edit</button>
          ${ended ? '' : `<button type="button" class="btn btn--sm" data-plan-act="toggle">${plan.active ? 'Pause' : 'Resume'}</button>`}
          <details class="menu"><summary class="btn btn--sm btn--ghost">More</summary><div class="menu__list">
            <button type="button" data-plan-act="run">Create the next invoice now</button>
            <button type="button" data-plan-act="invoices">See its invoices</button>
            <button type="button" class="danger" data-plan-act="delete">Delete</button>
          </div></details>
        </div>
      </article>`;
    })
    .join('');
}

interface ClientRow {
  name: string;
  email: string;
  wa: string;
  address: string;
  count: number;
  billed: number;
  paid: number;
  open: number;
  late: number;
  last: string;
}
function clients(d: Data): ClientRow[] {
  const by = new Map<string, ClientRow>();
  const sorted = [...d.invoices].sort((a, b) => a.createdAt - b.createdAt);
  for (const inv of sorted) {
    const k = inv.client.trim().toLowerCase();
    const c = by.get(k) ?? { name: inv.client, email: '', wa: '', address: '', count: 0, billed: 0, paid: 0, open: 0, late: 0, last: '' };
    c.name = inv.client;
    c.email = inv.clientEmail || c.email;
    c.wa = inv.clientWa || c.wa;
    c.address = inv.clientAddress || c.address;
    if (inv.status !== 'void' && counts(inv)) {
      c.count += 1;
      c.billed += inv.amount;
      if (inv.status === 'paid') c.paid += inv.paidAmount || inv.amount;
      if (inv.status === 'unpaid') c.open += inv.payTotal;
      if (isOverdue(inv, d.today)) c.late += inv.payTotal;
    }
    c.last = inv.issuedOn > c.last ? inv.issuedOn : c.last;
    by.set(k, c);
  }
  for (const p of d.plans) {
    const k = p.client.trim().toLowerCase();
    if (!by.has(k)) by.set(k, { name: p.client, email: p.clientEmail, wa: p.clientWa, address: p.clientAddress, count: 0, billed: 0, paid: 0, open: 0, late: 0, last: '' });
  }
  return [...by.values()].sort((a, b) => b.open - a.open || b.last.localeCompare(a.last));
}

function renderClients(d: Data) {
  const rows = clients(d);
  if (!rows.length) {
    $('[data-clients]').innerHTML = '<p class="empty">Clients appear here once you invoice them.</p>';
    return;
  }
  $('[data-clients]').innerHTML = `<table class="table">
    <thead><tr><th>Client</th><th>Invoices</th><th>Paid</th><th>Outstanding</th><th>Last invoice</th><th></th></tr></thead>
    <tbody>${rows
      .map(
        (c) => `<tr data-client="${esc(c.name)}">
        <td><button type="button" class="link" data-client-act="show">${esc(c.name)}</button>${c.email ? `<small>${esc(c.email)}</small>` : ''}</td>
        <td>${c.count}</td>
        <td>AED ${money(c.paid)}</td>
        <td${c.late ? ' class="red"' : ''}>AED ${money(c.open)}${c.late ? `<br><small>${money(c.late)} overdue</small>` : ''}</td>
        <td>${c.last ? short(c.last) : ''}</td>
        <td><button type="button" class="btn btn--sm" data-client-act="invoice">New invoice</button></td>
      </tr>`,
      )
      .join('')}</tbody></table>`;
}

function renderMailStatus(d: Data) {
  const el = $('[data-mail-status]');
  if (d.mailReady) {
    el.innerHTML = `<div class="mail-state">
      <p><span class="dot dot--on"></span>Connected. Invoices, reminders and receipts are sent from <b>${esc(d.mailFrom)}</b>, with the PDF attached. Replies come back to that inbox.</p>
      <button type="button" class="btn btn--sm" data-act="test-email">Send me a test email</button>
    </div>`;
    return;
  }
  el.innerHTML = `<div class="mail-state">
    <p><span class="dot"></span>Not set up. To email invoices from your Gmail (or Google Workspace) account:</p>
    <ol>
      <li>Turn on 2-Step Verification for that Google account.</li>
      <li>Create an app password at <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">myaccount.google.com/apppasswords</a>.</li>
      <li>In Netlify, under Project configuration, Environment variables, add <code>SMTP_USER</code> (the email address) and <code>SMTP_PASS</code> (the app password).</li>
      <li>Redeploy the site, then come back here and send yourself a test email.</li>
    </ol>
    <p class="hint">Optional: <code>SMTP_FROM</code> to send from an alias you set up in Gmail, <code>INVOICE_NOTIFY_EMAIL</code> for where "you got paid" emails go. Other providers work too with <code>SMTP_HOST</code> and <code>SMTP_PORT</code>.</p>
  </div>`;
}

/* -------------------------------------------------------------------- tabs */
function setTab(tab: Tab) {
  state.tab = tab;
  $$('[data-tab]').forEach((el) => (el.hidden = el.dataset.tab !== tab));
  $$('[data-tab-btn]').forEach((b) => (b.dataset.tabBtn === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  history.replaceState(null, '', tab === 'invoices' ? location.pathname : `#${tab}`);
  window.scrollTo({ top: 0 });
}

/* ------------------------------------------------------------ invoice dialog */
const dlg = $<HTMLDialogElement>('[data-dialog="invoice"]');
const form = $<HTMLFormElement>('[data-form="invoice"]');
const field = <T extends HTMLElement = HTMLInputElement>(name: string, f: HTMLFormElement = form) => f.elements.namedItem(name) as unknown as T;

function itemRow(item: { description?: string; qty?: number | string; rate?: string } = {}) {
  const row = document.createElement('div');
  row.className = 'item';
  row.innerHTML = `<input aria-label="Description" data-k="description" maxlength="200" placeholder="Meta ads management, {month}" autocomplete="off" value="${esc(item.description ?? '')}" />
    <input aria-label="Quantity" data-k="qty" inputmode="decimal" autocomplete="off" value="${esc(item.qty ?? 1)}" />
    <input aria-label="Price in AED" data-k="rate" inputmode="decimal" autocomplete="off" placeholder="Price (AED)" value="${esc(item.rate ?? '')}" />
    <button type="button" class="btn" data-act="remove-item" aria-label="Remove line">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
    </button>`;
  $('[data-items]').append(row);
  return row;
}

const num = (s: string) => Number(String(s).replace(/[,\s]/g, ''));
function readItems() {
  return $$('.item', form)
    .map((row) => {
      const v = (k: string) => ($(`[data-k="${k}"]`, row) as HTMLInputElement).value.trim();
      return { description: v('description'), qty: v('qty') || '1', rateAed: v('rate') };
    })
    .filter((i) => i.description || i.rateAed);
}
/** The same items as fils, for the live preview. Lines that don't parse yet count as zero. */
function previewItems(): Item[] {
  return readItems().map((i) => {
    const qty = num(i.qty) > 0 ? Math.round(num(i.qty) * 100) / 100 : 1;
    const rate = Number.isFinite(num(i.rateAed)) ? Math.round(num(i.rateAed) * 100) : 0;
    return { description: i.description, qty, rate, amount: Math.round(qty * rate) };
  });
}

function updateSummary() {
  const d = state.data;
  if (!d) return;
  const items = previewItems();
  const base = items.reduce((s, i) => s + i.amount, 0);
  const el = $('[data-summary]');
  if (base <= 0) {
    el.innerHTML = '';
    return;
  }
  const mode = field<HTMLSelectElement>('feeMode').value as FeeMode;
  const fee = d.settings.fee;
  const p = priceWithFee(items, mode, fee);
  const row = (k: string, v: number, total = false) => `<div class="summary__row${total ? ' summary__row--total' : ''}"><span>${k}</span>${total ? `<b>${aed(v)}</b>` : `<span>${aed(v)}</span>`}</div>`;
  const recurring = field('recurring').checked;
  const each = recurring ? ' each time' : '';
  if (mode === 'included')
    el.innerHTML = [
      row('Your price', base),
      row('Added to cover the Ziina fee', p.feeCovered),
      row(`Client pays${each}`, p.amount, true),
      `<p class="summary__note">The client only sees the final prices. You receive about ${aed(p.amount - feeOn(p.amount, fee))} after Ziina's fee.</p>`,
    ].join('');
  else if (mode === 'line')
    el.innerHTML = [
      row('Invoice total', base),
      row('Online payment fee', p.onlineFee),
      row(`Client pays online${each}`, p.amount + p.onlineFee, true),
      `<p class="summary__note">The fee shows as its own line. By bank transfer the client pays ${aed(base)}.</p>`,
    ].join('');
  else
    el.innerHTML = [
      row(`Client pays${each}`, base, true),
      `<p class="summary__note">Ziina's fee of about ${aed(feeOn(base, fee))} comes out of this. You receive about ${aed(base - feeOn(base, fee))}.</p>`,
    ].join('');
}

function setRecurring(on: boolean, locked = false) {
  field('recurring').checked = on;
  $('[data-plan-fields]').hidden = !on;
  $('[data-repeat-toggle]').hidden = locked;
  $$('[data-only="once"]', form).forEach((el) => (el.hidden = on));
  $$('[data-only="plan"]', form).forEach((el) => (el.hidden = !on));
  const editing = !!field('planId').value;
  $('[data-dlg-title]').textContent = editing ? 'Edit recurring invoice' : on ? 'New recurring invoice' : 'New invoice';
  $('[data-submit="create"]').textContent = on ? (editing ? 'Save changes' : 'Start recurring invoice') : 'Create';
  $('[data-submit="send"]').hidden = on;
  $('[data-submit="create"]').classList.toggle('btn--primary', on);
  if (on && !field('nextOn').value) field('nextOn').value = state.data?.today || '';
  updateSummary();
}

interface Prefill {
  client?: string;
  clientEmail?: string;
  clientWa?: string;
  clientAddress?: string;
}
function openInvoice(pre: Prefill = {}, recurring = false) {
  const d = state.data;
  if (!d) return;
  form.reset();
  field('planId').value = '';
  $('[data-items]').innerHTML = '';
  itemRow();
  for (const [k, v] of Object.entries(pre)) if (v) field(k).value = v;
  field<HTMLSelectElement>('feeMode').value = d.settings.fee.mode;
  field('dueOn').value = d.settings.dueDays > 0 ? addDays(d.today, d.settings.dueDays) : '';
  field('dueOn').min = d.today;
  field('dueDays').value = String(d.settings.dueDays);
  field('nextOn').value = d.today;
  field('nextOn').min = d.today;
  field<HTMLTextAreaElement>('notes').value = d.settings.notes;
  ($('.more', form) as HTMLDetailsElement).open = false;
  $('[data-invoice-error]').textContent = '';
  setRecurring(recurring);
  dlg.showModal();
  (pre.client ? ($('[data-k="description"]', form) as HTMLInputElement) : field('client')).focus();
}

function openPlan(plan: Plan) {
  openInvoice({ client: plan.client, clientEmail: plan.clientEmail, clientWa: plan.clientWa, clientAddress: plan.clientAddress });
  field('planId').value = plan.id;
  $('[data-items]').innerHTML = '';
  for (const i of plan.items) itemRow({ description: i.description, qty: i.qty, rate: (i.rate / 100).toFixed(2) });
  field<HTMLSelectElement>('feeMode').value = plan.feeMode;
  field<HTMLSelectElement>('every').value = plan.every;
  field('nextOn').value = plan.nextOn;
  field('nextOn').min = '';
  field('endOn').value = plan.endOn;
  field('dueDays').value = String(plan.dueDays);
  field('autoEmail').checked = plan.autoEmail;
  field<HTMLTextAreaElement>('notes').value = plan.notes;
  $('[data-next-label]').textContent = 'Next invoice on';
  setRecurring(true, true);
}

async function submitInvoice(go: 'create' | 'send') {
  const d = state.data;
  if (!d) return;
  const err = $('[data-invoice-error]');
  err.textContent = '';
  const v = (k: string) => field(k).value.trim();
  const base = {
    client: v('client'),
    clientEmail: v('clientEmail'),
    clientWa: v('clientWa'),
    clientAddress: v('clientAddress'),
    items: readItems(),
    feeMode: field<HTMLSelectElement>('feeMode').value,
    notes: field<HTMLTextAreaElement>('notes').value,
  };
  if (!base.client) return void (err.textContent = ERRORS.client_required);
  if (!base.items.length) return void (err.textContent = 'Add at least one line with a price.');
  if (go === 'send' && !base.clientEmail) return void (err.textContent = 'Add the client email to send it.');
  const btn = $(`[data-submit="${go}"]`);
  btn.classList.add('is-busy');
  try {
    if (field('recurring').checked) {
      const plan = { ...base, id: v('planId') || undefined, every: field<HTMLSelectElement>('every').value, nextOn: v('nextOn'), endOn: v('endOn'), dueDays: v('dueDays'), autoEmail: field('autoEmail').checked, active: true };
      const reply = await api('POST', { op: 'planSave', plan });
      const saved = reply.result as Plan;
      dlg.close();
      // A plan that starts today makes its first invoice now rather than at the next hourly run.
      if (!plan.id && saved.nextOn === d.today) {
        const run = await api('POST', { op: 'planRun', id: saved.id });
        toast(run.mail ? (run.mail.ok ? 'Recurring invoice started. The first invoice was emailed.' : `Recurring invoice started. ${mailError(run.mail.error)}`) : 'Recurring invoice started. The first invoice is ready.');
      } else toast(plan.id ? 'Recurring invoice saved' : `Recurring invoice started. The first one is created on ${fmtDay(saved.nextOn)}.`);
      setTab('recurring');
    } else {
      const reply = await api('POST', { op: 'create', invoice: { ...base, dueOn: v('dueOn'), number: v('number'), send: go === 'send' } });
      const inv = reply.result as AdminInvoice;
      dlg.close();
      state.filter = 'all';
      state.search = '';
      ($('[data-search]') as HTMLInputElement).value = '';
      setTab('invoices');
      if (go === 'send') toast(reply.mail?.ok ? `${inv.number} emailed to ${inv.clientEmail}` : `${inv.number} created, but not emailed. ${mailError(reply.mail?.error || '')}`, !reply.mail?.ok);
      else {
        try {
          await navigator.clipboard.writeText(payLink(inv));
          toast(`${inv.number} created. Payment link copied.`);
        } catch {
          toast(`${inv.number} created`);
        }
      }
    }
    render();
  } catch (e) {
    const code = (e as Error).message;
    if (!['unauthorized', 'not_configured'].includes(code)) err.textContent = ERRORS[code] || "Couldn't save. Try again.";
  } finally {
    btn.classList.remove('is-busy');
  }
}

/* --------------------------------------------------------------- edit dialog */
const edit = $<HTMLDialogElement>('[data-dialog="edit"]');
const editForm = $<HTMLFormElement>('[data-form="edit"]');

function openEdit(inv: AdminInvoice, then: '' | 'send' | 'remind' | 'receipt') {
  editForm.reset();
  field('id', editForm).value = inv.id;
  field('then', editForm).value = then;
  field('clientEmail', editForm).value = inv.clientEmail;
  field('clientWa', editForm).value = inv.clientWa;
  field('dueOn', editForm).value = inv.dueOn;
  field<HTMLTextAreaElement>('notes', editForm).value = inv.notes;
  $$('[data-edit-only]', editForm).forEach((el) => (el.hidden = !!then));
  $('[data-edit-title]').textContent = then ? `Email ${inv.number}` : `Edit ${inv.number}`;
  $('[data-edit-submit]').textContent = then ? 'Send' : 'Save';
  $('[data-edit-error]').textContent = '';
  edit.showModal();
  field('clientEmail', editForm).focus();
}

async function sendMail(inv: AdminInvoice, op: 'send' | 'remind' | 'receipt', btn: HTMLElement | null, email?: string) {
  const what = op === 'send' ? 'invoice' : op === 'remind' ? 'reminder' : 'receipt';
  const reply = await act({ op, id: inv.id, ...(email ? { email } : {}) }, btn);
  if (!reply) return false;
  if (reply.mail?.ok) toast(`${what.charAt(0).toUpperCase() + what.slice(1)} emailed to ${email || inv.clientEmail}`);
  else toast(mailError(reply.mail?.error || ''), true);
  return !!reply.mail?.ok;
}

/* ------------------------------------------------------------------ settings */
const sForm = $<HTMLFormElement>('[data-form="settings"]');
function fillSettings() {
  const s = state.data?.settings;
  if (!s) return;
  const set = (k: string, v: string) => (field(k, sForm).value = v);
  const check = (k: string, v: boolean) => (field(k, sForm).checked = v);
  set('feeMode', s.fee.mode);
  set('feePercent', String(s.fee.percentBp / 100));
  set('feeFixed', (s.fee.fixedFils / 100).toFixed(2));
  set('dueDays', String(s.dueDays));
  set('notes', s.notes);
  check('receipts', s.receipts);
  check('notifyOwner', s.notifyOwner);
  check('remindersEnabled', s.reminders.enabled);
  check('remindersOnDue', s.reminders.onDue);
  set('remindersAfter', s.reminders.afterDays.join(', '));
  set('bizName', s.business.name);
  set('bizWebsite', s.business.website);
  set('bizEmail', s.business.email);
  set('bizPhone', s.business.phone);
  set('bizAddress', s.business.address);
  set('bizBank', s.business.bank);
  feeExample();
  reminderOpts();
}
function readFee(): Settings['fee'] {
  return {
    mode: field<HTMLSelectElement>('feeMode', sForm).value as FeeMode,
    percentBp: Math.round((num(field('feePercent', sForm).value) || 0) * 100),
    fixedFils: Math.round((num(field('feeFixed', sForm).value) || 0) * 100),
  };
}
function feeExample() {
  const fee = readFee();
  const items: Item[] = [{ description: '', qty: 1, rate: 30000, amount: 30000 }];
  const p = priceWithFee(items, fee.mode, fee);
  const pays = p.amount + p.onlineFee;
  $('[data-fee-example]').innerHTML =
    fee.mode === 'none'
      ? `Example: on an AED 300.00 invoice the client pays <b>AED 300.00</b> and you receive about <b>${aed(30000 - feeOn(30000, fee))}</b>.`
      : `Example: on an AED 300.00 invoice the client pays <b>${aed(pays)}</b> and you receive about <b>${aed(pays - feeOn(pays, fee))}</b>.`;
}
function reminderOpts() {
  const on = field('remindersEnabled', sForm).checked;
  $$('input', $('[data-reminder-opts]')).forEach((i) => ((i as HTMLInputElement).disabled = !on));
}

/* -------------------------------------------------------------------- export */
function exportCsv() {
  const d = state.data;
  if (!d) return;
  const cols = ['Number', 'Client', 'Email', 'Issued', 'Due', 'Status', 'Invoice total', 'Online fee', 'Paid', 'Ziina fee', 'Paid on', 'Paid via', 'Reference', 'Description'];
  const amt = (f: number | null) => (f === null ? '' : (f / 100).toFixed(2));
  const rows = d.invoices.filter((i) => matches(i, d)).map((i) => [
    i.number,
    i.client,
    i.clientEmail,
    i.issuedOn,
    i.dueOn,
    status(i, d.today).label,
    amt(i.amount),
    amt(i.onlineFee),
    i.status === 'paid' ? amt(i.paidAmount || i.amount) : '',
    i.status === 'paid' ? amt(i.ziinaFee) : '',
    i.paidAt ? dubai(i.paidAt).slice(0, 16).replace('T', ' ') : '',
    i.paidVia,
    i.paidVia === 'ziina' ? i.paymentId : '',
    i.description,
  ]);
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [cols, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  a.download = `invoices-${d.today}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function whatsappText(inv: AdminInvoice) {
  return [
    `Hello ${inv.client}, here is invoice ${inv.number} from ${state.data?.settings.business.name || 'RizcoReach'} for AED ${money(inv.payTotal)}${inv.dueOn ? `, due ${fmtDay(inv.dueOn)}` : ''}.`,
    '',
    `View and pay securely: ${payLink(inv)}`,
    '',
    'You can pay with Apple Pay, Google Pay or card. Thank you.',
  ].join('\n');
}

/* -------------------------------------------------------------------- events */
document.addEventListener('click', async (e) => {
  const t = e.target as HTMLElement;
  // Close open "More" menus when clicking elsewhere.
  $$<HTMLDetailsElement>('details.menu[open]').forEach((m) => !m.contains(t) && (m.open = false));

  const goto = t.closest<HTMLElement>('[data-goto]');
  if (goto) return setTab(goto.dataset.goto as Tab);
  const tabBtn = t.closest<HTMLElement>('[data-tab-btn]');
  if (tabBtn) return setTab(tabBtn.dataset.tabBtn as Tab);
  const chip = t.closest<HTMLElement>('[data-filter]');
  if (chip) {
    state.filter = chip.dataset.filter as Filter;
    return render();
  }

  const btn = t.closest<HTMLElement>('[data-act]');
  const act_ = btn?.dataset.act;
  if (act_ === 'new') return openInvoice();
  if (act_ === 'new-plan') return openInvoice({}, true);
  if (act_ === 'close') return (btn!.closest('dialog') as HTMLDialogElement).close();
  if (act_ === 'add-item') {
    ($('[data-k="description"]', itemRow()) as HTMLInputElement).focus();
    return;
  }
  if (act_ === 'remove-item') {
    const rows = $$('.item', form);
    if (rows.length > 1) btn!.closest('.item')!.remove();
    else rows[0].querySelectorAll('input').forEach((i) => (i.value = i.dataset.k === 'qty' ? '1' : ''));
    return updateSummary();
  }
  if (act_ === 'csv') return exportCsv();
  if (act_ === 'sync') {
    const reply = await act({ op: 'sync' }, btn);
    if (reply) {
      const n = (reply.result as { paid: number }).paid;
      toast(n ? `${n} new ${n === 1 ? 'payment' : 'payments'} found` : 'Everything is up to date');
    }
    return;
  }
  if (act_ === 'test-email') {
    const reply = await act({ op: 'testEmail' }, btn);
    if (reply) toast(reply.mail?.ok ? `Test email sent to ${(reply.result as { to: string }).to}` : mailError(reply.mail?.error || ''), !reply.mail?.ok);
    return;
  }

  const d = state.data;
  if (!d) return;

  const card = t.closest<HTMLElement>('[data-id]');
  const inv = card ? d.invoices.find((i) => i.id === card.dataset.id) : undefined;
  if (inv && act_) {
    if (act_ === 'copy') {
      try {
        await navigator.clipboard.writeText(payLink(inv));
        toast('Payment link copied');
      } catch {
        window.prompt('Copy this link', payLink(inv));
      }
      return;
    }
    if (act_ === 'copy-ref') {
      await navigator.clipboard.writeText(inv.paymentId).catch(() => window.prompt('Ziina reference', inv.paymentId));
      return toast('Reference copied');
    }
    if (act_ === 'whatsapp') {
      window.open(`https://wa.me/${inv.clientWa}?text=${encodeURIComponent(whatsappText(inv))}`, '_blank', 'noopener');
      return;
    }
    if (act_ === 'edit') return openEdit(inv, '');
    if (act_ === 'send' || act_ === 'remind' || act_ === 'receipt') {
      if (!inv.clientEmail) return openEdit(inv, act_);
      const what = act_ === 'send' ? `Email invoice ${inv.number}` : act_ === 'remind' ? `Send a payment reminder for ${inv.number}` : `Email the receipt for ${inv.number}`;
      if (!window.confirm(`${what} to ${inv.clientEmail}?`)) return;
      await sendMail(inv, act_, btn);
      return;
    }
    if (act_ === 'markPaid' && !window.confirm(`Mark ${inv.number} as paid? Only do this for money received another way (bank transfer or cash).`)) return;
    if (act_ === 'void' && !window.confirm(`Cancel ${inv.number}? Its payment link will stop taking payments.`)) return;
    if (act_ === 'delete' && !window.confirm(`Delete ${inv.number}? Its link will stop working.`)) return;
    const reply = await act({ op: act_, id: inv.id }, btn);
    if (reply) toast({ markPaid: 'Marked as paid', void: 'Invoice cancelled', unvoid: 'Invoice restored', delete: 'Invoice deleted' }[act_] || 'Saved');
    return;
  }

  const planCard = t.closest<HTMLElement>('[data-plan]');
  const planBtn = t.closest<HTMLElement>('[data-plan-act]');
  const plan = planCard ? d.plans.find((p) => p.id === planCard.dataset.plan) : undefined;
  if (plan && planBtn) {
    const what = planBtn.dataset.planAct;
    if (what === 'edit') return openPlan(plan);
    if (what === 'invoices') {
      state.search = plan.client;
      state.filter = 'all';
      ($('[data-search]') as HTMLInputElement).value = plan.client;
      setTab('invoices');
      return render();
    }
    if (what === 'toggle') {
      const r = await act({ op: 'planToggle', id: plan.id, active: !plan.active }, planBtn);
      if (r) toast(plan.active ? 'Paused. No invoices are created until you resume it.' : `Resumed. Next invoice on ${fmtDay((r.result as Plan).nextOn)}.`);
      return;
    }
    if (what === 'run') {
      if (!window.confirm(`Create ${plan.client}'s next invoice now${plan.autoEmail ? ` and email it to ${plan.clientEmail}` : ''}? The schedule stays the same.`)) return;
      const r = await act({ op: 'planRun', id: plan.id }, planBtn);
      if (r) toast(r.mail ? (r.mail.ok ? 'Invoice created and emailed' : `Invoice created. ${mailError(r.mail.error)}`) : 'Invoice created', !!r.mail && !r.mail.ok);
      return;
    }
    if (what === 'delete') {
      if (!window.confirm(`Delete ${plan.client}'s recurring invoice? Invoices already created stay.`)) return;
      if (await act({ op: 'planDelete', id: plan.id }, planBtn)) toast('Recurring invoice deleted');
      return;
    }
  }

  const clientRow = t.closest<HTMLElement>('[data-client]');
  const clientBtn = t.closest<HTMLElement>('[data-client-act]');
  if (clientRow && clientBtn) {
    const c = clients(d).find((x) => x.name === clientRow.dataset.client);
    if (!c) return;
    if (clientBtn.dataset.clientAct === 'invoice') return openInvoice({ client: c.name, clientEmail: c.email, clientWa: c.wa, clientAddress: c.address });
    state.search = c.name;
    state.filter = 'all';
    ($('[data-search]') as HTMLInputElement).value = c.name;
    setTab('invoices');
    render();
  }
});

$('[data-search]').addEventListener('input', (e) => {
  state.search = (e.target as HTMLInputElement).value;
  if (state.data) renderInvoices(state.data);
});

$('[data-form="pair"]').addEventListener('submit', async (e) => {
  e.preventDefault();
  state.key = (field('key', e.target as HTMLFormElement) as HTMLInputElement).value.trim();
  store.set(state.key);
  await load();
});

form.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'client' && state.data) {
    // Picking a known client fills in their details.
    const c = clients(state.data).find((x) => x.name.toLowerCase() === t.value.trim().toLowerCase());
    if (c) for (const [k, v] of [['clientEmail', c.email], ['clientWa', c.wa], ['clientAddress', c.address]] as const) if (!field(k).value && v) field(k).value = v;
  }
  updateSummary();
});
form.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.name === 'recurring') setRecurring(t.checked);
  updateSummary();
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
  submitInvoice(submitter?.dataset.submit === 'send' ? 'send' : 'create');
});

editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = state.data;
  const inv = d?.invoices.find((i) => i.id === field('id', editForm).value);
  if (!inv) return;
  const then = field('then', editForm).value as '' | 'send' | 'remind' | 'receipt';
  const email = field('clientEmail', editForm).value.trim();
  const err = $('[data-edit-error]');
  err.textContent = '';
  const btn = $('[data-edit-submit]');
  if (then) {
    if (!email) return void (err.textContent = ERRORS.email_required);
    btn.classList.add('is-busy');
    const ok = await sendMail(inv, then, null, email);
    btn.classList.remove('is-busy');
    if (ok) edit.close();
    else err.textContent = 'Not sent. See the message below.';
    return;
  }
  const patch = { clientEmail: email, clientWa: field('clientWa', editForm).value, dueOn: field('dueOn', editForm).value, notes: field<HTMLTextAreaElement>('notes', editForm).value };
  btn.classList.add('is-busy');
  try {
    await api('POST', { op: 'update', id: inv.id, patch });
    edit.close();
    render();
    toast('Saved');
  } catch (ex) {
    err.textContent = ERRORS[(ex as Error).message] || "Couldn't save. Try again.";
  } finally {
    btn.classList.remove('is-busy');
  }
});

sForm.addEventListener('input', (e) => {
  const name = (e.target as HTMLInputElement).name;
  if (['feeMode', 'feePercent', 'feeFixed'].includes(name)) feeExample();
  if (name === 'remindersEnabled') reminderOpts();
});
sForm.addEventListener('change', () => reminderOpts());
sForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = (k: string) => field(k, sForm).value;
  const err = $('[data-settings-error]');
  err.textContent = '';
  const fee = readFee();
  if (fee.percentBp < 0 || fee.percentBp > 1000 || fee.fixedFils < 0 || fee.fixedFils > 2000) return void (err.textContent = 'Fee percent must be 0 to 10, and the fixed fee 0 to 20.');
  const settings: Settings = {
    business: { name: v('bizName'), address: v('bizAddress'), email: v('bizEmail'), phone: v('bizPhone'), website: v('bizWebsite'), bank: v('bizBank') },
    fee,
    dueDays: Number(v('dueDays')) || 0,
    notes: v('notes'),
    reminders: {
      enabled: field('remindersEnabled', sForm).checked,
      onDue: field('remindersOnDue', sForm).checked,
      afterDays: v('remindersAfter')
        .split(/[,\s]+/)
        .map(Number)
        .filter((n) => n > 0),
    },
    receipts: field('receipts', sForm).checked,
    notifyOwner: field('notifyOwner', sForm).checked,
  };
  const btn = $('button', sForm.querySelector('.settings__save') as HTMLElement);
  if (await act({ op: 'settings', settings }, btn)) {
    fillSettings();
    toast('Settings saved');
  }
});

/* ---------------------------------------------------------------------- go */
const hash = location.hash.slice(1) as Tab;
if (['recurring', 'clients', 'settings'].includes(hash)) setTab(hash);
state.key = store.get();
if (state.key) load();
else showPair();
