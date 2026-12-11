// Golden Store — Web Push (FCM) registration for the browser storefront.
//
// - Skipped inside the Capacitor/Android app: the native app registers its
//   own FCM device token and receives pushes via the native plugin, so
//   registering a web token there would conflict with Capacitor Push
//   Notifications and cause duplicate notifications.
// - Runs only after the user has signed in (bound to window.GAuth.onAuthChange).
// - Uses the Firebase compat SDK v10.12.2 loaded from CDN in the HTML pages
//   (firebase-app-compat.js + firebase-auth-compat.js + firebase-messaging-compat.js).

(function () {
  'use strict';

  var VAPID_KEY =
    'BNh23c8K3bApuo1UR8J5PuZg08pdmxoJwNMk0-Vet6qkmYEf4DRB3zOiF2VblHMYOEhvoCVGMcAVPk4pb-8G9ZQ';
  var SW_URL = '/firebase-messaging-sw.js';
  var LOGO_URL = '/images/logo.webp';

  var _attemptedUid = null;   // uid we already ran registration for (per page)
  var _foregroundHooked = false; // onMessage listener is attached only once
  var _lastToken = null;      // old FCM token, unregistered when it rotates

  // A stable id for THIS physical device / browser profile. The server keeps
  // exactly ONE active token per installation, so FCM token rotation no longer
  // leaves three stale rows that each receive their own notification.
  function gsInstallationId() {
    try {
      var v = localStorage.getItem('gs_device_id');
      if (v) return v;
      v = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
      localStorage.setItem('gs_device_id', v);
      return v;
    } catch (e) { return ''; }
  }

  // Client-side display dedupe: a foreground tab and the service worker can
  // both observe the same FCM message. Only ONE of them may display it.
  var SHOWN_KEY = 'gs_notif_shown_v1';
  function shownIds() {
    try {
      var raw = JSON.parse(localStorage.getItem(SHOWN_KEY) || '{}');
      var cutoff = Date.now() - 24 * 3600 * 1000;
      var out = {};
      Object.keys(raw || {}).forEach(function (k) { if (raw[k] > cutoff) out[k] = raw[k]; });
      return out;
    } catch (e) { return {}; }
  }
  function claimShown(id) {
    if (!id) return true;                 // unknown id: let `tag` handle it
    try {
      var ids = shownIds();
      if (ids[id]) return false;          // already displayed → skip
      ids[id] = Date.now();
      localStorage.setItem(SHOWN_KEY, JSON.stringify(ids));
      return true;
    } catch (e) { return true; }
  }
  function reportReceipt(id, event) {
    if (!id) return;
    try {
      fetch('/api/notifications/receipt', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notification_id: id, channel: 'web', event: event }),
        keepalive: true,
      }).catch(function () {});
    } catch (e) {}
  }
  if (typeof window !== 'undefined') {
    window.GSNotify = window.GSNotify || {};
    window.GSNotify.installationId = gsInstallationId;
    window.GSNotify.claimShown = claimShown;
    window.GSNotify.report = reportReceipt;
  }

  // ---------- runtime detection ----------

  // True inside the Capacitor Android app (native bridge, Capacitor global on
  // a native platform, or the GoldenStoreApp user agent).
  function isCapacitorApp() {
    try {
      if (typeof window.GSAndroid !== 'undefined') return true;
      if (window.Capacitor) {
        if (typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return true;
        if (typeof window.Capacitor.getPlatform === 'function' && window.Capacitor.getPlatform() !== 'web') return true;
      }
    } catch (e) {}
    return /GoldenStoreApp/i.test(navigator.userAgent || '');
  }

  function isBrowserWithPushSupport() {
    return (
      'serviceWorker' in navigator &&
      'Notification' in window &&
      typeof window.firebase !== 'undefined' &&
      typeof window.firebase.messaging === 'function'
    );
  }

  // ---------- permission ----------

  function ensureNotificationPermission() {
    if (!('Notification' in window)) return Promise.resolve('unsupported');
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    if (Notification.permission === 'denied') return Promise.resolve('denied');
    try {
      var p = Notification.requestPermission();
      // Older browsers (Safari < 16) return undefined instead of a promise.
      if (p && typeof p.then === 'function') return p;
    } catch (e) {
      // Safari rejects requestPermission() when called without a user gesture.
    }
    return Promise.resolve(Notification.permission || 'default');
  }

  // Browsers (notably Safari) refuse to prompt outside a user gesture. Retry
  // the whole flow on the first click/tap/keypress instead of giving up.
  function retryOnUserGesture(fn) {
    var events = ['click', 'touchend', 'keydown'];
    function handler() {
      events.forEach(function (ev) {
        window.removeEventListener(ev, handler, true);
      });
      fn();
    }
    events.forEach(function (ev) {
      window.addEventListener(ev, handler, { capture: true, passive: true });
    });
  }

  // ---------- permission persistence (Android 13+ / browser) ----------
  // The backend must target opted-in users ONLY. Notification.permission is a
  // device-local fact, so we mirror it into D1 on every page load and on every
  // change. Without this, a user who revokes POST_NOTIFICATIONS still has a
  // stored token and would keep being counted as eligible.
  async function syncPermissionState(permission, enabled) {
    try {
      if (!window.GAuth || typeof window.GAuth.getIdToken !== 'function') return;
      var idToken = await window.GAuth.getIdToken();
      if (!idToken) return;
      await fetch('/api/notifications/preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + idToken },
        body: JSON.stringify({
          permission: permission,
          notifications_enabled: enabled,
          platform: 'web',   // never let a browser tab disable the Android device
        }),
        credentials: 'same-origin',
      });
    } catch (e) {
      console.warn('[notifications] permission sync failed:', (e && e.message) || e);
    }
  }

  function currentPermission() {
    try { return Notification.permission || 'default'; } catch (e) { return 'default'; }
  }

  // Chrome/Android exposes a `change` event on the Notifications permission.
  function watchPermissionChanges() {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return;
      navigator.permissions.query({ name: 'notifications' }).then(function (status) {
        if (!status || typeof status.addEventListener !== 'function') return;
        status.addEventListener('change', function () {
          var p = currentPermission();
          syncPermissionState(p, p === 'granted', 'web');
          if (p === 'denied') _attemptedUid = null;
        });
      }).catch(function () {});
    } catch (e) {}
  }

  // ---------- foreground delivery ----------

  function hookForegroundMessages(messaging, user) {
    if (_foregroundHooked) return;
    _foregroundHooked = true;
    // FCM can rotate the registration token at any moment (app reinstall,
    // token expiry, clearing data). Re-register the new one immediately.
    try {
      if (typeof messaging.onTokenRefresh === 'function') {
        messaging.onTokenRefresh(function () {
          if (_lastToken) {
            try {
              fetch('/api/notifications/unregister-token', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: _lastToken }), keepalive: true,
              }).catch(function () {});
            } catch (e) {}
          }
          _attemptedUid = null;
          registerWebPush(user).catch(function () {});
        });
      }
    } catch (e) {}
    messaging.onMessage(function (payload) {
      try {
        var data = (payload && payload.data) || {};
        var note = (payload && payload.notification) || {};
        var nid = String(data.notification_id || '');
        if (!nid && payload && payload.notification) return; // SDK auto-displayed it
        if (!claimShown(nid)) return;                        // duplicate → skip
        var title = String(data.title || note.title || 'Golden Store');
        var body = String(data.body || note.body || '');
        var slug = String(data.app_slug || '');
        // Showing via the service worker keeps a single click handler
        // (notificationclick in firebase-messaging-sw.js) for every case.
        navigator.serviceWorker.ready
          .then(function (reg) {
            return reg.showNotification(title, {
              body: body,
              icon: String(data.image || data.store_logo || LOGO_URL),
              badge: LOGO_URL,
              dir: 'rtl',
              lang: 'ar',
              tag: nid || 'goldenstore-notification',
              renotify: false,
              data: {
                type: String(data.type || ''),
                app_slug: slug,
                notification_id: String(data.notification_id || ''),
                click_url: String(data.click_url || ''),
                url: String(data.click_url || '') || (slug ? '/app?slug=' + encodeURIComponent(slug) : '/'),
              },
            }).then(function () { reportReceipt(nid, 'displayed'); });
          })
          .catch(function () {});
      } catch (e) {}
    });
  }

  // ---------- registration ----------

  async function registerWebPush(user) {
    var permission = await ensureNotificationPermission();
    if (permission === 'default') {
      // No prompt was allowed right now (e.g. Safari outside a user gesture) —
      // retry inside the next click/tap/keypress, where prompting is allowed.
      retryOnUserGesture(function () {
        registerWebPush(user).catch(function (err) {
          console.warn('[notifications] permission retry failed:', (err && err.message) || err);
        });
      });
      return;
    }
    if (permission !== 'granted') {
      // Explicit refusal (or unsupported): mark the user as opted-out in D1
      // so the backend never counts this device as eligible.
      if (permission === 'denied') await syncPermissionState('denied', false, 'web');
      return;
    }

    // Mirror the granted permission before attempting to get a token.
    await syncPermissionState('granted', true, 'web');

    var registration = await navigator.serviceWorker.register(SW_URL);

    var messaging = firebase.messaging();
    var token = await messaging.getToken({
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration,
    });
    if (!token) return;
    _lastToken = token;

    hookForegroundMessages(messaging, user);

    // Persist the token in D1 web_tokens (the same table sendWebPush reads).
    var idToken = await window.GAuth.getIdToken();
    if (!idToken) return;
    var res = await fetch('/api/notifications/register-web', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + idToken,
      },
      body: JSON.stringify({
        token: token,
        installation_id: gsInstallationId(),
        platform: 'web',
        permission: 'granted',
        notifications_enabled: true,
      }),
      credentials: 'same-origin',
    });
    if (!res.ok) {
      console.warn('[notifications] register-web failed:', res.status);
    }
  }

  // ---------- entry point (bound to auth state) ----------

  function start() {
    // Inside the Capacitor app the NATIVE FCM token is the single delivery
    // channel. The APK registers it through window.GSNotify.registerNativeToken
    // (see public/js/notification-hub.js + NATIVE_INTEGRATION.md), and the
    // in-app notification hub is the always-on fallback. Registering a second
    // Web Push token here would give the same phone two OS notifications.
    if (isCapacitorApp()) return;
    if (!isBrowserWithPushSupport()) return;
    /* The Firebase SDK is no longer downloaded before the first paint (it used to
     * be three cross-origin requests nothing on the store screen needed). If this
     * page already has it, the old path runs as before; otherwise we ask for it
     * now, and `start` is called again the moment it arrives. */
    if (typeof firebase === 'undefined') {
      if (!start.__waiting) {
        start.__waiting = true;
        window.addEventListener('gs:firebase-ready', function () {
          start.__waiting = false;
          try { start(); } catch (e) {}
        }, { once: true });
        if (typeof window.__gsLoadFirebase === 'function') window.__gsLoadFirebase();
      }
      return;
    }
    if (!window.GAuth || typeof window.GAuth.onAuthChange !== 'function') return;

    watchPermissionChanges();
    // Re-sync every time the app/tab comes back to the foreground, so a
    // permission change made in Android settings is reflected in D1 quickly.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      var p = currentPermission();
      syncPermissionState(p, p === 'granted', 'web');
    });

    window.GAuth.onAuthChange(function (user) {
      if (!user || !user.uid) return;          // signed out → do nothing

      // Always mirror the current OS permission, even when the token is
      // already registered or when the prompt was previously dismissed.
      var p = currentPermission();
      syncPermissionState(p, p === 'granted', 'web');

      if (_attemptedUid === user.uid) return;  // already handled this user
      _attemptedUid = user.uid;
      registerWebPush(user).catch(function (err) {
        console.warn('[notifications] web push registration failed:', (err && err.message) || err);
        _attemptedUid = null; // allow a retry on the next auth event
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
