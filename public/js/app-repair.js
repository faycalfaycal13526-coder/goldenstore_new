/* ── The installed app's API host does not exist ─────────────────────────────
 * Owner, after every fix: «مزال المشكل». The website was never the problem.
 *
 * The APK the site hands out (1.18) carries `"apiBase":
 * "https://api.goldenstore.online"` — a hostname with NO record in DNS (checked:
 * curl exits 000 instantly, while the Worker and the site both answer in under a
 * second). Inside the WebView, `apiBaseUrl()` returns that host for the native
 * shell, so EVERY fetch the store makes — settings, the catalogue, a download
 * link — fails before a single byte leaves the phone. The page then stays on its
 * skeleton, and on a weak line that is indistinguishable from a white screen.
 *
 * The file inside an installed APK cannot be edited, so this stylesheet is not a
 * stylesheet: it is the smallest possible repair, loaded by every page BEFORE
 * store.js, that puts the app back on a host that answers. It only touches the
 * native shell, never the website, and it does nothing at all when the addresses
 * in place already work.
 */
(function () {
  'use strict';
  try {
    var host = String(location.hostname || '');
    var proto = String(location.protocol || '');
    var nativeShell = host === 'localhost' || proto === 'capacitor:' || proto === 'file:'
      || !!(window.GSAndroid || (window.Capacitor && (window.Capacitor.isNative === true
           || (typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()))));
    if (!nativeShell) return;

    /* The two addresses that actually answer, in order of preference. */
    var LIVE = 'https://goldenstore.online';
    var WORKER = 'https://goldenstore-api.faycalfaycal13526.workers.dev';
    /* A host is "dead" when it is not one of the two above. Anything else — an old
     * api.goldenstore.online, a retired vercel.app deployment — is replaced. */
    var DEAD = /(^|\.)api\.goldenstore\.online$|vercel\.app$|:100::$/i;
    /* When the app falls back to its bundled copy of the site (the WebView is on
     * localhost/file:), a RELATIVE /api/… call resolves to the phone itself and is
     * refused — that is what the old bundle does. Inside the shell only, those go
     * to the live host as well. */
    var LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/i;

    window.__gsAppRepair = { live: LIVE, worker: WORKER, applied: [] };

    function isDead(u) {
      try { return DEAD.test(new URL(u, location.href).hostname); } catch (e) { return false; }
    }

    /* 1. The shell's own configuration — this is the one store.js reads. */
    try {
      if (window.Capacitor) {
        if (typeof window.Capacitor.getConfig === 'function') {
          var cfg = window.Capacitor.getConfig() || {};
          if (!cfg.apiBase || isDead(cfg.apiBase)) {
            cfg.apiBase = LIVE;
            window.__gsAppRepair.applied.push('apiBase');
          }
        }
        if (window.Capacitor.config && (!window.Capacitor.config.apiBase || isDead(window.Capacitor.config.apiBase))) {
          try { window.Capacitor.config.apiBase = LIVE; window.__gsAppRepair.applied.push('config.apiBase'); } catch (e) {}
        }
      }
    } catch (e) {}

    /* 2. Every fetch and XHR the page makes: a dead host is swapped for a live one
     *    at the moment of the call, so no module has to be rewritten. */
    try {
      var origFetch = window.fetch;
      if (origFetch && !origFetch.__gsPatched) {
        var patched = function (input, init) {
          try {
            if (typeof input === 'string' && /^\/(?!\/)/.test(input) && LOCAL_HOST.test(location.hostname)) {
              input = LIVE + input;
              window.__gsAppRepair.applied.push('fetch-relative');
            } else if (typeof input === 'string' && /^https?:\/\//i.test(input) && isDead(input)) {
              input = input.replace(/^https?:\/\/[^/]+/i, LIVE);
              window.__gsAppRepair.applied.push('fetch');
            } else if (input && input.url && isDead(input.url)) {
              input = new Request(input.url.replace(/^https?:\/\/[^/]+/i, LIVE), input);
              window.__gsAppRepair.applied.push('fetch');
            }
          } catch (e) {}
          return origFetch.call(this, input, init);
        };
        patched.__gsPatched = true;
        window.fetch = patched;
      }
    } catch (e) {}

    try {
      var origOpen = XMLHttpRequest.prototype.open;
      if (origOpen && !origOpen.__gsPatched) {
        var openPatched = function (method, url) {
          var args = Array.prototype.slice.call(arguments);
          try {
            if (typeof url === 'string' && /^https?:\/\//i.test(url) && isDead(url)) {
              args[1] = url.replace(/^https?:\/\/[^/]+/i, LIVE);
              window.__gsAppRepair.applied.push('xhr');
            }
          } catch (e) {}
          return origOpen.apply(this, args);
        };
        openPatched.__gsPatched = true;
        XMLHttpRequest.prototype.open = openPatched;
      }
    } catch (e) {}
  } catch (e) {}

})();

/* Runs on every page (inside the app AND on the website): the heavy third-party
   scripts are placeholders now and are fetched only after the first screen. */
(function () {
  /* The heavy third-party scripts are placeholders now (`data-src`, no fetch by
   * the parser). They are fetched only after the first screen is up, and the
   * store itself is never held back by them. */
  (function loadLate() {
    var run = function () {
      var nodes = document.querySelectorAll('script[data-gs-late][data-src]');
      for (var i = 0; i < nodes.length; i++) {
        (function (node) {
          if (node.getAttribute('data-src-loaded')) return;
          node.setAttribute('data-src-loaded', '1');
          var s = document.createElement('script');
          s.src = node.getAttribute('data-src');
          s.async = false;
          s.onload = function () {
            document.dispatchEvent(new CustomEvent('gs:firebase-ready', { detail: { src: s.src } }));
          };
          document.head.appendChild(s);
        })(nodes[i]);
      }
    };
    window.__gsLoadFirebase = run;
    if (document.readyState === 'complete') setTimeout(run, 1500);
    else window.addEventListener('load', function () { setTimeout(run, 1500); });
  })();
})();
