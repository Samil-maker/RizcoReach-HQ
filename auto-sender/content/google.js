/* Auto Sender on Google's results page. Works only in the tab it opened for a search: your own searches are left
   alone. A captcha, "unusual traffic" or consent page pauses the finding and tells you. It never tries to get past. */
(() => {
  if (window.__autoSenderGoogle) return;
  window.__autoSenderGoogle = true;
  const ask = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res)));
  const text = (el) => ((el && (el.innerText || el.textContent)) || '').replace(/[ \t]+/g, ' ').trim();

  function blocked() {
    if (/\/sorry\//.test(location.pathname) || /^consent\./.test(location.hostname)) return 'Google showed a "check you are not a robot" page';
    if (document.querySelector('#captcha-form, iframe[src*="recaptcha"], form[action*="consent"]')) return 'Google showed a captcha or consent page';
    return /unusual traffic from your computer|not a robot/i.test(text(document.body).slice(0, 3000)) ? 'Google says it sees unusual traffic' : '';
  }
  /** Google's own redirect links (/url?q=...) lead to the real page. */
  function realUrl(a) {
    const u = new URL(a.href);
    if (!/(^|\.)google\./.test(u.hostname)) return u.href;
    return u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') || '' : '';
  }
  const read = () =>
    [...document.querySelectorAll('#search a h3, #rso a h3, #main a h3')].map((h3) => {
      const a = h3.closest('a');
      const box = a.closest('.MjjYud, .g, [data-hveid]') || a.parentElement;
      return { url: realUrl(a), title: text(h3), text: text(box).slice(0, 1500) };
    });

  (async () => {
    if ((await ask({ type: 'google:hello' })) !== true) return;
    let results = [];
    let wall = '';
    for (let i = 0; i < 20 && !wall && !results.length; i++) {
      wall = blocked();
      results = read();
      if (/did not match any documents|no results found/i.test(text(document.body).slice(0, 4000))) break;
      if (!results.length) await ask({ type: 'sleep', ms: 500 });
    }
    ask({ type: 'google:results', blocked: wall, results: results.slice(0, 20) });
  })();
})();
