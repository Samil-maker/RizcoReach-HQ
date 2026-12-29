/* Insta Sender on Instagram. The worker opens a business's page; this presses Message there, makes sure the chat that
   opens is theirs, types each message, presses Send and looks if it went. It works only on the page the worker opened
   for that one message, and only from an account on your list in Settings. All it reads there is what decides if they get a
   message: how many posts they have and when the last ones were. It follows nobody, likes nothing and saves nothing.
   Everything that depends on how Instagram's page is built is in PAGE and SAYS below. */
(() => {
  if (window.__instaSender) return;
  window.__instaSender = true;

  const PAGE = {
    box: '[contenteditable="true"][role="textbox"]',
    notTheBox: /comment|search|caption|تعليق|بحث/i,
    buttons: 'button, [role="button"]',
    message: /^(message|send message|رسالة|مراسلة|إرسال رسالة)$/i, // on their page
    send: /^(send|إرسال|ارسال)$/i, // in the chat
    row: '[role="row"]', // a message in the chat
    dialog: '[role="dialog"], [role="alertdialog"], [role="alert"]',
  };
  const SAYS = {
    // in a pop up
    limited: /try again later|we limit|limit how often|restrict|action (was |has been )?blocked|temporarily|suspicious|unusual|automated|confirm (it.s|you)|too many|community (guidelines|standards)|suspended|disabled|حظر|مقيد|حاول مرة أخرى/i,
    // anywhere on the page, so only whole sentences
    limitedPage: /we suspect automated behaviou?r|we limit how often you can|your account (has been |was |is )?(temporarily )?(suspended|disabled|locked|restricted)|confirm (it.s you|you.re (a )?human)|help us confirm/i,
    gone: /sorry, this page isn.t available|(profile|page|user) (isn.t|not) (available|found)/i,
    cant: /can.t (receive your message|message this account)|not everyone can message|you can.t (message|reply)|don.t allow new message requests|can.t be messaged/i,
    failed: /failed to send|couldn.t (be )?(send|sent)|not delivered|wasn.t (sent|delivered)|message not sent|unable to send/i,
    oneOnly: /(only|just) send (one|1|a single) message|send (one|1) message (in|until|before)/i, // said before the first
    locked: /send more messages (after|once|when)|can.t send (any )?more messages/i, // said after it
    notNow: /^(not now|ليس الآن)$/i,
  };
  const CLOCK = /\d{1,2}:\d{2}/; // a chat with messages in it shows when they were sent
  const NO_BUTTON = 15000; // a page that has shown no Message button by now has none
  const NEXT_BOX = 10000; // for the box to be there again after a message. Gone: Instagram takes no more until they accept
  const BETWEEN = 4000; // between two of the three messages, so they arrive in order
  const WATCH = 7000; // after the last one: Instagram empties the box first and says a moment later that a message didn't go

  const ask = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res));
      } catch {
        resolve(null);
      }
    });
  const sleep = (ms) => ask({ type: 'sleep', ms });
  const all = (sel, root = document) => [...root.querySelectorAll(sel)];
  const text = (el) => ((el && (el.innerText || el.textContent)) || '').trim();
  const visible = (el) => el.getClientRects().length > 0;
  const until = async (fn, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
      const v = fn();
      if (v) return v;
    }
    return null;
  };

  /* You go first: a click or a key of yours in this window while someone is being messaged, and it steps back. Its own
     clicks are not "trusted" ones, so they don't count. */
  let busy = false;
  let yours = false;
  let lastKey = 0;
  for (const kind of ['pointerdown', 'keydown'])
    addEventListener(
      kind,
      (e) => {
        if (!e.isTrusted || /^(Meta|Control|Alt|Shift)$/.test(e.key || '')) return;
        if (busy) yours = true;
        if (kind === 'keydown') lastKey = Date.now();
      },
      true,
    );

  const dialogs = () => all(PAGE.dialog).filter((d) => !d.contains(box())).map(text).filter(Boolean).join(' '); // a chat can open in one: that is not a message to you
  const pageText = () => text(document.body).slice(0, 4000);
  /** What a button says: its words, or the name of its icon. */
  const label = (b) => text(b) || b.getAttribute('aria-label') || (b.querySelector('[aria-label]') || b).getAttribute('aria-label') || '';
  const button = (says, root = document) => all(PAGE.buttons, root).find((b) => visible(b) && says.test(label(b).trim()));

  /** The account that is logged in, by the link to its own page in Instagram's menu, or else by what the page itself
      was given about you. '' when it isn't shown (yet). */
  let given;
  function me() {
    const menu = all('a[href]').filter((a) => !a.closest('main, [role="main"], [role="dialog"]') && handleIn(a));
    const own = menu.find((a) => /^(profile|الملف الشخصي)$/i.test(label(a).trim())) || menu.find((a) => all('img[alt]', a).some((i) => i.alt.toLowerCase().startsWith(handleIn(a).toLowerCase() + "'s profile")));
    if (own) return handleIn(own).toLowerCase();
    if (document.readyState !== 'complete') return '';
    given ??= all('script').map((s) => s.textContent.replace(/\\/g, '').match(/"viewer":\{[^{}]*?"username":"([A-Za-z0-9._]+)"/)).find(Boolean)?.[1] || '';
    return given.toLowerCase();
  }
  /** Why this account may not send, or ''. */
  const wrongAccount = (accounts, name = me()) => (accounts.includes(name) ? '' : name ? `Instagram is logged in as @${name}, which is not one of your accounts in Settings. Nothing is sent from it. Switch accounts in the Instagram window, then press Start` : "It can't see which Instagram account is logged in, so nothing is sent. Look at the Instagram window");

  /** Something only you can sort out, in words, or ''. */
  function trouble() {
    const { pathname } = location;
    if (/^\/accounts\/login/.test(pathname) || document.querySelector('input[name="password"]')) return 'Instagram is logged out. Log in in the Instagram window, then press Start';
    if (/^\/(challenge|checkpoint|auth_platform|accounts\/(suspended|disabled))/.test(pathname)) return 'Instagram wants to check your account. Sending has stopped. Sort it out in the Instagram window and leave the account to rest';
    const d = dialogs();
    const said = SAYS.limited.test(d) ? d : (pageText().match(SAYS.limitedPage) || [''])[0];
    return said ? `Instagram shows a warning: "${said.replace(/\s+/g, ' ').slice(0, 160)}". Sending has stopped. Leave this account to rest for a few days` : '';
  }

  /* ------------------------------------------------------ the open chat */
  const box = () => all(PAGE.box).find((b) => visible(b) && !PAGE.notTheBox.test(`${b.getAttribute('aria-label')} ${b.getAttribute('aria-placeholder')}`));
  /** The Instagram name a link leads to, or ''. */
  const handleIn = (a) => ((a.getAttribute('href') || '').match(/^(?:https:\/\/www\.instagram\.com)?\/([A-Za-z0-9._]+)\/?(?:\?|$)/) || [])[1] || '';
  /** All the words in a part of the page, without what is in the box. */
  function said(root) {
    const b = box();
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) => ((b && b.contains(n)) || /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    const out = [];
    while (walk.nextNode()) out.push(walk.currentNode.data);
    for (const el of all('[aria-label]', root)) if (SAYS.failed.test(el.getAttribute('aria-label'))) out.push(el.getAttribute('aria-label'));
    return out.join(' ');
  }
  /** The part of the page with the open chat, only when it is with this business: it links to their page, or shows
      their Instagram name. Null for any other chat, and then nothing is typed. */
  function chat(handle) {
    const b = box();
    const name = new RegExp(`(^|[^\\w.])${handle.replace(/\./g, '\\.')}($|[^\\w.])`, 'i');
    const onTheirPage = location.pathname.split('/')[1].toLowerCase() === handle.toLowerCase();
    for (let el = b && b.parentElement; el && el !== document.body; el = el.parentElement) {
      const linked = all('a[href]', el).map(handleIn).filter(Boolean);
      if (linked.some((h) => h.toLowerCase() === handle.toLowerCase()) || name.test(said(el))) return el;
      if (linked.length && onTheirPage) return null; // a chat with someone else, on top of their page
    }
    return null;
  }

  const holds = (t) => !!box() && AS.key(text(box())) === AS.key(t);
  const empty = () => !!box() && !AS.key(text(box()));
  /** Instagram's box notices a selection a moment later, so what comes next has to wait for it. */
  async function selectBox() {
    box().focus();
    document.execCommand('selectAll');
    await sleep(300);
  }
  async function clearBox() {
    if (yours || !box() || !text(box())) return;
    await selectBox();
    document.execCommand('delete');
    await sleep(300);
  }
  /** Puts the message in the box, the way a paste does, in place of whatever is there. True once it is there in full. */
  async function type(t, panel) {
    const ready = () => holds(t) && !!button(PAGE.send, panel);
    if (ready()) return true;
    for (const put of ['paste', 'insert']) {
      if (yours || !box()) return false;
      await selectBox();
      if (yours || !box()) return false;
      if (put === 'paste') {
        const data = new DataTransfer();
        data.setData('text/plain', t);
        box().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      } else document.execCommand('insertText', false, t);
      if (await until(ready, 5000)) return true;
    }
    return false;
  }

  /** From their page, or Meta's own link to a chat, to the box to type in. */
  async function openChat({ handle, check }) {
    const start = Date.now();
    let pressed = false;
    let ready = 0;
    return until(() => {
      const stop = trouble();
      if (stop) return { stop };
      if (yours) return { yours };
      if (/notification/i.test(dialogs())) {
        const no = button(SAYS.notNow);
        if (no) no.click();
      }
      if (SAYS.cant.test(dialogs()) || SAYS.gone.test(pageText())) return { closed: true };
      const panel = chat(handle);
      if (panel) return { panel };
      if (!pressed && location.pathname.replace(/\//g, '').toLowerCase() === handle.toLowerCase()) {
        const b = button(PAGE.message);
        if (b && check) {
          const alts = all('main img[alt], [role="main"] img[alt]').map((i) => i.alt);
          ready ||= Date.now();
          if (!AS.showsDates(alts) && Date.now() - ready < 5000) return null; // the pictures come in after the rest
          if (!AS.isActive({ posts: AS.postsIn(pageText()), alts }, check)) return { quiet: true };
        }
        if (b) (pressed = true), b.click();
        else if (Date.now() - start > NO_BUTTON) return { none: true };
      }
      return null;
    }, 45000);
  }

  /** Does the job and says how it ended. `safe`: Send was not pressed for the message it was at. */
  async function work(job) {
    const safe = !job.doubt;
    let { blocks, at } = job;
    await until(() => me() || trouble() || yours, job.sure ? 5000 : 20000);
    const wrong = !trouble() && !yours && (me() || !job.sure) && wrongAccount(job.accounts); // sure: the worker has just seen who it is
    if (wrong) return { kind: 'stop', stop: wrong, safe };
    const opened = (await openChat(job)) || { none: true };
    if (opened.stop) return { kind: 'stop', stop: opened.stop, safe };
    if (opened.yours) return { kind: 'busy', safe };
    if (opened.closed) return { kind: job.doubt ? 'unsure' : at ? 'half' : 'closed', safe };
    if (opened.quiet) return { kind: 'quiet', safe };
    if (opened.none) return { kind: 'part', safe };
    const { panel } = opened;

    // What was said before, once it has stopped coming in. An empty chat is given longer to prove it is empty.
    const old = () => all(PAGE.row, panel).some((r) => text(r) && !all('a[href], button, [role="button"]', r).some((x) => /view profile|عرض الملف/i.test(text(x)))) || CLOCK.test(said(panel));
    await until(() => yours || SAYS.cant.test(said(panel)) || old(), 6000);
    await sleep(1000);
    if (yours) return { kind: 'busy', safe };
    if (job.doubt) {
      if (!AS.has(said(panel), blocks[at]) || SAYS.failed.test(said(panel))) {
        if (holds(blocks[at])) await clearBox();
        return { kind: 'unsure' };
      }
      await ask({ type: 'ig:out', no: job.no, at });
      at++;
    } else if (!at) {
      if (SAYS.cant.test(said(panel))) return { kind: 'closed', safe: true };
      if (old()) return { kind: 'talked', safe: true };
      if (blocks.length > 1 && SAYS.oneOnly.test(said(panel)) && (await ask({ type: 'ig:join', no: job.no }))) blocks = [AS.joined(blocks)];
    }

    for (; at < blocks.length; at++) {
      const now = blocks[at];
      if (at && !(await until(() => yours || box(), NEXT_BOX))) return { kind: 'locked', safe: true };
      const typed = !yours && (await type(now, panel));
      if (yours) return { kind: 'busy', safe: true };
      if (!typed) return await clearBox(), { kind: at && !box() ? 'locked' : 'part', safe: true };
      const stop = trouble();
      if (stop) return await clearBox(), { kind: 'stop', stop, safe: true };
      if (!(await ask({ type: 'ig:sending', no: job.no, at }))) return await clearBox(), { kind: 'cancelled', safe: true };
      const send = button(PAGE.send, panel);
      if (yours) return { kind: 'busy', safe: true };
      if (!send || !panel.isConnected || !panel.contains(box()) || !holds(now)) return { kind: 'part', safe: true };
      send.click();

      const bad = () => {
        const seen = `${said(panel)} ${dialogs()}`;
        if (trouble()) return { kind: 'stop', stop: trouble() };
        if (SAYS.cant.test(seen)) return { kind: at ? 'locked' : 'closed', safe: true };
        return SAYS.failed.test(seen) ? { kind: at ? 'locked' : 'failed', safe: true } : null;
      };
      const went = await until(() => bad() || ((empty() || (!box() && panel.isConnected) || AS.has(said(panel), now)) && { kind: 'sent' }), 30000);
      if (!went) return { kind: 'unsure' };
      const after = went.kind === 'sent' ? await until(bad, at < blocks.length - 1 ? BETWEEN : WATCH) : went;
      if (after) return after;
      await ask({ type: 'ig:out', no: job.no, at });
      if (at < blocks.length - 1 && SAYS.locked.test(said(panel))) return { kind: 'locked', safe: true };
    }
    return { kind: 'sent' };
  }

  chrome.runtime.onMessage.addListener((msg, _, reply) => {
    if (!msg || msg.type !== 'look') return;
    reply({ stop: trouble(), me: me(), typing: !busy && !!box() && !!text(box()) && Date.now() - lastKey < 3 * 60000 }); // something you typed, not a message of ours that got stuck
  });

  (async () => {
    const job = await ask({ type: 'ig:hello' });
    if (!job || job.error) return;
    busy = true;
    let result;
    try {
      result = await work(job);
    } catch (e) {
      result = { kind: 'slow', error: String(e) };
    }
    busy = false;
    await ask({ type: 'ig:result', no: job.no, result });
  })();
})();
