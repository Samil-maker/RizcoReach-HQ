/* Auto Sender's dashboard: shows what is saved, and asks the worker (background.js) for every change. */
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
  you: ['Needs you', (p) => ['replied', 'check'].includes(p.status) && !p.human],
  hot: ['Replied', (p) => ['answering', 'answered', 'replied', 'later'].includes(p.status)],
  queue: ['Waiting to send', (p) => p.status === 'queued'],
  sent: ['Sent', (p) => ['waiting', 'done'].includes(p.status)],
  over: ['Closed', (p) => ['no', 'talked', 'nowhatsapp', 'stopped'].includes(p.status)],
};
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/* ------------------------------------------------------------ the run */
function renderRun() {
  const { run, find, settings } = S;
  $('[data-dot]').className = run.on ? 'on' : run.alert ? 'bad' : '';
  $('[data-state]').textContent = run.on ? 'Running' : run.alert ? 'Stopped' : 'Off';
  const next = run.on && run.nextAt > Date.now() && run.note === 'Waiting before the next message' ? `Next message around ${new Date(run.nextAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : run.note;
  $('[data-note]').textContent = run.on ? [next, settings.find && find.note].filter(Boolean).join('. ') : run.alert || 'Press Start once. It finds businesses, messages them, follows up and answers by itself while Chrome is open.';
  const b = $('[data-act=toggle]');
  b.textContent = run.on ? 'Stop' : 'Start';
  b.classList.toggle('stop', !!run.on);
  $('[data-find-alert] span').textContent = find.alert || '';
  $('[data-find-alert]').hidden = !find.alert;
  $('[data-test]').textContent = run.test || '';
  $('[data-ig-state]').textContent = find.igAlert || (settings.igToken ? 'Connected' : 'Not connected');
}

/* ------------------------------------------------------------- people */
function renderPeople() {
  const people = Object.values(S.people);
  const count = (k) => people.filter(FILTERS[k][1]).length;
  const today = (S.run.sent || {})[AS.dayKey(Date.now())] || 0;
  $('[data-counts]').replaceChildren(
    ...[
      ['Sent today', today, ` of ${S.settings.perDay}`],
      ['Waiting to send', count('queue')],
      ['Messaged in total', people.filter((p) => p.sent.length).length],
      ['Replied', count('hot')],
      ['Booking link sent', people.filter((p) => p.answers.length).length],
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
  const q = $('[data-search]').value.trim().toLowerCase();
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  const list = people
    .filter(FILTERS[S.filter][1])
    .filter((p) => !q || `${p.business} ${p.instagram}`.toLowerCase().includes(q) || (digits.length > 2 && p.phone.includes(digits)))
    .sort((a, b) => last(b) - last(a));
  $('[data-people]').replaceChildren(...list.slice(0, 300).map(row));
  const empty = $('[data-empty]');
  empty.hidden = list.length > 0;
  empty.textContent = people.length ? 'Nobody here.' : S.settings.find ? 'Nobody yet. Press Start and the first businesses show up here in a minute or two.' : 'Nobody yet. Add your own list below, or turn on finding in Settings.';
}
const last = (p) => p.replyAt || (p.sent.length ? p.sent[p.sent.length - 1].at : p.addedAt);

function row(p) {
  const status = p.status === 'waiting' ? `Follow up ${when(p.dueAt).split(',')[0]}` : p.human ? "You're talking to them" : AS.STATUS[p.status];
  const tone = FILTERS.you[1](p) ? ' you' : ['answering', 'answered'].includes(p.status) ? ' good' : '';
  const d = el(
    'details',
    { open: S.open.has(p.id) },
    el('summary', {}, el('b', { textContent: p.business || p.instagram || 'No name' }), el('span', { textContent: AS.showPhone(p.phone) }), el('span', { textContent: AS.OFFERS[p.offer].label }), el('span', { className: `st${tone}`, textContent: status })),
  );
  if (d.open) d.append(more(p));
  d.firstChild.onclick = (e) => {
    e.preventDefault(); // the list is redrawn often: what is open is kept in S, not in the page
    if (!S.open.delete(p.id)) S.open.add(p.id);
    renderPeople();
  };
  return el('li', {}, d);
}
function more(p) {
  const talk = [...p.sent.map((m) => ({ at: m.at, text: m.text })), ...(p.reply ? [{ at: p.replyAt, text: p.reply, them: true }] : [])].sort((a, b) => a.at - b.at);
  const act = (label, msg) => el('button', { type: 'button', className: 'btn quiet', textContent: label, onclick: () => send(msg) });
  const link = (label, href) => el('a', { className: 'btn quiet', textContent: label, href, target: '_blank', rel: 'noopener' });
  return el(
    'div',
    { className: 'more' },
    p.error ? el('p', { textContent: p.error }) : '',
    ...talk.map((m) => el('div', { className: `bubble${m.them ? ' them' : ''}` }, m.text, el('small', { textContent: when(m.at) }))),
    ['queued', 'waiting'].includes(p.status) ? el('div', { className: 'bubble next' }, AS.messageFor(p, S.settings), el('small', { textContent: 'Next message' })) : '',
    el(
      'div',
      { className: 'row' },
      link('Open chat', `https://wa.me/${p.phone.slice(1)}`),
      p.instagram ? link('Instagram', `https://www.instagram.com/${encodeURIComponent(p.instagram)}/`) : '',
      p.status === 'stopped' ? '' : act('Never message', { type: 'person:set', id: p.id, status: 'stopped' }),
      act('Delete', { type: 'person:delete', id: p.id }),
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
  $('[data-messages]').replaceChildren(
    ...Object.entries(AS.MESSAGE_LABELS).map(([key, label]) => {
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
        problem.textContent = AS.messageProblem(box.value);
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
const LISTS = ['kinds', 'areas', 'exclude'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
$('[data-days]').append(...[1, 2, 3, 4, 5, 6, 0].map((d) => el('label', {}, el('input', { type: 'checkbox', name: 'days', value: d }), DAYS[d])));

function renderSettings() {
  const s = S.settings;
  for (const f of form.elements) {
    if (!f.name) continue;
    if (f.name === 'days') f.checked = s.days.includes(Number(f.value));
    else if (f.type === 'checkbox') f.checked = !!s[f.name];
    else if (LISTS.includes(f.name)) f.value = s[f.name].join('\n');
    else if (/^followDay\d$/.test(f.name)) f.value = s.followDays[f.name.slice(-1)];
    else f.value = s[f.name];
  }
}
form.onsubmit = async (e) => {
  e.preventDefault();
  const patch = { days: $$('[name=days]:checked', form).map((f) => Number(f.value)), followDays: [form.followDay0.value, form.followDay1.value] };
  for (const f of form.elements) {
    if (!f.name || f.name === 'days' || /^followDay/.test(f.name)) continue;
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
  out.textContent = r.error || [`${r.added} added`, r.known && `${r.known} messaged or here already`, r.bad && `${r.bad} with no usable number`].filter(Boolean).join(', ');
  if (r.added) $('[data-list]').value = '';
}
const ACTIONS = {
  toggle: () => send({ type: S.run.on ? 'stop' : 'start' }),
  'find-resume': () => send({ type: 'find:resume' }),
  add: () => addList($('[data-list]').value),
  test: async () => {
    const r = await send({ type: 'test', phone: $('[data-test-phone]').value, offer: form.offer.value });
    if (r.error) $('[data-test]').textContent = r.error;
  },
  'ig-connect': async () => {
    const out = $('[data-ig-state]');
    out.textContent = 'Connecting';
    const v = Object.fromEntries($$('[data-ig]').map((i) => [i.dataset.ig, i.value.trim()]));
    const r = await send({ type: 'instagram:connect', ...v });
    out.textContent = r.error || `Connected as @${r.username}`;
    if (!r.error) $$('[data-ig]').forEach((i) => (i.value = ''));
  },
  export: () => {
    const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const rows = Object.values(S.people).map((p) => [p.business, p.phone.slice(1), p.instagram, AS.OFFERS[p.offer].label, AS.STATUS[p.status], p.sent.length ? new Date(p.sent[0].at).toISOString().slice(0, 10) : '', p.reply]);
    const csv = [['business', 'phone', 'instagram', 'offer', 'status', 'first_message', 'reply'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
    const a = el('a', { href: URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })), download: `auto-sender-${AS.dayKey(Date.now())}.csv` });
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
  if (changes.people || changes.run || changes.settings) renderPeople();
  if (changes.settings && !form.contains(document.activeElement)) renderSettings();
});
chrome.storage.local.get(['settings', 'people', 'run', 'find']).then((s) => {
  read(s);
  renderRun();
  renderPeople();
  renderMessages();
  renderSettings();
  showTab();
});
