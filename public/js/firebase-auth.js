// Firebase Auth — Google Sign-in + anonymous custom-token fallback
// Uses Firebase compat SDK loaded from CDN in HTML

var FIREBASE_CONFIG = {
  apiKey: "AIzaSyCBG4zQSAeiE5cui3rFVaDEAhwF45EzPQU",
  authDomain: "golden-store-40dd6.firebaseapp.com",
  databaseURL: "https://golden-store-40dd6-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "golden-store-40dd6",
  storageBucket: "golden-store-40dd6.firebasestorage.app",
  messagingSenderId: "792594765257",
  appId: "1:792594765257:android:a0596758b44947dfba8418"
};

var _app = null;
var _auth = null;
var _currentUser = null;
var _resolved = false;
var _listeners = [];
var _redirectPending = false;

function initFirebase() {
  if (_app) return;
  if (typeof firebase === 'undefined') {
    /* The SDK now arrives after the first paint (see the late loader in each
       page), so «not loaded yet» is normal: ask for it and initialise when it
       lands instead of failing — that is what sign-in and the account badge use. */
    if (!initFirebase.__waiting) {
      initFirebase.__waiting = true;
      window.addEventListener('gs:firebase-ready', function () {
        initFirebase.__waiting = false;
        try { initFirebase(); } catch (e) {}
      }, { once: true });
      if (typeof window.__gsLoadFirebase === 'function') window.__gsLoadFirebase();
    }
    return;
  }
  try {
    _app = firebase.initializeApp(FIREBASE_CONFIG);
  } catch (e) {
    console.error('firebase.initializeApp failed', e);
    return;
  }
  _auth = firebase.auth();
  _auth.languageCode = 'ar';
  _auth.onAuthStateChanged(function(user) {
    _currentUser = user;
    _resolved = true;
    _listeners.forEach(function(fn) { try { fn(user); } catch (e) { console.error(e); } });
  });
  // Complete any pending redirect-based sign-in.
  _auth.getRedirectResult().then(function(result) {
    if (result && result.user) {
      _redirectPending = false;
      // onAuthStateChanged will fire and handle the rest
    }
  }).catch(function(e) {
    _redirectPending = false;
    if (e && e.code) console.error('getRedirectResult', e.code, e.message);
    // Notify listeners so the gate re-renders with button enabled
    _listeners.forEach(function(fn) { try { fn(null); } catch (err) {} });
  });
}

function onAuthChange(fn) {
  _listeners.push(fn);
  if (_resolved) fn(_currentUser);
}

// Resolves once Firebase has determined the initial auth state. This lets
// callers (e.g. authenticated actions) wait for the real user object instead of
// racing the optimistic cached render.
function ready() {
  return new Promise(function (resolve) {
    if (_resolved) { resolve(_currentUser); return; }
    var done = false;
    _listeners.push(function (user) { if (!done) { done = true; resolve(user); } });
    // Safety timeout so callers never hang if the SDK never resolves.
    setTimeout(function () { if (!done) { done = true; resolve(_currentUser); } }, 6000);
  });
}

function getUser() {
  return _currentUser;
}

// Returns a fresh Firebase ID token for the signed-in user, or null. Used to
// authenticate sensitive API calls server-side.
async function getIdToken(forceRefresh) {
  try {
    if (_currentUser && _currentUser.getIdToken) {
      return await _currentUser.getIdToken(!!forceRefresh);
    }
  } catch (e) {
    console.error('getIdToken failed', e);
  }
  return null;
}

function validGoogleEmailHint(value) {
  var email = String(value || '').trim();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function makeProvider(loginHint) {
  var provider = new firebase.auth.GoogleAuthProvider();
  var hint = validGoogleEmailHint(loginHint);
  // A saved email hint helps Google resume the selected account. Without a hint,
  // keep the explicit chooser for a normal sign-in or “use another account”.
  provider.setCustomParameters(hint ? { login_hint: hint } : { prompt: 'select_account' });
  return provider;
}

// In-app webviews (Facebook, Instagram, TikTok, …) block popups AND break the
// redirect handoff, so Google sign-in cannot complete inside them.
function isInAppBrowser() {
  var ua = navigator.userAgent || '';
  // NOTE: GoldenStoreApp UA is our native app — NOT an "in-app browser" for
  // Google sign-in purposes (it has the GSAndroid native bridge).
  if (/GoldenStoreApp/i.test(ua)) return false;
  return /FBAN|FBAV|Instagram|Line|Twitter|Snapchat|TikTok/i.test(ua);
}

// Detect our native GoldenStore Android app — uses redirect flow instead of
// popup because WebView popups lack window.opener.
function isGoldenStoreApp() {
  var ua = navigator.userAgent || '';
  return /GoldenStoreApp/i.test(ua);
}

// Called from the native Android wrapper after a successful Google Sign-In.
// If an error is provided, the pending promise rejects with a Firebase-style code.
function handleNativeGoogleSignIn(idToken, accessToken, email, displayName, photoURL, error, errorCode) {
  if (error || !idToken) {
    var e = new Error(error || 'auth/sign-in-failed');
    e.code = errorCode || 'auth/sign-in-failed';
    if (window.__gsGoogleSignInReject) window.__gsGoogleSignInReject(e);
    return;
  }
  if (!_auth) {
    initFirebase();
    if (!_auth) {
      if (window.__gsGoogleSignInReject) {
        var err = new Error('auth/sdk-not-ready');
        err.code = 'auth/sdk-not-ready';
        window.__gsGoogleSignInReject(err);
      }
      return;
    }
  }
  var credential = firebase.auth.GoogleAuthProvider.credential(idToken, accessToken || null);
  _auth.signInWithCredential(credential).then(function(result) {
    if (window.__gsGoogleSignInResolve) window.__gsGoogleSignInResolve(result.user);
  }).catch(function(e) {
    console.error('signInWithCredential failed', e && e.code, e && e.message);
    if (window.__gsGoogleSignInReject) window.__gsGoogleSignInReject(e);
  });
}

// Build the API URL for the current environment (web vs Capacitor app).
// Same reasoning as store.js: getConfig() is unavailable inside the WebView,
// and a relative URL in the native app would hit the local WebView origin.
var GS_STORE_ORIGIN = 'https://goldenstore-new.vercel.app';
function apiBaseUrl() {
  try {
    if (window.Capacitor && typeof window.Capacitor.getConfig === 'function') {
      var cfg = window.Capacitor.getConfig();
      if (cfg && cfg.apiBase) return cfg.apiBase.replace(/\/$/, '');
    }
  } catch (e) {}
  if (typeof window.GSAndroid !== 'undefined' || isGoldenStoreApp()) return GS_STORE_ORIGIN;
  return '';
}

async function signInAnonymously() {
  initFirebase();
  if (!_auth) throw new Error('Firebase not initialized');
  try {
    var res = await fetch(apiBaseUrl() + '/api/auth/token', {
      method: 'GET',
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('token_request_failed');
    var data = await res.json().catch(function () { return {}; });
    if (!data || !data.token) throw new Error('token_missing');
    var result = await _auth.signInWithCustomToken(data.token);
    return result && result.user ? result.user : null;
  } catch (e) {
    console.error('anonymous sign-in failed', e);
    throw e;
  }
}

// Use a popup in regular browsers. In the GoldenStore app, use the native
// Google Sign-In bridge so everything happens inside the app without leaving
// the WebView.
async function signInWithGoogle(options) {
  options = options || {};
  var loginHint = validGoogleEmailHint(options.loginHint);
  initFirebase();
  if (!_auth) throw new Error('Firebase not initialized');
  var provider = makeProvider(loginHint);

  // Native Android app path. An updated wrapper may implement the optional
  // account-hint method; otherwise fall back to its standard Google chooser.
  if (window.GSAndroid && typeof window.GSAndroid.signInWithGoogle === 'function') {
    return new Promise(function(resolve, reject) {
      var timeout = setTimeout(function() {
        window.__gsGoogleSignInResolve = null;
        window.__gsGoogleSignInReject = null;
        var e = new Error('auth/network-request-failed');
        e.code = 'auth/network-request-failed';
        reject(e);
      }, 60000);

      window.__gsGoogleSignInResolve = function(user) {
        clearTimeout(timeout);
        window.__gsGoogleSignInResolve = null;
        window.__gsGoogleSignInReject = null;
        resolve(user);
      };
      window.__gsGoogleSignInReject = function(e) {
        clearTimeout(timeout);
        window.__gsGoogleSignInResolve = null;
        window.__gsGoogleSignInReject = null;
        reject(e);
      };

      try {
        if (loginHint && typeof window.GSAndroid.signInWithGoogleForAccount === 'function') {
          window.GSAndroid.signInWithGoogleForAccount(loginHint);
        } else {
          window.GSAndroid.signInWithGoogle();
        }
      } catch (e) {
        clearTimeout(timeout);
        window.__gsGoogleSignInResolve = null;
        window.__gsGoogleSignInReject = null;
        reject(e);
      }
    });
  }

  if (isInAppBrowser()) {
    var iae = new Error('in-app-browser');
    iae.code = 'auth/in-app-browser';
    throw iae;
  }

  if (options.forceRedirect) {
    _redirectPending = true;
    await _auth.signInWithRedirect(provider);
    return null;
  }

  // Fallback for non-native, non-in-app browsers.
  try {
    var result = await _auth.signInWithPopup(provider);
    return result.user;
  } catch (e) {
    var code = e && e.code;
    // User dismissed the popup — not an error.
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    // Popup blocked/unsupported: fall back to redirect as a last resort. The
    // dedicated /login page processes getRedirectResult on return.
    if (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported') {
      _redirectPending = true;
      await _auth.signInWithRedirect(provider);
      return null;
    }
    // Any other error: throw so the UI shows it
    throw e;
  }
}

/* ---------------- E-mail + password (round 36, owner request) ----------------
   The sign-in page now offers a real e-mail/password form (like the reference
   app) instead of Google-only. Requires the «Email/Password» provider to be
   enabled in Firebase Console → Authentication → Sign-in method. */
function authReady() {
  initFirebase();
  if (!_auth) {
    var e = new Error('auth/sdk-not-ready');
    e.code = 'auth/sdk-not-ready';
    throw e;
  }
  return _auth;
}

async function signInWithEmail(email, password) {
  var auth = authReady();
  var result = await auth.signInWithEmailAndPassword(String(email || '').trim(), String(password || ''));
  return result && result.user ? result.user : null;
}

async function signUpWithEmail(email, password, displayName) {
  var auth = authReady();
  var clean = String(email || '').trim();
  var result = await auth.createUserWithEmailAndPassword(clean, String(password || ''));
  var user = result && result.user ? result.user : null;
  if (user && displayName && user.updateProfile) {
    try { await user.updateProfile({ displayName: String(displayName).trim() }); } catch (e) {}
  }
  return user;
}

async function sendPasswordReset(email) {
  var auth = authReady();
  await auth.sendPasswordResetEmail(String(email || '').trim());
  return true;
}

async function signOut() {
  if (_auth) await _auth.signOut();
}

window.GAuth = {
  init: initFirebase,
  onAuthChange: onAuthChange,
  ready: ready,
  getUser: getUser,
  getIdToken: getIdToken,
  signInAnonymously: signInAnonymously,
  signInWithGoogle: signInWithGoogle,
  signInWithEmail: signInWithEmail,
  signUpWithEmail: signUpWithEmail,
  sendPasswordReset: sendPasswordReset,
  signOut: signOut,
  isRedirectPending: function() { return _redirectPending; },
  handleNativeGoogleSignIn: handleNativeGoogleSignIn,
};

// Auto-init
document.addEventListener('DOMContentLoaded', initFirebase);
