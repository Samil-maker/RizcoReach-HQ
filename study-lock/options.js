// Study Lock settings: the study channels. Locked while a study session runs.
const S = globalThis.StudyLock;
const { h } = S;
const app = document.getElementById('app');

let state = { channels: [], session: null };
let error = '';
let draft = { link: '', name: '' };

async function save(channels) {
  try {
    await S.saveChannels(channels);
    error = '';
    return true;
  } catch (e) {
    error = e.message;
    render();
    return false;
  }
}

function channelRow(c, i, locked) {
  return h(
    'div',
    { class: 'item' },
    h('div', {}, h('div', { class: 'name' }, S.channelLabel(c)), h('div', { class: 'handle' }, c.handle ? '@' + S.normHandle(c.handle) : c.id)),
    h(
      'button',
      {
        class: 'btn secondary',
        type: 'button',
        disabled: locked,
        'aria-label': `Remove ${S.channelLabel(c)}`,
        onclick: () => save(state.channels.filter((_, j) => j !== i)),
      },
      'Remove',
    ),
  );
}

function addForm(locked) {
  const link = h('input', { type: 'text', name: 'link', placeholder: 'youtube.com/@channelname', value: draft.link, disabled: locked, autocomplete: 'off', spellcheck: 'false' });
  const name = h('input', { type: 'text', name: 'name', placeholder: 'Shown on your study home', value: draft.name, disabled: locked, autocomplete: 'off' });
  link.addEventListener('input', () => (draft.link = link.value));
  name.addEventListener('input', () => (draft.name = name.value));
  return h(
    'form',
    {
      onsubmit: async (e) => {
        e.preventDefault();
        const found = S.parseChannelInput(link.value);
        if (!found) {
          error = 'That doesn’t look like a YouTube channel. Open the channel on YouTube and copy the address, like youtube.com/@rajataroraofficial.';
          return render();
        }
        if (state.channels.some((c) => S.sameChannel(c, found))) {
          error = 'That channel is already on your list.';
          return render();
        }
        const entry = { name: name.value.trim() || (found.handle ? '@' + found.handle : found.id), ...found };
        if (await save([...state.channels, entry])) draft = { link: '', name: '' };
      },
    },
    h('label', {}, 'Channel link or @handle', link, h('span', { class: 'hint' }, 'Open the channel on YouTube and copy the address from the address bar.')),
    h('label', {}, 'Name (optional)', name),
    h('button', { class: 'btn primary', type: 'submit', disabled: locked }, 'Add channel'),
    error ? h('p', { class: 'error', role: 'alert' }, error) : null,
  );
}

async function render() {
  state = await S.load();
  const locked = !!state.session;
  const parts = [
    h('div', { class: 'mark' }, S.lockIcon(16), 'Study Lock'),
    h('h1', {}, 'Study channels'),
    h('p', {}, 'Videos, playlists and channel pages from these channels open on YouTube. The rest of YouTube stays closed all the time.'),
    h('p', { class: 'muted' }, 'During a study session every other website closes too, and this list is locked.'),
    locked ? h('p', { class: 'notice', 'data-locked': '' }, `Locked until ${S.formatClock(state.session.endsAt)}. You can change your channels after the study session.`) : null,
    h('div', { class: 'list' }, state.channels.length ? state.channels.map((c, i) => channelRow(c, i, locked)) : h('div', { class: 'empty' }, 'No study channels. All of YouTube is closed.')),
    h('h2', {}, 'Add a channel'),
    addForm(locked),
  ];
  app.replaceChildren(...parts.filter(Boolean));
}

S.onChange(render);
render();
// Unlock the page by itself when the session ends while it's open.
setInterval(() => state.session && !S.isActive(state.session) && render(), 1000);
