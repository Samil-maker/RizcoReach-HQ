/* Insta Sender's dashboard: shows what is saved, and asks the worker (background.js) for every change. */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const send = (msg) => chrome.runtime.sendMessage(msg);
/** An element from its properties and children. Text goes in as text, so nothing found online can run here. */
const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter((c) => c !== null && c !== undefined && c !== ''));
  return n;
};

const S = { settings: AS.settings({}), people: {}, run: {}, find: {}, filter: 'all', offer: 'ads', open: new Set() };
const FILTERS = {
  all: ['Everyone', () => true],
  queue: ['Waiting', (p) => p.status === 'queued'],
  sent: ['Sent', (p) => p.status === 'done'],
  replied: ['Replied', (p) => !!p.reply],
  look: ['To look at', (p) => ['check', 'half'].includes(p.status)],
  skipped: ['Skipped', (p) => ['talked', 'closed', 'quiet', 'stopped'].includes(p.status)],
};
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/* ------------------------------------------------------------ the run */
function renderRun() {
  const { run, find, settings } = S;
  const finishing = !run.on && run.job && run.job.kind === 'send';
  $('[data-dot]').className = run.on || finishing ? 'on' : run.alert ? 'bad' : '';
  $('[data-state]').textContent = run.on ? (run.me ? `Running on @${run.me}` : 'Running') : finishing ? 'Stopping' : run.alert ? 'Stopped' : 'Off';
  const next = run.on && run.nextAt > Date.now() && run.note === 'Waiting before the next one' ? `Next one around ${new Date(run.nextAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : run.note;
  $('[data-note]').textContent = run.on ? next : finishing ? 'Finishing the one it started' : run.alert || run.note || 'Press Start once. It finds businesses and messages them by itself while Chrome is open.';
  const b = $('[data-act=toggle]');
  b.textContent = run.on ? 'Stop' : 'Start';
  b.classList.toggle('stop', !!run.on);
  $('[data-me]').textContent = run.me ? (settings.accounts.includes(run.me) ? `This Chrome profile sends from @${run.me}` : `This Chrome profile is logged in as @${run.me}, which is not on the list`) : '';
  $('[data-find-alert] span').textContent = find.alert || '';
  $('[data-find-alert]').hidden = !find.alert;
  $('[data-test]').textContent = run.test || '';
  $('[data-tip] span').textContent = run.tip || '';
  $('[data-tip]').hidden = !run.tip;
  $('[data-ig-state]').textContent = find.igAlert || (settings.igToken ? `Connected${settings.igUser ? ` as @${settings.igUser}` : ''}${settings.igUntil ? ` until ${when(settings.igUntil).split(',')[0]}` : ". You don't have to do this again"}` : 'Not connected');
}

/* --------------------------------------------- before the first message */
function renderSteps() {
  const { run, settings, people } = S;
  const steps = [
    [settings.accounts.length > 0, 'Write the accounts you send from. Never your main one', 'Settings'],
    [!!run.tested, 'Log in to one of them on instagram.com in this Chrome profile, then send a test to a friend or another account of yours', 'Settings'],
    [Object.values(people).some((p) => p.sent.length), 'Press Start'],
  ];
  const todo = !run.on && !steps[2][0] && !(steps[0][0] && steps[1][0]);
  $('[data-steps]').hidden = !todo;
  if (todo) $('[data-finder]').hidden = true;
  $('[data-steps] ol').replaceChildren(...steps.map(([done, what, where], i) => el('li', {}, el('span', { className: done ? 'good st' : '', style: 'text-align:left', textContent: done ? 'Done' : `${i + 1}.` }), el('span', { textContent: what }), where && !done ? el('a', { className: 'st', href: '#settings', textContent: where }) : el('span'))));
}

/* ------------------------------------------------- what it is searching */
const FEW_LINES = 6;
function renderFinder() {
  const { run, find, settings } = S;
  $('[data-finder]').hidden = !settings.find;
  if (!settings.find) return;
  const { job } = find;
  const wait = Math.ceil(((find.nextAt || 0) - Date.now()) / 1000);
  const place = (x) => `${x.kind}, ${x.area}${x.page ? `, page ${x.page + 1}` : ''}`;
  $('.now i').className = job ? 'busy' : run.on && !find.note ? 'on' : '';
  $('[data-find-now]').textContent = job
    ? `Searching ${AS.ENGINES[job.engine].name}: ${place(job)}`
    : !run.on
      ? 'Not searching. Press Start'
      : find.note || (run.job ? 'Sending first, then it searches on' : wait > 0 ? `Next search in ${wait} second${wait === 1 ? '' : 's'}` : 'Starting the next search');
  const day = find.day && find.day.key === AS.dayKey(Date.now()) ? find.day : { searches: 0, seen: 0, added: 0 };
  $('[data-find-sum]').textContent = `Today: ${day.searches} of ${settings.searchesPerDay} searches, ${day.seen} businesses seen, ${day.added} added`;
}
function renderLog() {
  const log = S.find.log || [];
  $('[data-find-log]').replaceChildren(
    ...log.slice(0, S.allLog ? log.length : FEW_LINES).map((x) =>
      el(
        'li',
        {},
        el('time', { textContent: new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) }),
        el('span', { textContent: `${x.kind}, ${x.area}${x.page ? `, page ${x.page + 1}` : ''}` }),
        el('span', { className: x.problem ? 'st you' : x.added ? 'st good' : 'st', textContent: x.problem || (x.seen ? `${x.seen} seen, ${S.settings.accounts.length > 1 ? `${x.mine} for this account, ` : ''}${x.added} added` : 'Nobody new here') }),
      ),
    ),
  );
  const b = $('[data-act=log]');
  b.hidden = log.length <= FEW_LINES;
  b.textContent = S.allLog ? 'Show fewer' : `Show the last ${log.length} searches`;
}
setInterval(() => (renderFinder(), renderSteps()), 1000); // the countdown

/* ------------------------------------------------------------- people */
/** The people the filter and the search leave. */
function shown() {
  const q = $('[data-search]').value.trim().toLowerCase();
  return Object.values(S.people)
    .filter(FILTERS[S.filter][1])
    .filter((p) => !q || `${p.business} @${p.instagram}`.toLowerCase().includes(q))
    .sort((a, b) => last(b) - last(a));
}
function renderPeople() {
  const people = Object.values(S.people);
  const count = (k) => people.filter(FILTERS[k][1]).length;
  const today = (S.run.sent || {})[AS.dayKey(Date.now())] || 0;
  const total = AS.results(people);
  $('[data-counts]').replaceChildren(
    ...[
      ['Sent today', today, ` of ${S.settings.perDay}`],
      ['Waiting', count('queue')],
      ['Sent in total', total.sent],
      ['Replied', total.replied, total.sent ? ` ${total.rate}%, ${total.booked} call${total.booked === 1 ? '' : 's'}` : ''],
    ].map(([label, n, of]) => el('div', {}, el('dt', { textContent: label }), el('dd', {}, String(n), of ? el('small', { textContent: of }) : ''))),
  );
  $('[data-filters]').replaceChildren(
    ...Object.entries(FILTERS).map(([k, [label]]) => {
      const b = el('button', { type: 'button', textContent: k === 'all' ? label : `${label} ${count(k)}` });
      b.setAttribute('aria-pressed', S.filter === k);
      b.onclick = () => ((S.filter = k), renderPeople());
      return b;
    }),
  );
  const list = shown();
  const rest = $('[data-act=remove]');
  rest.hidden = !list.length;
  rest.textContent = `Remove ${list.length === people.length ? 'all' : 'these'} ${list.length}`;
  $('[data-people]').replaceChildren(...list.slice(0, 300).map(row));
  const empty = $('[data-empty]');
  empty.hidden = list.length > 0;
  empty.textContent = people.length ? 'Nobody here.' : S.settings.find ? 'Nobody yet. Press Start and the first businesses show up here in a minute or two.' : 'Nobody yet. Add your own list below, or turn on finding in Settings.';
}
const last = (p) => (p.sent.length ? p.sent[p.sent.length - 1].at : p.addedAt);

function row(p) {
  const status = { replied: 'Replied', booked: 'Call booked' }[p.reply] || (p.status === 'queued' && p.out ? `${p.out} of ${(p.blocks || AS.PARTS).length} sent` : AS.STATUS[p.status]);
  const tone = ['check', 'half'].includes(p.status) ? ' you' : p.reply ? ' good' : '';
  const d = el(
    'details',
    { open: S.open.has(p.id) },
    el('summary', {}, el('b', { textContent: p.business || p.instagram }), el('span', { textContent: '@' + p.instagram }), el('span', { textContent: AS.OFFERS[p.offer].label }), el('span', { className: `st${tone}`, textContent: status })),
  );
  if (d.open) d.append(more(p));
  d.firstChild.onclick = (e) => {
    e.preventDefault(); // the list is redrawn often: what is open is kept in S, not in the page
    if (!S.open.delete(p.id)) S.open.add(p.id);
    renderPeople();
  };
  const x = el('button', { type: 'button', className: 'x', textContent: '×', title: 'Remove', onclick: () => remove([p.id]) });
  x.setAttribute('aria-label', `Remove ${p.business || p.instagram}`);
  return el('li', {}, d, x);
}
function more(p) {
  const act = (label, msg) => el('button', { type: 'button', className: 'btn quiet', textContent: label, onclick: () => send(msg) });
  const came = (label, reply) => {
    const b = act(label, { type: 'person:reply', id: p.id, reply });
    b.className = p.reply === reply ? 'btn' : 'btn quiet';
    b.setAttribute('aria-pressed', p.reply === reply);
    return b;
  };
  const link = (label, href) => el('a', { className: 'btn quiet', textContent: label, href, target: '_blank', rel: 'noopener' });
  return el(
    'div',
    { className: 'more' },
    p.error ? el('p', { textContent: p.error }) : '',
    ...p.sent.map((m) => el('div', { className: 'bubble' }, m.text, el('small', { textContent: when(m.at) }))),
    ...(p.status === 'queued' ? (p.blocks || AS.messagesFor(p, S.settings)).slice(p.out || 0).map((t) => el('div', { className: 'bubble next' }, t)) : []),
    el(
      'div',
      { className: 'row' },
      link('Open chat', `https://ig.me/m/${encodeURIComponent(p.instagram)}`),
      link('Their page', `https://www.instagram.com/${encodeURIComponent(p.instagram)}/`),
      p.sent.length ? came('They replied', 'replied') : '',
      p.sent.length ? came('Call booked', 'booked') : '',
      p.status === 'check' ? act('It was sent', { type: 'person:set', id: p.id, status: 'done' }) : '',
      p.status === 'stopped' ? '' : act('Never message', { type: 'person:set', id: p.id, status: 'stopped' }),
    ),
  );
}

/* ----------------------------------------------------------- messages */
function renderMessages() {
  $('[data-offers]').replaceChildren(
    ...Object.entries(AS.OFFERS).map(([k, o]) => {
      const b = el('button', { type: 'button', textContent: o.label });
      b.setAttribute('aria-pressed', S.offer === k);
      b.onclick = () => ((S.offer = k), renderMessages());
      return b;
    }),
  );
  const offer = S.offer;
  const r = AS.results(Object.values(S.people).filter((p) => p.offer === offer));
  $('[data-results]').textContent = r.sent ? `${AS.OFFERS[offer].label}: ${r.sent} sent, ${r.replied} replied (${r.rate}%), ${r.booked} booked a call. Mark who replied under People, and you see which message works best.` : '';
  $('[data-messages]').replaceChildren(
    ...Object.entries(AS.PART_LABELS).map(([key, label]) => {
      const box = el('textarea', { value: AS.template(S.settings, offer, key) });
      box.setAttribute('aria-label', label);
      const problem = el('span', { className: 'problem' });
      const reset = el('button', { type: 'button', className: 'btn quiet', textContent: 'Back to the original' });
      const write = (text) => {
        const messages = structuredClone(S.settings.messages);
        messages[offer] = { ...messages[offer], [key]: text === AS.OFFERS[offer].messages[key] ? '' : text };
        S.settings.messages = messages;
        reset.hidden = !messages[offer][key];
        return send({ type: 'settings:save', patch: { messages } });
      };
      reset.hidden = !((S.settings.messages[offer] || {})[key] || '');
      reset.onclick = () => ((box.value = AS.OFFERS[offer].messages[key]), (problem.textContent = ''), write(box.value));
      box.onchange = async () => {
        const others = AS.PARTS.filter((k) => k !== key).map((k) => AS.template(S.settings, offer, k)).join('');
        problem.textContent = AS.messageProblem(box.value, others);
        if (problem.textContent) return (problem.textContent += '. Not saved');
        await write(box.value);
        problem.replaceChildren(el('small', { textContent: 'Saved' }));
      };
      return el('article', {}, el('h2', {}, label, reset), box, problem);
    }),
  );
}

/* ----------------------------------------------------------- settings */
const form = $('[data-settings]');
const LISTS = ['accounts', 'kinds', 'areas', 'exclude'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
$('[data-days]').append(...[1, 2, 3, 4, 5, 6, 0].map((d) => el('label', {}, el('input', { type: 'checkbox', name: 'days', value: d }), DAYS[d])));

function renderSettings() {
  const s = S.settings;
  for (const f of form.elements) {
    if (!f.name) continue;
    if (f.name === 'days') f.checked = s.days.includes(Number(f.value));
    else if (f.type === 'checkbox') f.checked = !!s[f.name];
    else if (LISTS.includes(f.name)) f.value = s[f.name].join('\n');
    else f.value = s[f.name];
  }
  for (const k of LISTS.slice(1)) $(`[data-n=${k}]`).textContent = s[k].length;
}
form.onsubmit = async (e) => {
  e.preventDefault();
  const patch = { days: $$('[name=days]:checked', form).map((f) => Number(f.value)) };
  for (const f of form.elements) {
    if (!f.name || f.name === 'days') continue;
    patch[f.name] = f.type === 'checkbox' ? f.checked : LISTS.includes(f.name) ? f.value.split('\n') : f.value.trim();
  }
  await send({ type: 'settings:save', patch });
  $('[data-saved]').textContent = 'Saved';
  setTimeout(() => ($('[data-saved]').textContent = ''), 2500);
};

/* ------------------------------------------------------------ actions */
async function addList(text) {
  const out = $('[data-added]');
  const r = await send({ type: 'people:add', list: AS.parseList(text) });
  out.textContent = r.error || [`${r.added} added`, r.known && `${r.known} messaged or here already`, r.bad && `${r.bad} with no Instagram name`].filter(Boolean).join(', ');
  if (r.added) $('[data-list]').value = '';
}
const remove = (ids) => send({ type: 'people:remove', ids });
const ACTIONS = {
  toggle: () => send({ type: S.run.on ? 'stop' : 'start' }),
  tip: () => send({ type: 'tip:ok' }),
  'find-resume': () => send({ type: 'find:resume' }),
  log: () => ((S.allLog = !S.allLog), renderLog()),
  add: () => addList($('[data-list]').value),
  skip: async () => {
    const r = await send({ type: 'people:skip', list: AS.parseList($('[data-list]').value) });
    $('[data-added]').textContent = `${r.skipped} will never be messaged from here`;
    if (r.skipped) $('[data-list]').value = '';
  },
  test: async () => {
    const r = await send({ type: 'test', handle: $('[data-test-handle]').value, offer: form.offer.value });
    if (r.error) $('[data-test]').textContent = r.error;
  },
  'ig-connect': async () => {
    const out = $('[data-ig-said]');
    out.textContent = 'Connecting';
    const v = Object.fromEntries($$('[data-ig]').map((i) => [i.dataset.ig, i.value.trim()]));
    const r = await send({ type: 'instagram:connect', ...v });
    out.textContent = r.error || '';
    if (r.error) return;
    $$('[data-ig]').forEach((i) => (i.value = ''));
    $('[data-ig-box]').open = false;
  },
  remove: () => {
    const ids = shown().map((p) => p.id);
    const waiting = shown().filter(FILTERS.queue[1]).length;
    if (confirm(`Remove ${ids.length} from the list?${waiting ? ` ${waiting} of them won't be messaged.` : ''}`)) remove(ids);
  },
  export: () => {
    const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = Object.values(S.people).map((p) => [p.business, p.instagram, AS.OFFERS[p.offer].label, AS.STATUS[p.status], p.reply, p.sent.length ? new Date(p.sent[0].at).toISOString().slice(0, 10) : '']);
    const csv = [['business', 'instagram', 'offer', 'status', 'reply', 'sent'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: `rizcoreach-insta-sender-${AS.dayKey(Date.now())}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act) ACTIONS[act.dataset.act]();
  const tab = e.target.closest('[data-tab]');
  if (tab) location.hash = tab.dataset.tab;
});
$('[data-search]').oninput = renderPeople;
$('[data-file]').onchange = async (e) => {
  const [f] = e.target.files;
  if (f) await addList(await f.text());
  e.target.value = '';
};
function showTab() {
  const tab = ['messages', 'settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'people';
  for (const b of $$('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const v of $$('[role=tabpanel]')) v.hidden = v.id !== `v-${tab}`;
}
addEventListener('hashchange', showTab);

/* -------------------------------------------------------------- start */
const read = (s) => Object.assign(S, { settings: 'settings' in s ? AS.settings(s.settings) : S.settings, people: s.people || S.people, run: s.run || S.run, find: s.find || S.find });
chrome.storage.onChanged.addListener((changes) => {
  read(Object.fromEntries(Object.entries(changes).map(([k, c]) => [k, c.newValue])));
  renderRun();
  renderFinder();
  renderSteps();
  if (changes.find) renderLog();
  if (changes.people || changes.run || changes.settings) renderPeople();
  if (changes.settings && !form.contains(document.activeElement)) renderSettings();
});
chrome.storage.local.get(['settings', 'people', 'run', 'find']).then((s) => {
  read(s);
  renderRun();
  renderFinder();
  renderSteps();
  renderLog();
  renderPeople();
  renderMessages();
  renderSettings();
  showTab();
});
