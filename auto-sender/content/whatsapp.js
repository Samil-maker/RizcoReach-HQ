/* Auto Sender on WhatsApp Web. The worker opens a chat with the message already typed (WhatsApp's own link for that);
   this presses Send, makes sure it went, and reads what they answered. It works only on chats the worker opened, and
   on nothing else you do in WhatsApp. Everything that depends on how WhatsApp's page is built is in PAGE below. */
(() => {
  if (window.__autoSender) return;
  window.__autoSender = true;

  const PAGE = {
    list: '#pane-side',
    rows: '#pane-side [role="row"], #pane-side [role="listitem"]',
    box: '#main footer [contenteditable="true"]',
    send: '[data-testid="compose-btn-send"], button[aria-label="Send"], [data-icon="send"], [data-icon="wds-ic-send-filled"]',
    messages: '#main [data-id^="true_"], #main [data-id^="false_"]', // true: sent by you
    messagesToo: '#main .message-out, #main .message-in', // the same, on versions without those ids
    words: '.selectable-text',
    dialog: '[role="dialog"], [data-animate-modal-popup="true"], [role="alertdialog"]',
    ticks: '[data-icon*="check"], [data-icon*="msg-time"], [data-icon*="status-time"]',
  };
  const SAYS = {
    notOnWhatsapp: /invalid|n[o']t on whatsapp|isn.t on whatsapp|doesn.t (have|use) whatsapp|غير صالح|ليس على/i,
    limited: /restricted|temporarily|banned|not allowed to use|limit(ed)? (the|how|reached|on)|reached (your|the) limit|can.t (start|send) (new |any )?(chats?|messages?)|too many|suspicious|violat|مقيد|حظر/i,
    elsewhere: /open in another window|use here|use whatsapp in this window/i,
    login: /scan (the|this)? ?(qr|to log)|log in(to)? (with|to whatsapp)|link(ed)? (a|with) (device|phone)|steps to log in/i,
  };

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
  /** The same words, whatever WhatsApp did to the spaces and *bold* marks. */
  const plain = (t) => String(t).replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
  const until = async (fn, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) {
      const v = fn();
      if (v) return v;
    }
    return null;
  };

  const dialogs = () => all(PAGE.dialog).map(text).filter(Boolean).join(' ');
  /** Something only you can sort out, in words, or ''. */
  function trouble() {
    const d = dialogs();
    if (SAYS.limited.test(d)) return `WhatsApp shows a warning: "${d.replace(/\s+/g, ' ').slice(0, 160)}". Sending has stopped. Leave this number to rest`;
    if (SAYS.elsewhere.test(d)) return 'WhatsApp Web is open somewhere else. In the WhatsApp window press Use here, then press Start';
    if (!document.querySelector(PAGE.list) && !document.querySelector('#main') && SAYS.login.test(text(document.body).slice(0, 3000))) return 'WhatsApp Web is logged out. Log in with your phone in the WhatsApp window, then press Start';
    return '';
  }
  const box = () => document.querySelector(PAGE.box);
  function clearBox() {
    const b = box();
    if (!b || !text(b)) return;
    b.focus();
    document.execCommand('selectAll');
    document.execCommand('delete');
  }
  /** The messages on screen, oldest first. */
  const messages = () => {
    const byId = all(PAGE.messages);
    return (byId.length ? byId : all(PAGE.messagesToo)).map((el) => ({ mine: el.dataset.id ? el.dataset.id.startsWith('true_') : el.matches('.message-out'), text: text(el.querySelector(PAGE.words)) || text(el) }));
  };

  /** The chat's messages, once they have stopped arriving. */
  async function history() {
    let last = -1;
    for (let i = 0; i < 12; i++) {
      const n = messages().length;
      if (i >= 4 && n === last) break;
      last = n;
      await sleep(500);
    }
    return messages();
  }

  async function work(job) {
    const start = plain(job.text || '').slice(0, 40);
    const opened = await until(() => {
      const stop = trouble();
      if (stop) return { stop };
      if (SAYS.notOnWhatsapp.test(dialogs())) return { none: true };
      const b = box();
      return b && (!start || plain(text(b)).startsWith(start)) ? { b } : null;
    }, 120000);
    if (!opened) return { kind: 'slow' };
    if (opened.stop) return { kind: 'stop', stop: opened.stop };
    if (opened.none) return { kind: 'nowhatsapp' };

    const before = await history();
    const lastMine = before.map((m) => m.mine).lastIndexOf(true);
    const replies = before.slice(lastMine + 1).map((m) => m.text || '(a picture, voice note or file)');
    const yours = lastMine >= 0 && !!job.last && plain(before[lastMine].text).slice(0, 40) !== plain(job.last).slice(0, 40);
    if (job.last && yours) return clearBox(), { kind: 'human' }; // the last message is one you typed
    if (job.kind === 'read') return replies.length ? { kind: 'reply', replies } : { kind: 'nothing' };
    if (job.kind === 'send' && job.key === 'first' && before.length) return clearBox(), { kind: 'talked' };
    if (job.kind === 'send' && /^follow/.test(job.key)) {
      if (lastMine < 0) return clearBox(), { kind: 'lost' };
      if (replies.length && AS.readReply(replies) !== 'auto') return clearBox(), { kind: 'reply', replies };
    }

    const stop = trouble();
    if (stop) return { kind: 'stop', stop };
    const icon = document.querySelector(PAGE.send);
    const button = icon && (icon.closest('button, [role="button"]') || icon);
    if (!button) return clearBox(), { kind: 'slow' };
    if (!(await ask({ type: 'wa:sending', no: job.no }))) return clearBox(), { kind: 'cancelled' };
    button.click();

    const mine = before.filter((m) => m.mine).length;
    const went = await until(() => {
      const ours = messages().filter((m) => m.mine);
      return ours.length > mine && plain(ours.at(-1).text).startsWith(start) && !plain(text(box())).startsWith(start);
    }, 25000);
    await sleep(3000);
    const warning = trouble();
    return went ? { kind: 'sent', warning } : warning ? { kind: 'stop', stop: warning } : { kind: 'unsure' };
  }

  /** The chat list as it is on screen: who wrote last, and what. Opens nothing. */
  const chats = () =>
    all(PAGE.rows).flatMap((row) => {
      const titles = all('span[title]', row).map((el) => el.getAttribute('title'));
      if (!titles[0]) return [];
      return [{ title: titles[0], preview: (titles[1] || text(row).split('\n').slice(2).join(' ')).slice(0, 120), theirs: !row.querySelector(PAGE.ticks) }];
    });

  let busy = false;
  chrome.runtime.onMessage.addListener((msg, _, reply) => {
    if (!msg || msg.type !== 'look') return;
    const a = document.activeElement;
    reply({ stop: trouble(), typing: !busy && document.hasFocus() && !!a && a.isContentEditable && !!text(a), chats: chats() });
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
