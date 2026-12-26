/* Auto Sender on WhatsApp Web. The worker opens a chat; this looks at it, types each of the three messages, presses
   Send and makes sure it went. It works only on chats the worker opened, and never looks at your other ones.
   Everything that depends on how WhatsApp's page is built is in PAGE and SAYS below. */
(() => {
  if (window.__autoSender) return;
  window.__autoSender = true;

  const PAGE = {
    list: '#pane-side',
    box: '#main footer [contenteditable="true"]',
    send: '[data-testid="compose-btn-send"], button[aria-label="Send"], [data-icon="send"], [data-icon="wds-ic-send-filled"]',
    messages: '#main [data-id^="true_"], #main [data-id^="false_"]', // true: sent by you
    messagesToo: '#main .message-out, #main .message-in', // the same, on versions without those ids
    words: '.selectable-text',
    dialog: '[role="dialog"], [data-animate-modal-popup="true"], [role="alertdialog"]',
  };
  const SAYS = {
    notOnWhatsapp: /invalid|n[o']t on whatsapp|isn.t on whatsapp|doesn.t (have|use) whatsapp|غير صالح|ليس على/i,
    limited: /restricted|temporarily|banned|not allowed to use|limit(ed)? (the|how|reached|on)|reached (your|the) limit|can.t (start|send) (new |any )?(chats?|messages?)|too many|suspicious|violat|مقيد|حظر/i,
    elsewhere: /open in another window|use here|use whatsapp in this window/i,
    login: /scan (the|this)? ?(qr|to log)|log in(to)? (with|to whatsapp)|link(ed)? (a|with) (device|phone)|steps to log in/i,
    ok: /^(ok|okay|حسن[اً]*|موافق)$/i,
  };
  const BETWEEN = 4000; // between two of the three messages, so they arrive in order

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
  const until = async (fn, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
      const v = fn();
      if (v) return v;
    }
    return null;
  };

  /* You go first: a click or a key of yours in this window while a chat is being messaged, and it steps back, so
     nothing can end up in a chat you just opened. Its own clicks are not "trusted" ones, so they don't count. */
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

  const dialogs = () => all(PAGE.dialog).map(text).filter(Boolean).join(' ');
  const notOnWhatsapp = () => SAYS.notOnWhatsapp.test(dialogs());
  /** Closes the "isn't on WhatsApp" message, so it isn't left on your screen. */
  async function pressOk() {
    for (const d of all(PAGE.dialog).filter((d) => SAYS.notOnWhatsapp.test(text(d)))) {
      const buttons = all('button, [role="button"]', d);
      const ok = buttons.find((b) => SAYS.ok.test(text(b))) || (buttons.length === 1 && buttons[0]);
      if (ok) ok.click();
    }
    await until(() => !notOnWhatsapp(), 3000);
  }
  /** Something only you can sort out, in words, or ''. */
  function trouble() {
    const d = dialogs();
    if (SAYS.limited.test(d)) return `WhatsApp shows a warning: "${d.replace(/\s+/g, ' ').slice(0, 160)}". Sending has stopped. Leave this number to rest`;
    if (SAYS.elsewhere.test(d)) return 'WhatsApp Web is open somewhere else. In the WhatsApp window press Use here, then press Start';
    if (!document.querySelector(PAGE.list) && !document.querySelector('#main') && SAYS.login.test(text(document.body).slice(0, 3000))) return 'WhatsApp Web is logged out. Log in with your phone in the WhatsApp window, then press Start';
    return '';
  }

  /* ------------------------------------------------------ the open chat */
  const box = () => document.querySelector(PAGE.box);
  const sendButton = () => {
    const icon = document.querySelector(PAGE.send);
    return icon && (icon.closest('button, [role="button"]') || icon);
  };
  /** The messages on screen, oldest first. */
  const messages = () => {
    const byId = all(PAGE.messages);
    return (byId.length ? byId : all(PAGE.messagesToo)).map((el) => ({ mine: el.dataset.id ? el.dataset.id.startsWith('true_') : el.matches('.message-out'), text: text(el.querySelector(PAGE.words)) || text(el) }));
  };
  const mine = () => messages().filter((m) => m.mine);

  /** The chat's messages, once they have stopped arriving. An empty chat is given longer to prove it is empty. */
  async function history() {
    let last = 0;
    for (const start = Date.now(); Date.now() - start < 7000; ) {
      await sleep(500);
      const n = messages().length;
      if (n === last && Date.now() - start > (n ? 2000 : 4500)) break;
      last = n;
    }
    return messages();
  }

  /** WhatsApp's box notices a selection a moment later, so what comes next has to wait for it. */
  async function selectBox() {
    box().focus();
    document.execCommand('selectAll');
    await sleep(300);
  }
  async function clearBox() {
    if (yours || !text(box())) return;
    await selectBox();
    document.execCommand('delete');
    await sleep(300);
  }
  const holds = (t) => !!box() && AS.key(text(box())) === AS.key(t);
  /** Puts a message in the box, the way a paste does, in place of whatever is there. True once it is there in full. */
  async function type(t) {
    const ready = () => holds(t) && !!sendButton();
    if (ready()) return true;
    if (!box()) return false;
    await selectBox();
    if (yours || !box()) return false;
    const data = new DataTransfer();
    data.setData('text/plain', t);
    box().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return !!(await until(ready, 5000));
  }

  /** Does the job and says how it ended. `safe`: Send was not pressed for the message it was at. */
  async function work(job) {
    const { no, blocks } = job;
    let { at } = job;
    const opened = await until(() => {
      const stop = trouble();
      if (stop) return { stop };
      if (notOnWhatsapp()) return { none: true };
      return box() && (!job.link || holds(blocks[at])) ? { chat: true } : null;
    }, 90000);
    if (!opened) return { kind: 'slow', safe: !job.doubt };
    if (opened.stop) return { kind: 'stop', stop: opened.stop, safe: !job.doubt };
    if (opened.none) return await pressOk(), { kind: 'nowhatsapp', safe: true };

    if (job.kind === 'send') {
      const before = await history();
      if (yours) return { kind: 'busy', safe: !job.doubt };
      const there = (t) => before.some((m) => m.mine && AS.sameStart(m.text, t));
      if (!at && !job.doubt && before.length) return await clearBox(), { kind: 'talked', safe: true };
      if (job.doubt && !there(blocks[at])) {
        if (holds(blocks[at])) await clearBox();
        return { kind: 'unsure' };
      }
      // What is in the chat already is not sent again, whatever the worker remembers.
      for (; at < blocks.length && (at || job.doubt) && there(blocks[at]); at++) await ask({ type: 'wa:out', no, at });
    }

    for (; at < blocks.length; at++) {
      const stop = trouble();
      if (stop) return { kind: 'stop', stop, safe: true };
      const typed = !yours && (await type(blocks[at]));
      if (yours) return { kind: 'busy', safe: true };
      if (!typed) return await clearBox(), { kind: 'part', safe: true };
      if (!(await ask({ type: 'wa:sending', no, at }))) return await clearBox(), { kind: 'cancelled', safe: true };
      const button = sendButton();
      if (yours) return { kind: 'busy', safe: true };
      if (!button || !holds(blocks[at])) return { kind: 'part', safe: true };
      const count = mine().length;
      button.click();

      // WhatsApp empties the box when it takes a message. The message in the chat can come later, or not be drawn at
      // all while the window is covered, so either one is proof.
      const went = await until(() => (box() && !AS.key(text(box()))) || (mine().length > count && AS.sameStart(mine().at(-1).text, blocks[at])), 30000);
      if (!went) return trouble() ? { kind: 'stop', stop: trouble() } : { kind: 'unsure' };
      await ask({ type: 'wa:out', no, at });
      await sleep(BETWEEN);
      const warning = trouble();
      if (warning) return at === blocks.length - 1 ? { kind: 'sent', warning } : { kind: 'stop', stop: warning, safe: true };
    }
    return { kind: 'sent' };
  }

  chrome.runtime.onMessage.addListener((msg, _, reply) => {
    if (!msg || msg.type !== 'look') return;
    reply({ stop: trouble(), typing: !busy && !!text(box()) && Date.now() - lastKey < 3 * 60000 }); // something you typed, not a message of ours that got stuck
  });

  (async () => {
    const job = await ask({ type: 'wa:hello' });
    if (!job || job.error) return;
    busy = true;
    let result;
    try {
      result = await work(job);
    } catch (e) {
      result = { kind: 'slow', error: String(e) };
    }
    busy = false;
    await ask({ type: 'wa:result', no: job.no, result });
  })();
})();
