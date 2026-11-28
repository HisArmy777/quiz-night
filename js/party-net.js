/* Shared realtime layer for party games (host and phones). Loads Firebase only when asked,
 * so the rest of the game stays fully offline.
 * PartyNet.connect(appName) -> { uid, TIME, now(), set, update, remove, watch, staleRooms }
 * Paths are plain strings ("rooms/ABCD/view"). */
window.PartyNet = (() => {
  const SDK = "https://www.gstatic.com/firebasejs/10.12.2/firebase-";
  const cache = {};
  const load = (src) => new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => { s.remove(); rej(new Error("offline")); };
    document.head.appendChild(s);
  });
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("offline")), ms))]);

  async function firebaseConnect(appName) {
    if (!window.firebase?.database) {
      await withTimeout((async () => {
        await load(SDK + "app-compat.js");
        await load(SDK + "auth-compat.js");
        await load(SDK + "database-compat.js");
      })(), 15000);
    }
    const app = firebase.apps.find((a) => a.name === appName) || firebase.initializeApp(window.PARTY_FIREBASE_CONFIG, appName);
    const auth = app.auth();
    await new Promise((res) => { const off = auth.onAuthStateChanged(() => { off(); res(); }); });
    if (!auth.currentUser) await withTimeout(auth.signInAnonymously(), 15000);
    const db = app.database();
    let offset = 0;
    db.ref(".info/serverTimeOffset").on("value", (s) => { offset = s.val() || 0; });
    return {
      uid: auth.currentUser.uid,
      TIME: firebase.database.ServerValue.TIMESTAMP,
      now: () => Date.now() + offset,
      set: (path, v) => db.ref(path).set(v),
      update: (obj) => db.ref().update(obj),
      remove: (path) => db.ref(path).remove(),
      watch(path, cb, onError) {
        const ref = db.ref(path), fn = (s) => cb(s.val());
        ref.on("value", fn, onError);
        return () => ref.off("value", fn);
      },
      async staleRooms(age) {
        const s = await db.ref("roomIndex").orderByChild("t").endAt(Date.now() + offset - age).limitToFirst(20).once("value");
        return Object.keys(s.val() || {});
      },
    };
  }

  // ?mock on localhost only: a stand-in backend for local testing (not part of the published game).
  async function connect(appName) {
    const local = ["localhost", "127.0.0.1"].includes(location.hostname);
    if (local && new URLSearchParams(location.search).has("mock")) {
      if (!window.PartyMock) await load("/.claude/mock-backend.js");
      return window.PartyMock(appName);
    }
    if (!cache[appName]) cache[appName] = firebaseConnect(appName).catch((e) => { delete cache[appName]; throw e; });
    return cache[appName];
  }

  const explain = (e) => {
    const m = String(e?.code || e?.message || e);
    if (/operation-not-allowed|admin-restricted|configuration-not-found/i.test(m)) return "Anonymous sign-in is off. Turn it on in the Firebase console (Authentication, Sign-in method).";
    if (/permission.?denied/i.test(m)) return "The database refused the request. Check the database rules are pasted and published in the Firebase console.";
    return "Can't reach the party server. Check your internet connection and try again.";
  };
  return { connect, explain };
})();
