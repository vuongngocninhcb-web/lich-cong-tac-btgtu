/**
 * ============================================================================
 * MÁY CHỦ DỮ LIỆU - LỊCH CÔNG TÁC LÃNH ĐẠO BAN TUYÊN GIÁO TỈNH UỶ CAO BẰNG
 * Google Apps Script gắn với một Google Sheet (Tiện ích mở rộng > Apps Script).
 *
 * CÀI ĐẶT (xem README.md, Phần A):
 *  1. Sửa 2 dòng EMAIL_QUAN_TRI, MAT_KHAU_QUAN_TRI bên dưới.
 *  2. Chọn hàm caiDat, bấm Chạy (Run), cấp quyền.
 *  3. Triển khai > Tuỳ chọn triển khai mới > Ứng dụng web:
 *     Thực thi với tư cách: Tôi; Người có quyền truy cập: Bất kỳ ai.
 *  4. Sao chép URL ứng dụng web, dán vào js/config.js (GAS_URL).
 *
 * Dữ liệu nằm trong các trang tính: Lich, Tuan, CauHinh, TaiKhoan, ThongKe.
 * Không sửa tên trang tính, không sửa dòng tiêu đề. Mật khẩu được lưu dạng mã băm.
 * ============================================================================
 */

const EMAIL_QUAN_TRI = 'quantri@btgtu.vn';   // tên đăng nhập tài khoản Quản trị đầu tiên
const MAT_KHAU_QUAN_TRI = 'DoiMatKhau@2026'; // mật khẩu ban đầu, đổi ngay sau khi đăng nhập

const SS_ID = '';            // để trống khi script gắn với Google Sheet
const TOKEN_DAYS = 30;       // số ngày giữ đăng nhập

const HEAD = {
  Lich: ['weekId', 'date', 'session', 'personId', 'text', 'updatedBy', 'updatedAt'],
  Tuan: ['weekId', 'year', 'week', 'startDate', 'endDate', 'note', 'filled', 'updatedBy', 'updatedAt'],
  CauHinh: ['key', 'value'],
  TaiKhoan: ['uid', 'email', 'salt', 'hash', 'displayName', 'position', 'role', 'leaderId', 'disabled'],
  ThongKe: ['key', 'value'],
};
const ROLES = ['admin', 'vanphong', 'lanhdao'];

// ---------------------------------------------------------------------------
// Tiện ích trang tính (mọi giá trị lưu dạng văn bản)
// ---------------------------------------------------------------------------
function ss_() { return SS_ID ? SpreadsheetApp.openById(SS_ID) : SpreadsheetApp.getActiveSpreadsheet(); }
function sh_(name) {
  const ss = ss_();
  let s = ss.getSheetByName(name);
  if (!s) {
    s = ss.insertSheet(name);
    s.getRange(1, 1, s.getMaxRows(), HEAD[name].length).setNumberFormat('@');
    s.getRange(1, 1, 1, HEAD[name].length).setValues([HEAD[name]]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}
function safe_(v) {
  const t = v === null || v === undefined ? '' : String(v);
  return /^[=+@]/.test(t) ? "'" + t : t;
}
function readAll_(name) {
  const s = sh_(name);
  const n = s.getLastRow();
  if (n < 2) return [];
  const w = HEAD[name].length;
  return s.getRange(2, 1, n - 1, w).getDisplayValues().map(function (r) {
    const o = {};
    HEAD[name].forEach(function (k, i) { o[k] = r[i]; });
    return o;
  });
}
function writeAll_(name, rows) {
  const s = sh_(name);
  const w = HEAD[name].length;
  const n = s.getLastRow();
  if (n > 1) s.getRange(2, 1, n - 1, w).clearContent();
  if (!rows.length) return;
  if (s.getMaxRows() < rows.length + 1) s.insertRowsAfter(s.getMaxRows(), rows.length + 1 - s.getMaxRows());
  const rg = s.getRange(2, 1, rows.length, w);
  rg.setNumberFormat('@');
  rg.setValues(rows.map(function (o) { return HEAD[name].map(function (k) { return safe_(o[k]); }); }));
}
function nowIso_() { return new Date().toISOString(); }
function cache_() { return CacheService.getScriptCache(); }
function cacheGet_(k) { try { const v = cache_().get(k); return v ? JSON.parse(v) : undefined; } catch (e) { return undefined; } }
function cachePut_(k, v) { try { const s = JSON.stringify(v); if (s.length < 90000) cache_().put(k, s, 600); } catch (e) {} }
function cacheDel_(keys) { try { cache_().removeAll(keys); } catch (e) {} }

// ---------------------------------------------------------------------------
// Đọc dữ liệu
// ---------------------------------------------------------------------------
function getConfig_() {
  const c = cacheGet_('cfg');
  if (c !== undefined) return c;
  const row = readAll_('CauHinh').filter(function (r) { return r.key === 'config'; })[0];
  let v = null;
  if (row && row.value) { try { v = JSON.parse(row.value); } catch (e) { v = null; } }
  cachePut_('cfg', v);
  return v;
}
function getWeek_(weekId) {
  const ck = 'w_' + weekId;
  const c = cacheGet_(ck);
  if (c !== undefined) return c;
  const cells = {};
  readAll_('Lich').forEach(function (r) {
    if (r.weekId === weekId) cells[r.date + '_' + r.session + '_' + r.personId] = { text: r.text, updatedBy: r.updatedBy, updatedAt: r.updatedAt };
  });
  const m = readAll_('Tuan').filter(function (r) { return r.weekId === weekId; })[0] || null;
  const res = { cells: cells, meta: m ? meta_(m) : null };
  cachePut_(ck, res);
  return res;
}
function meta_(m) {
  return { weekId: m.weekId, year: Number(m.year), week: Number(m.week), startDate: m.startDate, endDate: m.endDate, note: m.note, filled: Number(m.filled || 0), updatedBy: m.updatedBy, updatedAt: m.updatedAt };
}
function getIndex_(year) {
  const ck = 'i_' + year;
  const c = cacheGet_(ck);
  if (c !== undefined) return c;
  const out = {};
  readAll_('Tuan').forEach(function (r) { if (Number(r.year) === Number(year)) out[r.weekId] = meta_(r); });
  cachePut_(ck, out);
  return out;
}

// ---------------------------------------------------------------------------
// Tài khoản, phiên đăng nhập
// ---------------------------------------------------------------------------
function hash_(salt, pw) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8);
  return b.map(function (x) { return ('0' + (x & 0xff).toString(16)).slice(-2); }).join('');
}
function publicAcc_(a) {
  return { uid: a.uid, email: a.email, displayName: a.displayName, position: a.position, role: a.role, leaderId: a.leaderId, disabled: a.disabled === 'true' };
}
function props_() { return PropertiesService.getScriptProperties(); }
function newToken_(uid) {
  const p = props_();
  // Dọn phiên hết hạn
  const all = p.getProperties();
  const now = Date.now();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('tok_') === 0) { try { if (JSON.parse(all[k]).exp < now) p.deleteProperty(k); } catch (e) { p.deleteProperty(k); } }
  });
  const t = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  p.setProperty('tok_' + t, JSON.stringify({ uid: uid, exp: now + TOKEN_DAYS * 86400000 }));
  return t;
}
function auth_(token) {
  if (!token) throw err_('Chưa đăng nhập.', 'unauthenticated');
  const v = props_().getProperty('tok_' + token);
  if (!v) throw err_('Phiên đăng nhập đã hết hạn, đề nghị đăng nhập lại.', 'unauthenticated');
  const s = JSON.parse(v);
  if (s.exp < Date.now()) { props_().deleteProperty('tok_' + token); throw err_('Phiên đăng nhập đã hết hạn, đề nghị đăng nhập lại.', 'unauthenticated'); }
  const a = readAll_('TaiKhoan').filter(function (r) { return r.uid === s.uid; })[0];
  if (!a || a.disabled === 'true') throw err_('Tài khoản chưa được cấp quyền hoặc đã bị vô hiệu hoá.', 'disabled');
  return a;
}
function canManage_(a) { return a.role === 'admin' || a.role === 'vanphong'; }
function canEdit_(a, pid) { return canManage_(a) || (a.role === 'lanhdao' && a.leaderId === pid); }
function err_(msg, code) { const e = new Error(msg); e.code = code || 'error'; return e; }

// ---------------------------------------------------------------------------
// Ghi dữ liệu
// ---------------------------------------------------------------------------
function saveWeek_(a, weekId, changes, metaPatch, info) {
  if (!/^\d{4}-W\d{2}$/.test(weekId)) throw err_('Mã tuần không hợp lệ.');
  changes = changes || [];
  metaPatch = metaPatch || {};
  changes.forEach(function (c) {
    if (!canEdit_(a, c.personId)) throw err_('Không có quyền nhập lịch của người khác.', 'permission-denied');
    if (['sang', 'chieu'].indexOf(c.session) < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(c.date)) throw err_('Dữ liệu không hợp lệ.');
    if (String(c.text || '').length > 4000) throw err_('Nội dung quá dài.');
  });
  if ('note' in metaPatch && !canManage_(a)) delete metaPatch.note;
  const who = a.displayName || a.email;
  const now = nowIso_();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (changes.length) {
      const rows = readAll_('Lich');
      const idx = {};
      rows.forEach(function (r, i) { idx[r.weekId + '_' + r.date + '_' + r.session + '_' + r.personId] = i; });
      const del = {};
      changes.forEach(function (c) {
        const k = weekId + '_' + c.date + '_' + c.session + '_' + c.personId;
        const t = String(c.text || '').trim();
        if (k in idx) {
          if (!t) del[idx[k]] = true;
          else { rows[idx[k]].text = t; rows[idx[k]].updatedBy = who; rows[idx[k]].updatedAt = now; }
        } else if (t) {
          idx[k] = rows.length;
          rows.push({ weekId: weekId, date: c.date, session: c.session, personId: c.personId, text: t, updatedBy: who, updatedAt: now });
        }
      });
      writeAll_('Lich', rows.filter(function (r, i) { return !del[i]; }));
    }
    const tuan = readAll_('Tuan');
    let m = tuan.filter(function (r) { return r.weekId === weekId; })[0];
    if (!m) { m = { weekId: weekId, note: '' }; tuan.push(m); }
    m.year = info.year; m.week = info.week; m.startDate = info.startDate; m.endDate = info.endDate;
    if ('note' in metaPatch) m.note = String(metaPatch.note || '');
    if ('filled' in metaPatch) m.filled = String(metaPatch.filled);
    m.updatedBy = who; m.updatedAt = now;
    writeAll_('Tuan', tuan);
    cacheDel_(['w_' + weekId, 'i_' + info.year]);
  } finally {
    lock.releaseLock();
  }
  return true;
}
function saveConfig_(cfg) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const rows = readAll_('CauHinh').filter(function (r) { return r.key !== 'config'; });
    rows.push({ key: 'config', value: JSON.stringify(cfg) });
    writeAll_('CauHinh', rows);
    cacheDel_(['cfg']);
  } finally {
    lock.releaseLock();
  }
}
function createAccount_(x) {
  const email = String(x.email || '').trim().toLowerCase();
  if (!email || String(x.password || '').length < 6) throw err_('Cần email và mật khẩu tối thiểu 6 ký tự.');
  if (ROLES.indexOf(x.role) < 0) throw err_('Vai trò không hợp lệ.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const rows = readAll_('TaiKhoan');
    if (rows.some(function (r) { return r.email.toLowerCase() === email; })) throw err_('Email đã được dùng.', 'auth/email-already-in-use');
    const salt = Utilities.getUuid();
    rows.push({ uid: Utilities.getUuid(), email: email, salt: salt, hash: hash_(salt, x.password), displayName: x.displayName || '', position: x.position || '', role: x.role, leaderId: x.role === 'lanhdao' ? x.leaderId || '' : '', disabled: 'false' });
    writeAll_('TaiKhoan', rows);
  } finally {
    lock.releaseLock();
  }
}
function updateAccount_(uid, patch) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const rows = readAll_('TaiKhoan');
    const a = rows.filter(function (r) { return r.uid === uid; })[0];
    if (!a) throw err_('Không tìm thấy tài khoản.');
    if ('role' in patch) { if (ROLES.indexOf(patch.role) < 0) throw err_('Vai trò không hợp lệ.'); a.role = patch.role; }
    if ('leaderId' in patch) a.leaderId = patch.leaderId || '';
    if ('disabled' in patch) a.disabled = patch.disabled ? 'true' : 'false';
    if ('displayName' in patch) a.displayName = patch.displayName;
    if ('position' in patch) a.position = patch.position;
    if ('password' in patch) {
      if (String(patch.password).length < 6) throw err_('Mật khẩu tối thiểu 6 ký tự.');
      a.salt = Utilities.getUuid();
      a.hash = hash_(a.salt, patch.password);
    }
    writeAll_('TaiKhoan', rows);
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Điểm nhận yêu cầu
// ---------------------------------------------------------------------------
function doGet() {
  return json_({ ok: true, data: { app: 'Lich cong tac BTGTU', time: nowIso_() } });
}
function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_({ ok: true, data: route_(body) });
  } catch (x) {
    return json_({ ok: false, error: x.message || String(x), code: x.code || 'error' });
  }
}
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function route_(b) {
  switch (b.action) {
    case 'load': {
      const out = {};
      if (b.wantConfig) out.config = getConfig_();
      out.weeks = {};
      (b.weekIds || []).forEach(function (w) { out.weeks[w] = getWeek_(w); });
      out.index = {};
      (b.years || []).forEach(function (y) { out.index[y] = getIndex_(y); });
      return out;
    }
    case 'getWeek':
      return getWeek_(b.weekId);
    case 'login': {
      const email = String(b.email || '').trim().toLowerCase();
      const a = readAll_('TaiKhoan').filter(function (r) { return r.email.toLowerCase() === email; })[0];
      if (!a || hash_(a.salt, String(b.password || '')) !== a.hash) { Utilities.sleep(700); throw err_('Email hoặc mật khẩu không đúng.', 'auth/invalid-credential'); }
      if (a.disabled === 'true') throw err_('Tài khoản đã bị vô hiệu hoá.', 'disabled');
      return { token: newToken_(a.uid), account: publicAcc_(a) };
    }
    case 'me':
      return publicAcc_(auth_(b.token));
    case 'logout':
      if (b.token) props_().deleteProperty('tok_' + b.token);
      return true;
    case 'changePassword': {
      const a = auth_(b.token);
      updateAccount_(a.uid, { password: b.password });
      return true;
    }
    case 'saveWeek': {
      const a = auth_(b.token);
      return saveWeek_(a, b.weekId, b.changes, b.metaPatch, b.info || {});
    }
    case 'saveConfig': {
      const a = auth_(b.token);
      if (!canManage_(a)) throw err_('Không có quyền sửa danh mục.', 'permission-denied');
      if (!b.config || !Array.isArray(b.config.persons)) throw err_('Dữ liệu không hợp lệ.');
      saveConfig_(b.config);
      return true;
    }
    case 'listAccounts': {
      const a = auth_(b.token);
      if (a.role !== 'admin') throw err_('Chỉ Quản trị được quản lý tài khoản.', 'permission-denied');
      return readAll_('TaiKhoan').map(publicAcc_);
    }
    case 'createAccount': {
      const a = auth_(b.token);
      if (a.role !== 'admin') throw err_('Chỉ Quản trị được quản lý tài khoản.', 'permission-denied');
      createAccount_(b.account || {});
      return true;
    }
    case 'updateAccount': {
      const a = auth_(b.token);
      if (a.role !== 'admin') throw err_('Chỉ Quản trị được quản lý tài khoản.', 'permission-denied');
      updateAccount_(b.uid, b.patch || {});
      return true;
    }
    case 'view': {
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(3000)) return false;
      try {
        const rows = readAll_('ThongKe');
        const get = function (k) { const r = rows.filter(function (x) { return x.key === k; })[0]; if (!r) { const n = { key: k, value: '0' }; rows.push(n); return n; } return r; };
        const t = get('totalViews'); t.value = String(Number(t.value || 0) + 1);
        if (b.first) { const u = get('uniqueVisitors'); u.value = String(Number(u.value || 0) + 1); }
        writeAll_('ThongKe', rows);
      } finally { lock.releaseLock(); }
      return true;
    }
    case 'stats': {
      auth_(b.token);
      const rows = readAll_('ThongKe');
      const v = function (k) { const r = rows.filter(function (x) { return x.key === k; })[0]; return r ? Number(r.value) : 0; };
      return { totalViews: v('totalViews'), uniqueVisitors: v('uniqueVisitors') };
    }
    default:
      throw err_('Yêu cầu không hợp lệ.');
  }
}

// ---------------------------------------------------------------------------
// Cài đặt lần đầu: tạo các trang tính và tài khoản Quản trị
// ---------------------------------------------------------------------------
function caiDat() {
  Object.keys(HEAD).forEach(sh_);
  const s1 = ss_().getSheetByName('Sheet1') || ss_().getSheetByName('Trang tính1');
  if (s1 && ss_().getSheets().length > 1 && s1.getLastRow() === 0) ss_().deleteSheet(s1);
  if (!readAll_('TaiKhoan').length) {
    createAccount_({ email: EMAIL_QUAN_TRI, password: MAT_KHAU_QUAN_TRI, displayName: 'Quản trị', position: 'Quản trị hệ thống', role: 'admin' });
    Logger.log('Đã tạo tài khoản Quản trị: ' + EMAIL_QUAN_TRI);
  } else {
    Logger.log('Đã có tài khoản, không tạo thêm.');
  }
  Logger.log('Cài đặt xong. Tiếp theo: Triển khai > Tuỳ chọn triển khai mới > Ứng dụng web.');
}
