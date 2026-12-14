// Unit tests for the shared rules: node --test study-lock/test/
import test from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for the extension's storage, so load / startSession / saveChannels run outside a browser.
const store = {};
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]])),
      set: async (obj) => Object.assign(store, obj),
    },
    onChanged: { addListener() {} },
  },
};
await import('../shared.js');
const S = globalThis.StudyLock;

test('default channels are Rajat Arora and PW Commerce Wallah Class 12', () => {
  assert.deepEqual(
    S.DEFAULT_CHANNELS.map((c) => c.handle),
    ['rajataroraofficial', 'pwcommercewallahclass12'],
  );
});

test('classify: each kind of YouTube page', () => {
  const c = (path) => S.classify('https://www.youtube.com' + path);
  assert.deepEqual(c('/'), { kind: 'home' });
  assert.deepEqual(c('/watch?v=abc123XYZ_-&list=PL1&t=30'), { kind: 'video', videoId: 'abc123XYZ_-' });
  assert.deepEqual(c('/watch'), { kind: 'closed' });
  assert.deepEqual(c('/shorts/abc123XYZ_-'), { kind: 'redirect', to: '/watch?v=abc123XYZ_-' });
  assert.deepEqual(c('/live/abc123XYZ_-'), { kind: 'redirect', to: '/watch?v=abc123XYZ_-' });
  assert.deepEqual(c('/embed/abc123XYZ_-'), { kind: 'redirect', to: '/watch?v=abc123XYZ_-' });
  assert.deepEqual(c('/@RajatAroraOfficial/videos'), { kind: 'channel', owner: { handle: 'rajataroraofficial' } });
  assert.deepEqual(c('/channel/UC1234567890abcdefghij/videos'), { kind: 'channel', owner: { id: 'UC1234567890abcdefghij' } });
  assert.deepEqual(c('/playlist?list=PLxyz'), { kind: 'playlist', listId: 'PLxyz' });
  assert.deepEqual(c('/results?search_query=partnership+accounts'), { kind: 'search', query: 'partnership accounts' });
  for (const closed of ['/feed/subscriptions', '/feed/trending', '/gaming', '/c/someone', '/user/someone', '/hashtag/study', '/shorts']) {
    assert.equal(c(closed).kind, 'closed', closed);
  }
});

test('channelFromUrl reads handles and channel IDs', () => {
  assert.deepEqual(S.channelFromUrl('https://www.youtube.com/@PWCommerceWallahClass12'), { handle: 'pwcommercewallahclass12' });
  assert.deepEqual(S.channelFromUrl('/@rajataroraofficial/videos'), { handle: 'rajataroraofficial' });
  assert.deepEqual(S.channelFromUrl('https://www.youtube.com/channel/UC1234567890abcdefghij'), { id: 'UC1234567890abcdefghij' });
  assert.equal(S.channelFromUrl('https://www.youtube.com/user/oldname'), null);
  assert.equal(S.channelFromUrl(''), null);
});

test('parseChannelInput accepts links, handles and IDs, and nothing else', () => {
  assert.deepEqual(S.parseChannelInput('https://www.youtube.com/@CommerceWallahbyPW'), { handle: 'commercewallahbypw' });
  assert.deepEqual(S.parseChannelInput('youtube.com/@rajataroraofficial/videos'), { handle: 'rajataroraofficial' });
  assert.deepEqual(S.parseChannelInput('m.youtube.com/@x'), { handle: 'x' });
  assert.deepEqual(S.parseChannelInput('  @SomeTeacher '), { handle: 'someteacher' });
  assert.deepEqual(S.parseChannelInput('UC1234567890abcdefghijkl'), { id: 'UC1234567890abcdefghijkl' });
  for (const bad of ['', 'rajat arora', 'https://example.com/@x', 'https://www.youtube.com/watch?v=abc', 'notaurl/@x']) {
    assert.equal(S.parseChannelInput(bad), null, bad);
  }
});

test('isAllowedChannel matches by handle (any case) or channel ID, never by name alone', () => {
  const list = [{ name: 'Rajat Arora', handle: 'rajataroraofficial' }, { name: 'X', id: 'UC1234567890abcdefghij' }];
  assert.ok(S.isAllowedChannel({ handle: 'RajatAroraOfficial' }, list));
  assert.ok(S.isAllowedChannel({ id: 'UC1234567890abcdefghij' }, list));
  assert.ok(!S.isAllowedChannel({ handle: 'rajatarora' }, list));
  assert.ok(!S.isAllowedChannel({ handle: 'fake', name: 'Rajat Arora' }, list));
  assert.ok(!S.isAllowedChannel(null, list));
  assert.ok(!S.isAllowedChannel({ handle: 'rajataroraofficial' }, []));
});

test('formatting', () => {
  assert.equal(S.formatLeft(5025000), '1:23:45');
  assert.equal(S.formatLeft(125000), '2:05');
  assert.equal(S.formatLeft(-5), '0:00');
  assert.equal(S.formatMinutes(45), '45 minutes');
  assert.equal(S.formatMinutes(60), '1 hour');
  assert.equal(S.formatMinutes(90), '1 hour 30 min');
  assert.equal(S.formatMinutes(120), '2 hours');
  assert.equal(S.listNames([{ name: 'A' }]), 'A');
  assert.equal(S.listNames([{ name: 'A' }, { name: 'B' }, { handle: 'c' }]), 'A, B and @c');
  assert.equal(S.channelPath({ handle: 'rajataroraofficial' }, 'videos'), '/@rajataroraofficial/videos');
  assert.equal(S.channelPath({ id: 'UC1234567890abcdefghij' }), '/channel/UC1234567890abcdefghij');
});

test('a session runs for the chosen minutes, can’t be restarted, and locks the channel list', async () => {
  const now = Date.now();
  await assert.rejects(S.startSession(2), /between/);
  await assert.rejects(S.startSession(9999), /between/);
  const session = await S.startSession(90, now);
  assert.equal(session.endsAt - now, 90 * 60000);
  assert.ok(S.isActive(session));
  assert.ok(!S.isActive(session, session.endsAt));
  await assert.rejects(S.startSession(30), /already running/);
  await assert.rejects(S.saveChannels([]), /locked/);
  assert.deepEqual((await S.load()).session, session);

  store.session = { ...session, endsAt: Date.now() - 1 }; // time's up
  assert.equal((await S.load()).session, null);
  await S.saveChannels([{ name: 'Only one', handle: 'one' }]);
  assert.deepEqual((await S.load()).channels, [{ name: 'Only one', handle: 'one' }]);
});
