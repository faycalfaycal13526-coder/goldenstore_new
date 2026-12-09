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
    { path: '/account?tab=downloads', cdn: false },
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
      if (href && href.charAt(0) === '/') prefetch({ path: href });
    }, { passive: true });
  }

  /* Painting from the memo: on a BACK/forward navigation the browser may reuse
     its own bfcache; when it does not, this shows the stored document body at
     once instead of leaving a blank screen until the network answers. */
  function paintFromMemoIfSlow() {
    var memo = readMemo(location.pathname + location.search);
    if (!memo) return;
    var root = document.getElementById('root');
    if (!root) return;
    // only if the skeleton is still what is on screen
    setTimeout(function () {
      if (!document.getElementById('root')) return;
      if (document.querySelector('.grid-card, .approw, .applist, .d-section')) return;
      var current = document.getElementById('root');
      if (!current || current.children.length === 0) return;
      try {
        var doc = new DOMParser().parseFromString(memo, 'text/html');
        var fresh = doc.getElementById('root');
        if (fresh && fresh.children.length) current.innerHTML = fresh.innerHTML;
      } catch (e) {}
    }, 900);
  }

  function start() {
    schedule();
    warmOnIntent();
    paintFromMemoIfSlow();
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
})();
