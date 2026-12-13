// ============================================================================
// store.js — Lớp dữ liệu. Hai chế độ cùng một giao diện lập trình:
//  - Firebase (Firestore + Authentication): dữ liệu dùng chung, cập nhật
//    thời gian thực tới mọi người xem (onSnapshot), không cần tải lại trang.
//  - Chạy thử (khi chưa điền config.js): lưu trong trình duyệt (localStorage),
//    đồng bộ tức thời giữa các tab cùng trình duyệt để thử chức năng.
//
// Cấu trúc dữ liệu Firestore:
//  settings/config      { persons[], org{}, doc{} }
//  cells/{weekId_date_session_personId} { weekId, date, session, personId, text, updatedBy, updatedAt }
//  weeks/{weekId}       { weekId, year, week, startDate, endDate, note, filled, updatedBy, updatedAt }
//  accounts/{uid}       { email, displayName, position, role, leaderId, disabled }
//  stats/viewCounter    { totalViews, uniqueVisitors }
// ============================================================================
import { firebaseConfig, IS_DEMO, USE_GAS, GAS_URL } from "./config.js?v=10";
import { mergeConfig, cellKey, cellDocId, weekInfo, getWeekId } from "./common.js?v=10";

const FB = "https://www.gstatic.com/firebasejs/10.13.0/";

// ---------------------------------------------------------------------------
// FIREBASE
// ---------------------------------------------------------------------------
function createFirebaseStore() {
  let ready = null;
  let A, F, U, app, db, auth;

  function init() {
    if (!ready) {
      ready = Promise.all([
        import(FB + "firebase-app.js"),
        import(FB + "firebase-firestore.js"),
        import(FB + "firebase-auth.js"),
      ]).then(([a, f, u]) => {
        A = a; F = f; U = u;
        app = A.initializeApp(firebaseConfig);
        // Long-polling tự động: tương thích mạng cơ quan có proxy chặn streaming.
        db = F.initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
        auth = U.getAuth(app);
      });
    }
    return ready;
  }

  const tsToDate = (v) => (v && typeof v.toDate === "function" ? v.toDate() : v ? new Date(v) : null);

  return {
    mode: "firebase",
    caps: { realtime: true, resetByAdmin: false, emailReset: true },
    refresh: () => {},
    init,

    subscribeConfig(cb, onErr) {
      let unsub = () => {};
      init().then(() => {
        unsub = F.onSnapshot(
          F.doc(db, "settings", "config"),
          (snap) => cb(mergeConfig(snap.exists() ? snap.data() : null)),
          (e) => onErr && onErr(e)
        );
      }).catch((e) => onErr && onErr(e));
      return () => unsub();
    },

    // cb({ cells: { "date_session_person": {text, updatedBy, updatedAt} }, meta, fromCache })
    subscribeWeek(weekId, cb, onErr) {
      let cells = null, meta = undefined, u1 = () => {}, u2 = () => {}, stopped = false;
      const emit = (fromCache) => { if (!stopped && cells && meta !== undefined) cb({ cells, meta, fromCache }); };
      init().then(() => {
        if (stopped) return;
        u1 = F.onSnapshot(
          F.query(F.collection(db, "cells"), F.where("weekId", "==", weekId)),
          { includeMetadataChanges: false },
          (qs) => {
            const map = {};
            qs.forEach((d) => {
              const x = d.data();
              map[cellKey(x.date, x.session, x.personId)] = { text: x.text || "", updatedBy: x.updatedBy || "", updatedAt: tsToDate(x.updatedAt) };
            });
            cells = map;
            emit(qs.metadata.fromCache);
          },
          (e) => onErr && onErr(e)
        );
        u2 = F.onSnapshot(
          F.doc(db, "weeks", weekId),
          (s) => {
            const x = s.exists() ? s.data() : null;
            meta = x ? { ...x, updatedAt: tsToDate(x.updatedAt) } : null;
            emit(false);
          },
          (e) => onErr && onErr(e)
        );
      }).catch((e) => onErr && onErr(e));
      return () => { stopped = true; u1(); u2(); };
    },

    async getWeekOnce(weekId) {
      await init();
      const qs = await F.getDocs(F.query(F.collection(db, "cells"), F.where("weekId", "==", weekId)));
      const map = {};
      qs.forEach((d) => { const x = d.data(); map[cellKey(x.date, x.session, x.personId)] = { text: x.text || "" }; });
      return map;
    },

    // cb(Map weekId -> meta) — các tuần trong năm đã có dữ liệu
    subscribeYearIndex(year, cb) {
      let unsub = () => {};
      init().then(() => {
        unsub = F.onSnapshot(F.query(F.collection(db, "weeks"), F.where("year", "==", year)), (qs) => {
          const m = new Map();
          qs.forEach((d) => m.set(d.id, d.data()));
          cb(m);
        }, () => cb(new Map()));
      });
      return () => unsub();
    },

    // changes: [{date, session, personId, text, existed}]
    async saveWeek(weekId, changes, metaPatch, account) {
      await init();
      const wi = weekInfo(weekId);
      const batch = F.writeBatch(db);
      const who = account.displayName || account.email;
      for (const c of changes) {
        const ref = F.doc(db, "cells", cellDocId(weekId, c.date, c.session, c.personId));
        if (!c.text.trim()) {
          if (c.existed) batch.delete(ref);
        } else {
          batch.set(ref, {
            weekId, date: c.date, session: c.session, personId: c.personId,
            text: c.text.trim(), updatedBy: who, updatedAt: F.serverTimestamp(),
          });
        }
      }
      batch.set(F.doc(db, "weeks", weekId), {
        weekId, year: wi.year, week: wi.week, startDate: wi.startDate, endDate: wi.endDate,
        updatedBy: who, updatedAt: F.serverTimestamp(), ...metaPatch,
      }, { merge: true });
      await batch.commit();
    },

    async saveConfig(cfg) {
      await init();
      await F.setDoc(F.doc(db, "settings", "config"), cfg);
    },

    // ---- Đăng nhập ----
    onAuth(cb) {
      init().then(() => {
        U.onAuthStateChanged(auth, async (user) => {
          if (!user) return cb(null, null);
          try {
            const snap = await F.getDoc(F.doc(db, "accounts", user.uid));
            if (!snap.exists() || snap.data().disabled === true) {
              await U.signOut(auth);
              return cb(null, "Tài khoản chưa được cấp quyền hoặc đã bị vô hiệu hoá. Đề nghị liên hệ quản trị viên.");
            }
            cb({ uid: user.uid, email: user.email, ...snap.data() }, null);
          } catch (e) {
            cb(null, "Lỗi kiểm tra quyền tài khoản: " + e.message);
          }
        });
      });
    },
    async login(email, password) {
      await init();
      await U.signInWithEmailAndPassword(auth, email, password);
    },
    async logout() {
      await init();
      await U.signOut(auth);
    },
    async changePassword(newPw) {
      await init();
      await U.updatePassword(auth.currentUser, newPw);
    },
    async sendReset(email) {
      await init();
      await U.sendPasswordResetEmail(auth, email);
    },

    // ---- Tài khoản (chỉ quản trị) ----
    async listAccounts() {
      await init();
      const qs = await F.getDocs(F.collection(db, "accounts"));
      const out = [];
      qs.forEach((d) => out.push({ uid: d.id, ...d.data() }));
      return out;
    },
    async createAccount({ email, password, displayName, position, role, leaderId }) {
      await init();
      // Dùng một phiên Firebase phụ để tạo tài khoản mà không đăng xuất quản trị viên.
      const sec = A.initializeApp(firebaseConfig, "sec-" + Date.now());
      const secAuth = U.getAuth(sec);
      try {
        const cred = await U.createUserWithEmailAndPassword(secAuth, email, password);
        await F.setDoc(F.doc(db, "accounts", cred.user.uid), {
          email, displayName, position, role, leaderId: role === "lanhdao" ? leaderId || "" : "", disabled: false,
        });
        await U.signOut(secAuth);
      } finally {
        try { await A.deleteApp(sec); } catch (_) {}
      }
    },
    async updateAccount(uid, patch) {
      await init();
      await F.updateDoc(F.doc(db, "accounts", uid), patch);
    },

    // ---- Thống kê lượt xem ----
    async recordView() {
      try {
        await init();
        const KEY = "lctBtgtuSeen_v1";
        const first = !localStorage.getItem(KEY);
        if (first) localStorage.setItem(KEY, "1");
        const ref = F.doc(db, "stats", "viewCounter");
        try {
          await F.updateDoc(ref, { totalViews: F.increment(1), ...(first ? { uniqueVisitors: F.increment(1) } : {}) });
        } catch (_) {
          await F.setDoc(ref, { totalViews: 1, uniqueVisitors: 1 });
        }
      } catch (_) {}
    },
    async getStats() {
      await init();
      const s = await F.getDoc(F.doc(db, "stats", "viewCounter"));
      return s.exists() ? s.data() : { totalViews: 0, uniqueVisitors: 0 };
    },
  };
}

// ---------------------------------------------------------------------------
// CHẠY THỬ (localStorage + BroadcastChannel)
// ---------------------------------------------------------------------------
function createDemoStore() {
  const KEY = "lctBtgtuDemoDB_v1";
  const SESSION_KEY = "lctBtgtuDemoUser";
  const listeners = new Set();
  const bc = "BroadcastChannel" in window ? new BroadcastChannel("lctBtgtuDemo") : null;

  function seed() {
    const db = { config: null, cells: {}, weeks: {}, stats: { totalViews: 0, uniqueVisitors: 0 }, accounts: {
      u1: { email: "quantri@demo.vn", password: "demo123", displayName: "Quản trị (chạy thử)", position: "Quản trị hệ thống", role: "admin", leaderId: "", disabled: false },
      u2: { email: "vanphong@demo.vn", password: "demo123", displayName: "Lãnh đạo Văn phòng (chạy thử)", position: "Chánh Văn phòng", role: "vanphong", leaderId: "", disabled: false },
      u3: { email: "lanhdao1@demo.vn", password: "demo123", displayName: "Lãnh đạo Ban 1 (chạy thử)", position: "Trưởng Ban", role: "lanhdao", leaderId: "ld1", disabled: false },
    } };
    // Một vài nội dung minh hoạ cho tuần hiện tại (chỉ ở chế độ chạy thử)
    const wi = weekInfo(getWeekId(new Date()));
    const put = (d, s, p, t) => {
      db.cells[cellDocId(wi.weekId, wi.days[d].date, s, p)] = { weekId: wi.weekId, date: wi.days[d].date, session: s, personId: p, text: t, updatedBy: "Chạy thử", updatedAt: Date.now() };
    };
    for (let d = 0; d < 5; d++) {
      ["ld1", "ld2", "ld3", "ld4"].forEach((p) => { put(d, "sang", p, "Làm việc tại cơ quan"); put(d, "chieu", p, "Làm việc tại cơ quan"); });
    }
    put(0, "sang", "cbcc", "08h00: Giao ban cơ quan (Nội dung minh hoạ)");
    put(2, "chieu", "ld2", "14h00: Dự hội nghị (Nội dung minh hoạ)\nTối: Làm việc tại cơ quan");
    db.weeks[wi.weekId] = { weekId: wi.weekId, year: wi.year, week: wi.week, startDate: wi.startDate, endDate: wi.endDate, note: "Dữ liệu minh hoạ ở chế độ chạy thử.", updatedBy: "Chạy thử", updatedAt: Date.now() };
    return db;
  }
  function read() {
    try {
      const x = JSON.parse(localStorage.getItem(KEY) || "null");
      if (x) return x;
    } catch (_) {}
    const s = seed();
    localStorage.setItem(KEY, JSON.stringify(s));
    return s;
  }
  function write(db) {
    localStorage.setItem(KEY, JSON.stringify(db));
    listeners.forEach((f) => f());
    bc && bc.postMessage("changed");
  }
  bc && (bc.onmessage = () => listeners.forEach((f) => f()));
  window.addEventListener("storage", (e) => { if (e.key === KEY) listeners.forEach((f) => f()); });
  const listen = (f) => { listeners.add(f); f(); return () => listeners.delete(f); };

  let authCb = null;
  const currentUser = () => {
    const uid = sessionStorage.getItem(SESSION_KEY);
    const acc = uid && read().accounts[uid];
    return acc && !acc.disabled ? { uid, ...acc, password: undefined } : null;
  };

  return {
    mode: "demo",
    caps: { realtime: true, resetByAdmin: true, emailReset: false },
    refresh: () => {},
    init: async () => {},
    subscribeConfig(cb) { return listen(() => cb(mergeConfig(read().config))); },
    subscribeWeek(weekId, cb) {
      return listen(() => {
        const db = read();
        const cells = {};
        Object.values(db.cells).forEach((x) => {
          if (x.weekId === weekId) cells[cellKey(x.date, x.session, x.personId)] = { text: x.text, updatedBy: x.updatedBy, updatedAt: new Date(x.updatedAt) };
        });
        const m = db.weeks[weekId];
        cb({ cells, meta: m ? { ...m, updatedAt: new Date(m.updatedAt) } : null, fromCache: false });
      });
    },
    async getWeekOnce(weekId) {
      const map = {};
      Object.values(read().cells).forEach((x) => { if (x.weekId === weekId) map[cellKey(x.date, x.session, x.personId)] = { text: x.text }; });
      return map;
    },
    subscribeYearIndex(year, cb) {
      return listen(() => {
        const m = new Map();
        Object.values(read().weeks).forEach((w) => { if (w.year === year) m.set(w.weekId, w); });
        cb(m);
      });
    },
    async saveWeek(weekId, changes, metaPatch, account) {
      const db = read();
      const wi = weekInfo(weekId);
      const who = account.displayName || account.email;
      for (const c of changes) {
        if (account.role === "lanhdao" && c.personId !== account.leaderId) throw new Error("Không có quyền sửa lịch của người khác.");
        const id = cellDocId(weekId, c.date, c.session, c.personId);
        if (!c.text.trim()) delete db.cells[id];
        else db.cells[id] = { weekId, date: c.date, session: c.session, personId: c.personId, text: c.text.trim(), updatedBy: who, updatedAt: Date.now() };
      }
      db.weeks[weekId] = { ...(db.weeks[weekId] || {}), weekId, year: wi.year, week: wi.week, startDate: wi.startDate, endDate: wi.endDate, updatedBy: who, updatedAt: Date.now(), ...metaPatch };
      write(db);
    },
    async saveConfig(cfg) { const db = read(); db.config = cfg; write(db); },
    onAuth(cb) { authCb = cb; cb(currentUser(), null); },
    async login(email, password) {
      const db = read();
      const hit = Object.entries(db.accounts).find(([, a]) => a.email.toLowerCase() === email.toLowerCase() && a.password === password);
      if (!hit) throw new Error("auth");
      if (hit[1].disabled) { authCb && authCb(null, "Tài khoản đã bị vô hiệu hoá."); return; }
      sessionStorage.setItem(SESSION_KEY, hit[0]);
      authCb && authCb(currentUser(), null);
    },
    async logout() { sessionStorage.removeItem(SESSION_KEY); authCb && authCb(null, null); },
    async changePassword(pw) {
      const db = read(); const uid = sessionStorage.getItem(SESSION_KEY);
      db.accounts[uid].password = pw; write(db);
    },
    async sendReset() { throw new Error("Chế độ chạy thử không gửi email."); },
    async listAccounts() { return Object.entries(read().accounts).map(([uid, a]) => ({ uid, ...a, password: undefined })); },
    async createAccount(a) {
      const db = read();
      if (Object.values(db.accounts).some((x) => x.email.toLowerCase() === a.email.toLowerCase())) throw new Error("Email đã tồn tại.");
      db.accounts["u" + Date.now()] = { ...a, leaderId: a.role === "lanhdao" ? a.leaderId || "" : "", disabled: false };
      write(db);
    },
    async updateAccount(uid, patch) { const db = read(); Object.assign(db.accounts[uid], patch); write(db); },
    async recordView() {
      const db = read(); const first = !localStorage.getItem("lctBtgtuSeenDemo");
      localStorage.setItem("lctBtgtuSeenDemo", "1");
      db.stats.totalViews++; if (first) db.stats.uniqueVisitors++;
      localStorage.setItem(KEY, JSON.stringify(db));
    },
    async getStats() { return read().stats; },
    resetDemo() { localStorage.removeItem(KEY); write(read()); },
  };
}

// ---------------------------------------------------------------------------
// GOOGLE SHEET + APPS SCRIPT (tải lại theo chu kỳ, không cần Firebase)
// ---------------------------------------------------------------------------
function createGasStore(url) {
  const TK = "lctGasToken";
  const REFRESH_MS = 120000;
  async function call(action, payload = {}) {
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, token: localStorage.getItem(TK) || "", ...payload }),
        redirect: "follow",
      });
    } catch (e) {
      throw new Error("Không kết nối được máy chủ dữ liệu (Google Apps Script).");
    }
    if (!res.ok) throw new Error("Máy chủ dữ liệu trả lỗi " + res.status);
    let j;
    try { j = await res.json(); } catch (e) { throw new Error("Máy chủ dữ liệu trả kết quả không hợp lệ. Kiểm tra URL ứng dụng web và quyền truy cập \"Bất kỳ ai\"."); }
    if (!j.ok) {
      const e = new Error(j.error || "Lỗi máy chủ");
      e.code = j.code;
      throw e;
    }
    return j.data;
  }
  const toDate = (v) => (v ? new Date(v) : null);
  const convWeek = (w) => {
    const cells = {};
    Object.entries((w && w.cells) || {}).forEach(([k, v]) => { cells[k] = { text: v.text || "", updatedBy: v.updatedBy || "", updatedAt: toDate(v.updatedAt) }; });
    const m = w && w.meta;
    return { cells, meta: m ? { ...m, updatedAt: toDate(m.updatedAt) } : null, fromCache: false };
  };

  // Đăng ký theo dõi; mỗi lần làm mới chỉ gọi máy chủ một lần cho mọi phần đang hiển thị
  const subs = { cfg: new Set(), week: new Map(), year: new Map() };
  let timer = null, running = null, again = false;
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 0); }
  async function refresh() {
    if (running) { again = true; return running; }
    const weekIds = [...subs.week.keys()].filter((k) => subs.week.get(k).size);
    const years = [...subs.year.keys()].filter((k) => subs.year.get(k).size);
    if (!subs.cfg.size && !weekIds.length && !years.length) return;
    running = (async () => {
      try {
        const d = await call("load", { wantConfig: subs.cfg.size > 0, weekIds, years });
        if ("config" in d) { const c = mergeConfig(d.config); subs.cfg.forEach((o) => o.cb(c)); }
        weekIds.forEach((w) => { if (d.weeks[w]) { const x = convWeek(d.weeks[w]); (subs.week.get(w) || []).forEach((o) => o.cb(x)); } });
        years.forEach((y) => { const m = new Map(Object.entries(d.index[y] || {})); (subs.year.get(y) || []).forEach((o) => o.cb(m)); });
      } catch (e) {
        console.error(e);
        subs.cfg.forEach((o) => o.err && o.err(e));
        subs.week.forEach((set) => set.forEach((o) => o.err && o.err(e)));
      }
    })();
    await running;
    running = null;
    if (again) { again = false; schedule(); }
  }
  setInterval(() => { if (document.visibilityState === "visible") refresh(); }, REFRESH_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
  window.addEventListener("online", () => refresh());
  const add = (map, key, o) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(o);
    schedule();
    return () => map.get(key).delete(o);
  };

  let authCb = null;
  return {
    mode: "gas",
    caps: { realtime: false, resetByAdmin: true, emailReset: false },
    init: async () => {},
    refresh,
    subscribeConfig(cb, err) { const o = { cb, err }; subs.cfg.add(o); schedule(); return () => subs.cfg.delete(o); },
    subscribeWeek(weekId, cb, err) { return add(subs.week, weekId, { cb, err }); },
    subscribeYearIndex(year, cb) { return add(subs.year, year, { cb }); },
    async getWeekOnce(weekId) {
      const w = convWeek(await call("getWeek", { weekId }));
      return w.cells;
    },
    async saveWeek(weekId, changes, metaPatch, account) {
      const wi = weekInfo(weekId);
      await call("saveWeek", {
        weekId,
        changes: changes.map((c) => ({ date: c.date, session: c.session, personId: c.personId, text: c.text })),
        metaPatch,
        info: { year: wi.year, week: wi.week, startDate: wi.startDate, endDate: wi.endDate },
      });
      refresh();
    },
    async saveConfig(cfg) { await call("saveConfig", { config: cfg }); refresh(); },
    onAuth(cb) {
      authCb = cb;
      if (!localStorage.getItem(TK)) return cb(null, null);
      call("me").then((a) => cb(a, null)).catch((e) => {
        if (e.code === "unauthenticated" || e.code === "disabled") localStorage.removeItem(TK);
        cb(null, e.code === "unauthenticated" ? null : e.message);
      });
    },
    async login(email, password) {
      const r = await call("login", { email, password });
      localStorage.setItem(TK, r.token);
      authCb && authCb(r.account, null);
    },
    async logout() {
      try { await call("logout"); } catch (_) {}
      localStorage.removeItem(TK);
      authCb && authCb(null, null);
    },
    async changePassword(pw) { await call("changePassword", { password: pw }); },
    async sendReset() { throw new Error("Đề nghị liên hệ Quản trị để đặt lại mật khẩu."); },
    async listAccounts() { return call("listAccounts"); },
    async createAccount(a) { await call("createAccount", { account: a }); },
    async updateAccount(uid, patch) { await call("updateAccount", { uid, patch }); },
    async recordView() {
      try {
        const first = !localStorage.getItem("lctBtgtuSeen_v1");
        localStorage.setItem("lctBtgtuSeen_v1", "1");
        await call("view", { first });
      } catch (_) {}
    },
    async getStats() { return call("stats"); },
  };
}

export const store = USE_GAS ? createGasStore(GAS_URL) : IS_DEMO ? createDemoStore() : createFirebaseStore();
