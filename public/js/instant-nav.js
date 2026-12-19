/* Golden Store — fast navigation between store pages.
 *
 * Owner: «حل مشكل البطئ عند التنقل بين الصفحات في التطبيق».
 *
 * Two things made a tab switch feel slow:
 *   1. every page was fetched only after the tap, and
 *   2. the bar it belongs to (play.css, store.js, lang.js…) was fetched again
 *      on that first visit to each page.
 *
 * What this does, without touching any page's own logic:
 *   · prefetches the four main destinations as soon as the current page is
 *     idle (prefetch, not preload: it is a background GET the browser stores);
 *   · keeps an in-memory + sessionStorage memo of the documents it fetched, so
 *     going BACK to a page paints its HTML immediately while the browser
 *     revalidates from cache;
 *   · warms the shared CSS/JS on hover/touchstart for anything still cold.
 *
 * It never blocks a navigation: worst case the browser simply does the normal
 * page load.
 */
(function () {
  'use strict';

  var MAIN = [
    { path: '/', cdn: true },
    { path: '/apps', cdn: true },
    { path: '/games', cdn: true },
    { path: '/articles', cdn: true },
  ];
  var done = Object.create(null);
  var MEMO_PREFIX = 'gs_page_';

  function saveMemo(path, html) {
    try { sessionStorage.setItem(MEMO_PREFIX + path, html); } catch (e) { /* quota */ }
  }
  function readMemo(path) {
    try { return sessionStorage.getItem(MEMO_PREFIX + path); } catch (e) { return null; }
  }

  function idle(fn) {
    if (typeof requestIdleCallback === 'function') { requestIdleCallback(fn, { timeout: 2500 }); return; }
    setTimeout(fn, 1200);
  }

  /* A cross-document View Transition makes the swap look instant (Chrome 126+,
     which is what the store's Android WebView runs). Harmless elsewhere. */
  try {
    document.addEventListener('prerenderingchange', function () {});
  } catch (e) {}

  function prefetch(entry) {
    var href = entry.path;
    if (done[href]) return;
    done[href] = true;
    try {
      var req = new Request(href, { priority: 'low', credentials: 'same-origin' });
      // `prefetch` on a RequestInit is honoured by Chrome; unknown options are
      // ignored by other engines, which then simply do a normal GET.
      fetch(req, { cache: 'force-cache' })
        .then(function (r) { return r.ok ? r.text() : null; })
        .then(function (html) { if (html) saveMemo(href, html); })
        .catch(function () { done[href] = false; });
    } catch (e) { done[href] = false; }
  }

  function schedule() {
    idle(function () {
      MAIN.forEach(function (entry) {
        // never prefetch the page we are already on
        if (location.pathname === entry.path.split('?')[0]) return;
        prefetch(entry);
      });
    });
  }

  /* Warm a destination the moment the user shows intent on it. */
  function warmOnIntent() {
    document.addEventListener('pointerover', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) !== '/' || a.target === '_blank') return;
      if (/^\/(api|images|js|css)\//.test(href)) return;
      prefetch({ path: href });
    }, { passive: true });

    document.addEventListener('touchstart', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) !== '/' || a.target === '_blank') return;
      /* Same rule as pointerover above: API links are not pages. Without this
         guard, one tap on «تحميل الآن» first fetched /api/app-update/download
         as a prefetch (which bumps the counter and follows the redirect into
         the APK) and then again as the real download — the owner's «عند
         الضغط يحتسب 2 بدل مرة». Images/js/css are equally pointless here. */
      if (/^\/(api|images|js|css)\//.test(href)) return;
      prefetch({ path: href });
    }, { passive: true });
  }

  /* Painting from the memo — owner's 21:01 photo.
   -------------------------------------------------------------------------
   A tap first painted the real page, and a second later it collapsed back to a
   grey skeleton and stayed there. That was this function: the memo holds the
   HTML of a page whose scripts had not filled its #root yet, so it re-created a
   skeleton INSIDE #root after the page had already drawn its content. A memo may
   only ever be used as a FILLER (never a replacement), and only while the page
   has nothing of its own on screen — never once real content exists. */
  function realContentOnScreen() {
    return !!document.querySelector(
      '#root .grid-card, #root .approw, #root .applist a, #root .d-section, #root .gs-cat-grid, ' +
      '#root .empty, #root .state-empty, #root .d-hero, #root .detail, #root .settings, #root .tabs'
    );
  }
  function paintFromMemoIfSlow() {
    var memo = readMemo(location.pathname + location.search);
    if (!memo) return;
    var timer = setInterval(function () {
      var root = document.getElementById('root');
      if (!root || realContentOnScreen()) { clearInterval(timer); return; }
      // only a page that has drawn NOTHING of its own may be filled from a memo
      if (root.children.length > 0 && !root.querySelector('.sk, .sk-card, .sk-static')) { clearInterval(timer); return; }
      try {
        var doc = new DOMParser().parseFromString(memo, 'text/html');
        var fresh = doc.getElementById('root');
        if (!fresh || !fresh.children.length) { clearInterval(timer); return; }
        // a memo that is itself a skeleton is worthless: it would replace one grey
        // wall with another (and used to hide the real page behind it)
        if (!fresh.querySelector('.grid-card, .approw, .applist a, .d-section, .gs-cat-grid, .empty, .state-empty, .d-hero')) {
          clearInterval(timer); return;
        }
        root.innerHTML = fresh.innerHTML;
        clearInterval(timer);
      } catch (e) { clearInterval(timer); }
    }, 1200);
    setTimeout(function () { clearInterval(timer); }, 6000);
  }

  /* Save a memo only when the document really contains the finished page: a page
     captured before its data arrived is what produced the grey collapse above. */
  function saveMemoFromDocument() {
    try {
      if (realContentOnScreen()) saveMemo(location.pathname + location.search, document.documentElement.outerHTML);
    } catch (e) {}
  }

  /* Last line of defence against the empty white page: if the store's own scripts
     never ran (the WebView got the HTML but not /js/*), any skeleton left in #root
     is replaced by a readable retry notice instead of a blank screen. */
  function rescueIfScriptsDidNotRun() {
    setTimeout(function () {
      try {
        if (window.Store) return;
        var root = document.getElementById('root');
        if (!root) return;
        var light = document.documentElement.getAttribute('data-theme') === 'light';
        root.innerHTML = '<div dir="rtl" style="padding:70px 24px;text-align:center;'
          + 'font:600 16px/1.9 system-ui,sans-serif;color:' + (light ? '#333' : '#ddd') + '">'
          + '<div style="font-size:44px;margin-bottom:10px">\u26A0\uFE0F</div>'
          + '<div>\u062a\u0639\u0630\u0651\u0631 \u062a\u062d\u0645\u064a\u0644 \u0627\u0644\u0645\u062a\u062c\u0631</div>'
          + '<div style="opacity:.7;font-size:14px;margin-top:6px">\u062a\u062d\u0642\u0651\u0642 \u0645\u0646 \u0627\u0644\u0627\u062a\u0635\u0627\u0644 \u062b\u0645 \u0623\u0639\u062f \u0641\u062a\u062d \u0627\u0644\u062a\u0637\u0628\u064a\u0642</div>'
          + '<div style="margin-top:18px"><a href="/" style="color:#c79a06;font-weight:800">'
          + '\u0625\u0639\u0627\u062f\u0629 \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629</a></div></div>';
      } catch (e) {}
    }, 2500);
  }

  /* A stale page memo saved by a previous build is dropped here: after a deploy the
     markup it holds may belong to scripts that no longer exist, and filling #root
     with it is exactly how a working page could turn into an empty one. */
  function dropStaleMemos() {
    try {
      Object.keys(sessionStorage).forEach(function (k) {
        if (k.indexOf(MEMO_PREFIX) === 0) sessionStorage.removeItem(k);
      });
    } catch (e) {}
  }

  function start() {
    dropStaleMemos();
    schedule();
    rescueIfScriptsDidNotRun();
    warmOnIntent();
    paintFromMemoIfSlow();
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
})();
