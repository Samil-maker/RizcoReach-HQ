/* Auto Sender on Google's and Bing's results pages. Works only in the tab it opened for a search: your own searches are
   left alone. A captcha, "unusual traffic" or consent page is reported, and that engine is left alone until you say
   so. It never tries to get past one. */
(() => {
  if (window.__autoSenderSearch) return;
  window.__autoSenderSearch = true;
  const bing = /(^|\.)bing\.com$/.test(location.hostname);
  const ask = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, (res) => resolve(chrome.runtime.lastError ? null : res)));
  const text = (el) => ((el && (el.innerText || el.textContent)) || '').replace(/[ \t]+/g, ' ').trim();
  const page = (n) => text(document.body).slice(0, n);

  function blocked() {
    if (bing) {
      if (/\/(challenge|turing)\b/.test(location.pathname) || document.querySelector('#b_captcha, iframe[src*="captcha"], iframe[src*="challenges.cloudflare"], #turnstile-widget')) return "Bing asked if you're a robot";
      return /verify you are (a )?human|one last step|unusual traffic|too many requests/i.test(page(3000)) ? "Bing asked if you're a robot" : '';
    }
    if (/^\/sorry\//.test(location.pathname) || document.querySelector('#captcha-form, iframe[src*="recaptcha"]')) return "Google asked if you're a robot";
    if (/^consent\./.test(location.hostname) || document.querySelector('form[action*="consent"]')) return 'Google asked you to accept its cookies';
    return /unusual traffic from your computer|not a robot/i.test(page(3000)) ? "Google asked if you're a robot" : '';
  }
  /** Both engines send some links through a page of their own. This is where they lead. */
  function realUrl(a) {
    try {
      const u = new URL(a.href);
      if (/(^|\.)google\./.test(u.hostname)) return u.pathname === '/url' ? u.searchParams.get('q') || u.searchParams.get('url') || '' : '';
      if (!/(^|\.)bing\.com$/.test(u.hostname)) return u.href;
      const coded = u.searchParams.get('u') || ''; // "a1" and then the address in base64
      return coded.startsWith('a1') ? atob(coded.slice(2).replace(/-/g, '+').replace(/_/g, '/')) : '';
    } catch {
      return '';
    }
  }
  /** Every link to Instagram, with the text of the result it stands in. */
  function read() {
    const out = new Map();
    for (const a of document.querySelectorAll('a[href]')) {
      const url = realUrl(a);
      if (!/^https?:\/\/([\w-]+\.)?instagram\.com\/./.test(url)) continue;
      const box = a.closest(bing ? '.b_algo' : '.MjjYud, .g, [data-hveid]') || a.parentElement;
      const title = text(a.querySelector('h2, h3, [role="heading"]') || (box.contains(a) && box.querySelector('h2, h3, [role="heading"]')) || a);
      const had = out.get(url);
      if (!had || (!had.title && title)) out.set(url, { url, title, text: text(box).slice(0, 1500) });
    }
    return [...out.values()];
  }

  (async () => {
    if ((await ask({ type: 'search:hello' })) !== true) return;
    let results = [];
    let wall = '';
    let none = false;
    for (let i = 0; i < 24 && !wall && !results.length && !none; i++) {
      if (i) await ask({ type: 'sleep', ms: 500 });
      wall = blocked();
      results = read();
      none = !!document.querySelector('#b_results .b_no') || /did not match any documents|no results found|there are no results/i.test(page(4000));
    }
    if (results.length) {
      await ask({ type: 'sleep', ms: 400 }); // the last ones may still be coming in
      results = read();
    }
    // Neither results, nor "no results", nor a wall: what the page says goes along, so it can be seen what is wrong.
    ask({ type: 'search:results', blocked: wall, results: results.slice(0, 30), none, strange: !wall && !none && !results.length ? page(140).replace(/\s+/g, ' ') || 'an empty page' : '' });
  })();
})();
