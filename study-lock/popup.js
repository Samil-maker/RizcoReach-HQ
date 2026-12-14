// Study Lock toolbar popup: start a study session, or see how long the running one has left.
const S = globalThis.StudyLock;
const ext = globalThis.browser ?? globalThis.chrome;
const { h } = S;
const app = document.getElementById('app');

let state = { channels: [], session: null };
let picked = null; // minutes waiting for confirmation
let customOpen = false;
let error = '';
let ticker = null;

const header = () => h('div', { class: 'head' }, h('span', { class: 'mark' }, S.lockIcon(16), 'Study Lock'));

/** Chrome keeps extensions out of Incognito windows unless allowed, which would make a session easy to skip. */
async function incognitoAllowed() {
  try {
    if (ext.extension && ext.extension.isAllowedIncognitoAccess) return await ext.extension.isAllowedIncognitoAccess();
  } catch {
    /* not a browser that asks */
  }
  return true;
}

function incognitoNotice() {
  return h(
    'div',
    { class: 'notice', 'data-incognito': '' },
    h('p', {}, 'Incognito windows get around Study Lock. Turn on ', h('span', { class: 'strong' }, 'Allow in Incognito'), ' to close that gap.'),
    h(
      'button',
      {
        class: 'btn link',
        type: 'button',
        onclick: () => {
          ext.tabs.create({ url: 'chrome://extensions/?id=' + ext.runtime.id });
          window.close();
        },
      },
      'Open the setting',
    ),
  );
}

function pickView() {
  const custom = h('input', { type: 'number', min: S.MIN_MINUTES, max: S.MAX_MINUTES, step: 5, placeholder: '75', 'aria-label': 'Minutes' });
  const choose = (min) => {
    picked = min;
    error = '';
    render();
  };
  return h(
    'div',
    {},
    h('h1', {}, 'Start a study session'),
    h('p', { class: 'muted' }, 'Every website except your study channels closes until the timer ends.'),
    h(
      'div',
      { class: 'grid' },
      S.DURATIONS.map((min) => h('button', { class: 'btn secondary', type: 'button', 'data-minutes': min, onclick: () => choose(min) }, min % 60 === 0 ? `${min / 60} hr` : `${min} min`)),
      h('button', { class: 'btn secondary', type: 'button', onclick: () => ((customOpen = !customOpen), render()) }, 'Custom'),
    ),
    customOpen
      ? h(
          'form',
          {
            class: 'custom',
            onsubmit: (e) => {
              e.preventDefault();
              const min = Math.round(Number(custom.value));
              if (min >= S.MIN_MINUTES && min <= S.MAX_MINUTES) choose(min);
              else (error = `Pick between ${S.MIN_MINUTES} and ${S.MAX_MINUTES} minutes.`), render();
            },
          },
          custom,
          h('span', { class: 'muted' }, 'minutes'),
          h('button', { class: 'btn primary', type: 'submit' }, 'Next'),
        )
      : null,
    error ? h('p', { class: 'error' }, error) : null,
  );
}

function confirmView(min) {
  const until = S.formatClock(Date.now() + min * 60000);
  return h(
    'div',
    {},
    h('h1', {}, `Lock for ${S.formatMinutes(min)}?`),
    h('p', {}, `Until ${until}, only `, h('span', { class: 'strong' }, S.listNames(state.channels)), ' open.'),
    h('p', { class: 'muted' }, 'Every other website closes, and you can’t end the session early.'),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          'data-start': '',
          onclick: async () => {
            try {
              await S.startSession(min);
              picked = null;
            } catch (e) {
              error = e.message;
            }
            render();
          },
        },
        'Start session',
      ),
      h('button', { class: 'btn secondary', type: 'button', onclick: () => ((picked = null), render()) }, 'Back'),
    ),
    error ? h('p', { class: 'error' }, error) : null,
  );
}

function activeView(session) {
  return h(
    'div',
    {},
    h('p', { class: 'label' }, 'Study session'),
    h('div', { class: 'clock big', 'data-left': '' }, S.formatLeft(session.endsAt - Date.now())),
    h('p', {}, `Ends at ${S.formatClock(session.endsAt)}. Every website except your study channels is closed until then.`),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          class: 'btn primary',
          type: 'button',
          onclick: () => {
            ext.tabs.create({ url: 'https://www.youtube.com/' });
            window.close();
          },
        },
        'Open study home',
      ),
    ),
  );
}

function footer() {
  const locked = !!state.session;
  return h(
    'div',
    { class: 'foot' },
    h('span', {}, 'Study channels: ', S.listNames(state.channels)),
    locked
      ? h('span', {}, 'Locked')
      : h(
          'button',
          {
            class: 'btn link',
            type: 'button',
            onclick: () => {
              ext.runtime.openOptionsPage();
              window.close();
            },
          },
          'Edit',
        ),
  );
}

function tick() {
  const left = state.session ? state.session.endsAt - Date.now() : 0;
  if (left <= 0) return render();
  for (const el of document.querySelectorAll('[data-left]')) el.textContent = S.formatLeft(left);
}

async function render() {
  state = await S.load();
  clearInterval(ticker);
  ticker = null;
  const body = state.session ? activeView(state.session) : picked ? confirmView(picked) : pickView();
  app.replaceChildren(...[header(), (await incognitoAllowed()) ? null : incognitoNotice(), body, footer()].filter(Boolean));
  if (state.session) ticker = setInterval(tick, 1000);
}

S.onChange(render);
render();
