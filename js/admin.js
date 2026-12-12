// ============================================================================
// admin.js — Trang nhập lịch công tác (đăng nhập, phân quyền)
// Vai trò: admin (Quản trị), vanphong (Lãnh đạo Văn phòng), lanhdao (Lãnh đạo Ban)
// ============================================================================
import { IS_DEMO } from "./config.js";
import { store } from "./store.js";
import {
  SESSIONS, ROLES, weekInfo, getWeekId, shiftWeek, weeksOfYear, todayStr, escapeHtml,
  personLabel, personSub, mergeConfig, timeHM, toast, cellKey, fromDateStr,
} from "./common.js";
import { parseDocx } from "./import-docx.js";
import { parseProgramFile, programToCells, normName, DEFAULT_TEXT } from "./import-program.js";

const $ = (id) => document.getElementById(id);
const st = {
  acc: null,
  config: mergeConfig(null),
  weekId: getWeekId(new Date()),
  person: "all",
  remote: {},      // nội dung trên máy chủ: key -> {text, updatedBy, updatedAt}
  meta: null,
  loaded: false,
  draft: {},       // nội dung đang sửa chưa lưu: key -> text
  base: {},        // nội dung máy chủ tại thời điểm bắt đầu sửa (phát hiện xung đột)
  noteDraft: null,
  yearIndex: new Map(),
};
let unWeek = null, unYear = null, unCfg = null, indexYear = null;

const isAdmin = () => st.acc?.role === "admin";
const canManage = () => ["admin", "vanphong"].includes(st.acc?.role);
const canEdit = (pid) => canManage() || (st.acc?.role === "lanhdao" && st.acc.leaderId === pid);
const editablePersons = () => st.config.persons.filter((p) => canEdit(p.id));
const shownPersons = () => {
  const ed = editablePersons();
  return st.person === "all" ? ed : ed.filter((p) => p.id === st.person);
};
const dirtyCount = () => Object.keys(st.draft).length + (st.noteDraft !== null ? 1 : 0);
const remoteText = (k) => st.remote[k]?.text || "";

function msg(el, text, type = "info") {
  el.innerHTML = text ? `<div class="banner ${type}">${escapeHtml(text)}</div>` : "";
}
function setLive(state, text) {
  $("liveDot").className = "dot " + state;
  $("liveText").textContent = text;
}

// ===========================================================================
// ĐĂNG NHẬP
// ===========================================================================
if (IS_DEMO) {
  $("demoBanner").innerHTML = `<div class="demo">Đang ở chế độ chạy thử: dữ liệu chỉ lưu trên trình duyệt này.</div>`;
  $("demoHint").innerHTML = `<div class="banner info" style="margin-top:12px">Tài khoản chạy thử (mật khẩu <b>demo123</b>):<br>quantri@demo.vn (Quản trị)<br>vanphong@demo.vn (Lãnh đạo Văn phòng)<br>lanhdao1@demo.vn (Lãnh đạo Ban, gắn với cột thứ nhất)</div>`;
}
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("lgBtn").disabled = true;
  msg($("loginMsg"), "Đang đăng nhập…");
  try {
    await store.login($("lgEmail").value.trim(), $("lgPw").value);
  } catch (_) {
    msg($("loginMsg"), "Đăng nhập không thành công: email hoặc mật khẩu không đúng.", "error");
  } finally {
    $("lgBtn").disabled = false;
  }
});
$("forgotBtn").onclick = async () => {
  const email = $("lgEmail").value.trim();
  if (!email) return msg($("loginMsg"), "Nhập email vào ô Email rồi bấm lại \"Quên mật khẩu\".", "error");
  try {
    await store.sendReset(email);
    msg($("loginMsg"), "Đã gửi thư đặt lại mật khẩu tới " + email + ".", "ok");
  } catch (e) {
    msg($("loginMsg"), "Không gửi được thư: " + e.message, "error");
  }
};
$("logoutBtn").onclick = async () => {
  if (dirtyCount() && !confirm("Có thay đổi chưa lưu. Vẫn đăng xuất?")) return;
  st.draft = {}; st.base = {}; st.noteDraft = null;
  await store.logout();
};
$("pwBtn").onclick = async () => {
  const pw = prompt("Nhập mật khẩu mới (tối thiểu 6 ký tự):");
  if (!pw) return;
  if (pw.length < 6) return toast("Mật khẩu phải có tối thiểu 6 ký tự.", "error");
  try {
    await store.changePassword(pw);
    toast("Đã đổi mật khẩu.", "ok");
  } catch (e) {
    toast(e.code === "auth/requires-recent-login" ? "Cần đăng xuất, đăng nhập lại rồi đổi mật khẩu." : "Không đổi được mật khẩu: " + e.message, "error", 5000);
  }
};

store.onAuth((acc, err) => {
  st.acc = acc;
  if (!acc) {
    $("loginView").classList.remove("hide");
    $("editorView").classList.add("hide");
    if (err) msg($("loginMsg"), err, "error");
    unWeek && unWeek(); unWeek = null;
    setLive("", "Chưa đăng nhập");
    return;
  }
  $("loginView").classList.add("hide");
  $("editorView").classList.remove("hide");
  msg($("loginMsg"), "");
  $("whoName").textContent = acc.displayName || acc.email;
  $("whoRole").textContent = ROLES[acc.role] || acc.role;
  document.querySelectorAll("[data-need]").forEach((b) => {
    const ok = b.dataset.need === "admin" ? isAdmin() : canManage();
    b.classList.toggle("hide", !ok);
  });
  $("noteEd").classList.toggle("hide", !canManage());
  if (!unCfg) {
    unCfg = store.subscribeConfig((cfg) => {
      st.config = cfg;
      renderChips();
      renderEditor();
      if (!$("pPersons").classList.contains("hide") && !personsDirty) renderPersonsForm();
      if (!$("pDoc").classList.contains("hide")) renderDocForm();
      fillLeaderSelect($("naLeader"), "");
    });
  }
  goWeek(st.weekId, true);
});

// ===========================================================================
// CHỌN TUẦN, LỌC NGƯỜI
// ===========================================================================
function confirmDiscard() {
  return !dirtyCount() || confirm(`Có ${dirtyCount()} thay đổi chưa lưu. Bỏ các thay đổi này?`);
}
function renderYearSel() {
  const cur = new Date().getFullYear();
  const y = weekInfo(st.weekId).year;
  $("yearSel").innerHTML = [...new Set([cur - 1, cur, cur + 1, y])].sort().map((v) => `<option ${v === y ? "selected" : ""}>${v}</option>`).join("");
}
function renderWeekSel() {
  const wi = weekInfo(st.weekId);
  const nowId = getWeekId(new Date());
  $("weekSel").innerHTML = weeksOfYear(wi.year)
    .map((w) => `<option value="${w.weekId}" ${w.weekId === st.weekId ? "selected" : ""}>${st.yearIndex.has(w.weekId) ? "● " : "○ "}${w.shortText}${w.weekId === nowId ? " · tuần này" : ""}</option>`)
    .join("");
}
function goWeek(id, force) {
  if (!force && id !== st.weekId && !confirmDiscard()) { renderWeekSel(); renderYearSel(); return; }
  st.weekId = id;
  st.draft = {}; st.base = {}; st.noteDraft = null;
  st.loaded = false;
  renderYearSel();
  const y = weekInfo(id).year;
  if (indexYear !== y) {
    indexYear = y;
    unYear && unYear();
    unYear = store.subscribeYearIndex(y, (m) => { st.yearIndex = m; renderWeekSel(); });
  }
  renderWeekSel();
  $("weekTitle").textContent = weekInfo(id).rangeText;
  $("editor").innerHTML = `<div class="loading"><div class="spin"></div>Đang tải…</div>`;
  updateSaveBar();
  unWeek && unWeek();
  unWeek = store.subscribeWeek(id, onRemote, (e) => {
    console.error(e);
    setLive("off", "Không kết nối được máy chủ dữ liệu");
  });
}
$("prevW").onclick = () => goWeek(shiftWeek(st.weekId, -1));
$("nextW").onclick = () => goWeek(shiftWeek(st.weekId, 1));
$("thisW").onclick = () => goWeek(getWeekId(new Date()));
$("weekSel").onchange = (e) => goWeek(e.target.value);
$("yearSel").onchange = (e) => {
  const y = Number(e.target.value), nowId = getWeekId(new Date());
  goWeek(Number(nowId.split("-W")[0]) === y ? nowId : `${y}-W01`);
};

function renderChips() {
  const ed = editablePersons();
  if (st.person !== "all" && !ed.some((p) => p.id === st.person)) st.person = "all";
  const items = ed.length > 1 ? [{ id: "all", label: "Tất cả" }] : [];
  ed.forEach((p) => items.push({ id: p.id, label: personLabel(p) }));
  $("personChips").innerHTML = items.map((i) => `<button class="chip ${i.id === st.person || (ed.length === 1) ? "on" : ""}" data-p="${i.id}">${escapeHtml(i.label)}</button>`).join("");
}
$("personChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-p]");
  if (!b) return;
  st.person = b.dataset.p;
  renderChips();
  renderEditor();
});

// ===========================================================================
// TRÌNH NHẬP LỊCH
// ===========================================================================
function onRemote({ cells, meta, fromCache }) {
  const first = !st.loaded;
  st.remote = cells;
  st.meta = meta;
  st.loaded = true;
  setLive(fromCache ? "off" : "on", `Đồng bộ lúc ${timeHM(new Date())}`);
  $("weekUpd").textContent = meta?.updatedAt ? `Cập nhật: ${meta.updatedAt.toLocaleString("vi-VN")}${meta.updatedBy ? " · " + meta.updatedBy : ""}` : "Tuần này chưa có dữ liệu";
  if (st.noteDraft === null) $("noteTa").value = meta?.note || "";
  if (first) return renderEditor();
  // Cập nhật tại chỗ các ô không đang sửa, để không mất vị trí con trỏ
  document.querySelectorAll("#editor textarea[data-k]").forEach((ta) => {
    const k = ta.dataset.k;
    const r = remoteText(k);
    if (!(k in st.draft)) {
      if (ta.value !== r) { ta.value = r; autoGrow(ta); flash(ta); }
    } else if ((st.base[k] ?? "") !== r) {
      ta.classList.add("conflict");
      ta.title = "Nội dung vừa được người khác cập nhật trên máy chủ: \n" + (r || "(trống)") + "\nNếu bấm Lưu, nội dung bạn đang nhập sẽ thay thế.";
    }
    const m = ta.parentElement.querySelector(`.meta[data-m="${k}"]`);
    if (m) m.textContent = metaText(k);
  });
}
function flash(el) {
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
}
function metaText(k) {
  const x = st.remote[k];
  if (!x?.updatedBy) return "";
  const t = x.updatedAt;
  const p2 = (n) => String(n).padStart(2, "0");
  return `${x.updatedBy}${t ? ` · ${p2(t.getHours())}:${p2(t.getMinutes())} ${p2(t.getDate())}/${p2(t.getMonth() + 1)}` : ""}`;
}
function autoGrow(ta) {
  ta.style.height = "auto";
  ta.style.height = Math.max(44, ta.scrollHeight + 2) + "px";
}

function renderEditor() {
  if (!st.acc || !st.loaded) return;
  const wi = weekInfo(st.weekId);
  const persons = shownPersons();
  const today = todayStr();
  if (!persons.length) {
    $("editor").innerHTML = `<div class="banner error">Tài khoản chưa được gắn với lãnh đạo nào trong danh mục nên chưa nhập được lịch. Đề nghị liên hệ quản trị viên.</div>`;
    return;
  }
  $("editor").innerHTML = wi.days
    .map((d) => {
      const blocks = persons
        .map((p) => {
          const fields = SESSIONS.map((s) => {
            const k = cellKey(d.date, s.key, p.id);
            const v = k in st.draft ? st.draft[k] : remoteText(k);
            return `<label class="${s.key === "chieu" ? "c" : ""}" for="ta-${k}">${s.label}</label>
              <textarea id="ta-${k}" data-k="${k}" rows="1" class="${k in st.draft ? "dirty" : ""}" placeholder="${s.label}: nội dung, thời gian, địa điểm…">${escapeHtml(v)}</textarea>
              <div class="meta" data-m="${k}">${escapeHtml(metaText(k))}</div>`;
          }).join("");
          const name = persons.length > 1 || st.person === "all" ? `<div class="pn">${escapeHtml(personLabel(p))}</div><div class="pt">${escapeHtml(personSub(p))}</div>` : "";
          return `<div class="ep">${name}${fields}</div>`;
        })
        .join("");
      return `<div class="eday ${d.date === today ? "today" : ""}"><div class="eday-h"><span>${d.label}${d.date === today ? ' <span class="badge">Hôm nay</span>' : ""}</span><span class="muted">${d.dmy}</span></div><div class="eday-b">${blocks}</div></div>`;
    })
    .join("");
  document.querySelectorAll("#editor textarea").forEach(autoGrow);
  updateSaveBar();
}
$("editor").addEventListener("input", (e) => {
  const ta = e.target.closest("textarea[data-k]");
  if (!ta) return;
  const k = ta.dataset.k;
  if (!(k in st.base)) st.base[k] = remoteText(k);
  if (ta.value === remoteText(k)) { delete st.draft[k]; delete st.base[k]; ta.classList.remove("dirty", "conflict"); }
  else { st.draft[k] = ta.value; ta.classList.add("dirty"); }
  autoGrow(ta);
  updateSaveBar();
});
$("noteTa").addEventListener("input", () => {
  st.noteDraft = $("noteTa").value === (st.meta?.note || "") ? null : $("noteTa").value;
  updateSaveBar();
});
function setDraft(k, text) {
  const ta = document.querySelector(`#editor textarea[data-k="${k}"]`);
  if (!(k in st.base)) st.base[k] = remoteText(k);
  if (text === remoteText(k)) { delete st.draft[k]; delete st.base[k]; }
  else st.draft[k] = text;
  if (ta) { ta.value = text; ta.classList.toggle("dirty", k in st.draft); autoGrow(ta); }
}
function updateSaveBar() {
  const n = dirtyCount();
  $("dirtyText").textContent = n ? `Có ${n} mục thay đổi chưa lưu` : "Không có thay đổi";
  $("saveBar").classList.toggle("has", !!n);
  $("saveBtn").disabled = !n;
  $("discardBtn").disabled = !n;
}
window.addEventListener("beforeunload", (e) => { if (dirtyCount()) { e.preventDefault(); e.returnValue = ""; } });

$("discardBtn").onclick = () => {
  if (!confirm("Huỷ toàn bộ thay đổi chưa lưu?")) return;
  st.draft = {}; st.base = {}; st.noteDraft = null;
  $("noteTa").value = st.meta?.note || "";
  renderEditor();
};
$("saveBtn").onclick = async () => {
  const changes = Object.entries(st.draft)
    .map(([k, text]) => {
      const [date, session, personId] = k.split("_");
      return { date, session, personId, text, existed: !!st.remote[k] };
    })
    .filter((c) => canEdit(c.personId));
  // Số ô có nội dung sau khi lưu (để đánh dấu tuần đã có lịch)
  const merged = { ...Object.fromEntries(Object.entries(st.remote).map(([k, v]) => [k, v.text])), ...st.draft };
  const filled = Object.values(merged).filter((t) => String(t || "").trim()).length;
  const metaPatch = { filled };
  if (st.noteDraft !== null && canManage()) metaPatch.note = st.noteDraft.trim();
  $("saveBtn").disabled = true;
  $("saveBtn").textContent = "Đang lưu…";
  try {
    await store.saveWeek(st.weekId, changes, metaPatch, st.acc);
    st.draft = {}; st.base = {}; st.noteDraft = null;
    document.querySelectorAll("#editor textarea.dirty, #editor textarea.conflict").forEach((t) => t.classList.remove("dirty", "conflict"));
    toast("Đã lưu. Trang xem lịch được cập nhật ngay.", "ok");
  } catch (e) {
    console.error(e);
    toast("Không lưu được: " + (e.code === "permission-denied" ? "tài khoản không có quyền với một số mục." : e.message), "error", 6000);
  } finally {
    $("saveBtn").textContent = "Lưu lịch tuần";
    updateSaveBar();
  }
};

// Sao chép từ tuần trước
$("copyPrevBtn").onclick = async () => {
  const persons = shownPersons();
  if (!persons.length) return;
  if (!confirm(`Sao chép nội dung tuần trước vào tuần đang mở cho ${st.person === "all" ? "các cột được phép nhập" : personLabel(persons[0])}? Nội dung hiện có sẽ bị thay thế (chưa lưu cho tới khi bấm Lưu).`)) return;
  const prevId = shiftWeek(st.weekId, -1);
  const prev = await store.getWeekOnce(prevId);
  const pw = weekInfo(prevId), cw = weekInfo(st.weekId);
  let n = 0;
  cw.days.forEach((d, i) => persons.forEach((p) => SESSIONS.forEach((s) => {
    const t = prev[cellKey(pw.days[i].date, s.key, p.id)]?.text || "";
    const k = cellKey(d.date, s.key, p.id);
    if (t !== ((k in st.draft) ? st.draft[k] : remoteText(k))) { setDraft(k, t); n++; }
  })));
  updateSaveBar();
  toast(n ? `Đã sao chép ${n} ô. Kiểm tra lại rồi bấm Lưu.` : "Không có nội dung khác để sao chép.", n ? "ok" : "info");
};

// Xoá trắng tuần
$("clearBtn").onclick = () => {
  const persons = shownPersons();
  if (!confirm("Xoá trắng nội dung tuần đang mở của các cột đang hiển thị? (chưa lưu cho tới khi bấm Lưu)")) return;
  weekInfo(st.weekId).days.forEach((d) => persons.forEach((p) => SESSIONS.forEach((s) => setDraft(cellKey(d.date, s.key, p.id), ""))));
  updateSaveBar();
};

// Nạp lịch từ file: Chương trình công tác cơ quan (PDF, Word) hoặc bảng theo cột lãnh đạo (Word)
$("importBtn").onclick = () => $("importFile").click();
async function waitLoaded() {
  await new Promise((r) => { const t = setInterval(() => { if (st.loaded) { clearInterval(t); r(); } }, 100); });
}
async function gotoWeekOf(monday) {
  const wid = getWeekId(fromDateStr(monday));
  if (wid === st.weekId) return true;
  if (!confirmDiscard()) return false;
  goWeek(wid, true);
  await waitLoaded();
  return true;
}
$("importFile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  const btn = $("importBtn"), label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Đang đọc file…";
  try {
    const prog = await parseProgramFile(f).catch((err) => {
      if (f.name.toLowerCase().endsWith(".pdf")) throw err;
      return null;
    });
    if (prog) return await previewProgram(prog, f.name);
    await importPersonColumns(f);
  } catch (err) {
    console.error(err);
    toast("Không đọc được file: " + err.message, "error", 7000);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
};

// ---- Dạng "Chương trình công tác cơ quan" (THỜI GIAN | BUỔI SÁNG | BUỔI CHIỀU) ----
let pendingProg = null;
async function previewProgram(prog, fileName) {
  if (!(await gotoWeekOf(prog.monday))) return;
  pendingProg = prog;
  const wi = weekInfo(st.weekId);
  const res = programToCells(prog, st.config.persons, wi.days, { weekend: false });
  const nEv = res.events;
  const leaders = st.config.persons.filter((p) => p.kind !== "group");
  const noName = leaders.filter((p) => !p.name).length;
  const rows = leaders
    .map((p) => `<li>${escapeHtml(personLabel(p))}${p.name ? "" : " <span class=\"muted\">(chưa có họ tên trong danh mục)</span>"}: <b>${res.matched.get(p.id) || 0}</b> sự kiện${canEdit(p.id) ? "" : ' <span class="muted">(không thuộc quyền nhập của tài khoản)</span>'}</li>`)
    .join("");
  const others = [...res.others];
  $("impBody").innerHTML = `
    <div class="muted">File: ${escapeHtml(fileName)}</div>
    <div><b>${escapeHtml(wi.rangeText)}</b>: đọc được ${prog.days.length} ngày, ${nEv} sự kiện.</div>
    <div><b>Xếp vào cột Lãnh đạo Ban</b> (theo họ tên trong danh mục):<ul class="implist">${rows}</ul>
    Lãnh đạo Ban không có tên trong buổi nào từ Thứ Hai đến Thứ Sáu được ghi "<i>${DEFAULT_TEXT}</i>".</div>
    ${others.length ? `<div><b>Xếp vào nhóm CBCC</b> (${others.length} người không có trong danh mục lãnh đạo): ${others.map(escapeHtml).join(", ")}.</div>` : ""}
    ${noName ? `<div class="banner error">Có ${noName} lãnh đạo chưa nhập họ tên trong "Danh mục lãnh đạo" nên chưa khớp được sự kiện. Đề nghị nhập họ tên trước khi nạp.</div>` : ""}
    <div class="opt"><input type="checkbox" id="impWeekend" /><label for="impWeekend">Ghi "${DEFAULT_TEXT}" cả Thứ Bảy, Chủ Nhật khi không có lịch</label></div>
    <div class="muted">Toàn bộ lịch tuần này của các cột được phép nhập sẽ được thay bằng nội dung trong file.</div>`;
  $("impDlg").showModal();
}
function applyProgram(save) {
  const prog = pendingProg;
  if (!prog) return;
  const wi = weekInfo(st.weekId);
  const res = programToCells(prog, st.config.persons, wi.days, { weekend: $("impWeekend").checked });
  let n = 0;
  editablePersons().forEach((p) => wi.days.forEach((d) => SESSIONS.forEach((s) => {
    const k = cellKey(d.date, s.key, p.id);
    setDraft(k, res.cells[k] || "");
    n++;
  })));
  $("impDlg").close();
  pendingProg = null;
  st.person = "all";
  renderChips();
  renderEditor();
  if (save) $("saveBtn").click();
  else toast("Đã điền lịch từ file. Kiểm tra lại rồi bấm Lưu lịch tuần.", "ok", 6000);
}
$("impFill").onclick = () => applyProgram(false);
$("impSave").onclick = () => applyProgram(true);
$("impDlg").addEventListener("click", (e) => { if (e.target.matches("[data-close]") || e.target === $("impDlg")) { $("impDlg").close(); pendingProg = null; } });

// ---- Dạng bảng theo cột lãnh đạo (Thời gian | Lãnh đạo 1 | Lãnh đạo 2 | ...) ----
async function importPersonColumns(f) {
  const res = await parseDocx(f);
  if (res.monday && !(await gotoWeekOf(res.monday))) return;
  const norm = (s) => normName(s);
  const map = res.header.map((h, j) => {
    const hit = st.config.persons.find((p) => p.name && norm(h).includes(norm(p.name)));
    return hit || st.config.persons[j] || null;
  });
  const wi = weekInfo(st.weekId);
  let n = 0, skipped = 0;
  res.days.forEach((d) => d.cols.forEach((c, j) => {
    const p = map[j];
    if (!p) return;
    if (!canEdit(p.id) || (st.person !== "all" && p.id !== st.person)) { skipped++; return; }
    const date = wi.days[d.index].date;
    setDraft(cellKey(date, "sang", p.id), c.sang || "");
    setDraft(cellKey(date, "chieu", p.id), c.chieu || "");
    n++;
  }));
  renderEditor();
  const w = res.warnings.concat(skipped ? [`Bỏ qua ${skipped} ô không thuộc phạm vi được nhập.`] : []);
  toast(`Đã điền dữ liệu ${n} ô (ngày × người) từ file. Kiểm tra lại rồi bấm Lưu.${w.length ? " " + w.join(" ") : ""}`, "ok", 7000);
}

// ===========================================================================
// BẢNG QUẢN LÝ
// ===========================================================================
document.querySelectorAll("[data-panel]").forEach((b) => b.addEventListener("click", () => {
  const p = $(b.dataset.panel);
  const open = p.classList.contains("hide");
  document.querySelectorAll(".panel").forEach((x) => x.classList.add("hide"));
  if (!open) return;
  p.classList.remove("hide");
  if (p.id === "pPersons") { personsDraft = null; personsDirty = false; renderPersonsForm(); }
  if (p.id === "pDoc") renderDocForm();
  if (p.id === "pAcc") loadAccounts();
  if (p.id === "pStats") loadStats();
  p.scrollIntoView({ behavior: "smooth", block: "start" });
}));

// ---- Danh mục ----
let personsDraft = null, personsDirty = false;
function renderPersonsForm() {
  personsDraft = personsDraft || JSON.parse(JSON.stringify(st.config.persons));
  $("personsForm").innerHTML = personsDraft
    .map((p, i) => `<div class="prs">
      <span class="no">${i + 1}</span>
      <input data-i="${i}" data-f="name" value="${escapeHtml(p.name)}" placeholder="Họ tên (VD: Đ/c Nguyễn Văn A)" />
      <input class="t" data-i="${i}" data-f="title" value="${escapeHtml(p.title)}" placeholder="Chức vụ" />
      <select class="k" data-i="${i}" data-f="kind"><option value="leader" ${p.kind !== "group" ? "selected" : ""}>Lãnh đạo</option><option value="group" ${p.kind === "group" ? "selected" : ""}>Nhóm CBCC</option></select>
      <span class="ops"><button class="btn sm" data-mv="-1" data-i="${i}" title="Lên">↑</button><button class="btn sm" data-mv="1" data-i="${i}" title="Xuống">↓</button><button class="btn sm danger" data-del="${i}" title="Xoá">Xoá</button></span>
    </div>`)
    .join("");
}
$("personsForm").addEventListener("input", (e) => {
  const el = e.target.closest("[data-f]");
  if (!el) return;
  personsDraft[+el.dataset.i][el.dataset.f] = el.value;
  personsDirty = true;
});
$("personsForm").addEventListener("click", (e) => {
  const mv = e.target.closest("[data-mv]"), del = e.target.closest("[data-del]");
  if (mv) {
    const i = +mv.dataset.i, j = i + +mv.dataset.mv;
    if (j < 0 || j >= personsDraft.length) return;
    [personsDraft[i], personsDraft[j]] = [personsDraft[j], personsDraft[i]];
  } else if (del) {
    const i = +del.dataset.del;
    if (!confirm(`Xoá "${personLabel(personsDraft[i])}" khỏi danh mục? Lịch đã nhập của người này không bị xoá nhưng sẽ không còn hiển thị.`)) return;
    personsDraft.splice(i, 1);
  } else return;
  personsDirty = true;
  renderPersonsForm();
});
$("addPersonBtn").onclick = () => {
  personsDraft.push({ id: "p" + Date.now().toString(36), name: "", title: "", kind: "leader" });
  personsDirty = true;
  renderPersonsForm();
};
$("savePersonsBtn").onclick = async () => {
  const list = personsDraft.map((p) => ({ id: p.id, name: p.name.trim(), title: p.title.trim(), kind: p.kind }));
  if (list.some((p) => !p.name && !p.title)) return toast("Mỗi dòng cần có họ tên hoặc chức vụ.", "error");
  try {
    await store.saveConfig({ ...st.config, persons: list });
    personsDraft = null; personsDirty = false;
    toast("Đã lưu danh mục.", "ok");
  } catch (e) {
    toast("Không lưu được danh mục: " + e.message, "error", 5000);
  }
};

// ---- Thông tin văn bản ----
const DOC_FIELDS = [
  ["org", "capTren", "Tên cơ quan cấp trên (in hoa)"],
  ["org", "coQuan", "Tên cơ quan ban hành (in hoa)"],
  ["org", "kyHieu", "Ký hiệu cơ quan"],
  ["org", "loaiKyHieu", "Chữ viết tắt tên loại (Thông báo: TB)"],
  ["org", "diaDanh", "Địa danh"],
  ["org", "tenDonVi", "Tên đơn vị (bản xuất không theo thể thức)"],
  ["doc", "loaiVanBan", "Tên loại văn bản"],
  ["doc", "trichYeu", "Trích yếu (bản xuất tất cả lãnh đạo)"],
  ["doc", "quyenHan", "Quyền hạn ký (VD: T/L TRƯỞNG BAN)"],
  ["doc", "chucVu", "Chức vụ người ký"],
  ["doc", "hoTen", "Họ tên người ký"],
  ["doc", "orientation", "Khổ giấy mặc định"],
  ["doc", "noiNhan", "Nơi nhận (mỗi dòng một nơi; dòng cuối kết thúc bằng dấu chấm)"],
];
function renderDocForm() {
  $("docForm").innerHTML = DOC_FIELDS.map(([g, f, label]) => {
    const v = st.config[g][f] ?? "";
    const id = `df-${g}-${f}`;
    let input;
    if (f === "noiNhan") input = `<textarea id="${id}" rows="4">${escapeHtml(v)}</textarea>`;
    else if (f === "orientation") input = `<select id="${id}"><option value="portrait" ${v !== "landscape" ? "selected" : ""}>A4 dọc (theo HD 05)</option><option value="landscape" ${v === "landscape" ? "selected" : ""}>A4 ngang</option></select>`;
    else input = `<input id="${id}" value="${escapeHtml(v)}" />`;
    return `<div class="fld ${f === "noiNhan" ? "full" : ""}"><label for="${id}">${label}</label>${input}</div>`;
  }).join("");
}
$("saveDocBtn").onclick = async () => {
  const cfg = JSON.parse(JSON.stringify(st.config));
  DOC_FIELDS.forEach(([g, f]) => { cfg[g][f] = $(`df-${g}-${f}`).value.trim(); });
  try {
    await store.saveConfig(cfg);
    toast("Đã lưu thông tin văn bản.", "ok");
  } catch (e) {
    toast("Không lưu được: " + e.message, "error", 5000);
  }
};

// ---- Tài khoản ----
function fillLeaderSelect(sel, value) {
  sel.innerHTML = `<option value="">(không gắn)</option>` + st.config.persons.filter((p) => p.kind !== "group").map((p) => `<option value="${p.id}" ${p.id === value ? "selected" : ""}>${escapeHtml(personLabel(p))}${p.name ? " - " + escapeHtml(p.title) : ""}</option>`).join("");
}
async function loadAccounts() {
  $("accList").innerHTML = `<div class="muted">Đang tải…</div>`;
  try {
    const list = (await store.listAccounts()).sort((a, b) => (a.displayName || "").localeCompare(b.displayName || "", "vi"));
    $("accList").innerHTML = list
      .map((a) => `<div class="acc ${a.disabled ? "off" : ""}" data-uid="${a.uid}">
        <div class="who"><b>${escapeHtml(a.displayName || "")}</b>${a.disabled ? " (đã vô hiệu hoá)" : ""}<div class="e">${escapeHtml(a.position || "")} · ${escapeHtml(a.email)}</div></div>
        <select data-f="role">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${a.role === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <select data-f="leaderId"></select>
        <div class="ops">
          <button class="btn sm" data-act="save">Lưu</button>
          ${a.uid === st.acc.uid ? "" : `<button class="btn sm ${a.disabled ? "" : "danger"}" data-act="toggle">${a.disabled ? "Kích hoạt" : "Vô hiệu hoá"}</button>`}
        </div></div>`)
      .join("");
    list.forEach((a) => fillLeaderSelect(document.querySelector(`.acc[data-uid="${a.uid}"] [data-f="leaderId"]`), a.leaderId));
    $("accList").dataset.list = JSON.stringify(list.map((a) => ({ uid: a.uid, disabled: !!a.disabled })));
  } catch (e) {
    $("accList").innerHTML = `<div class="banner error">Không tải được danh sách: ${escapeHtml(e.message)}</div>`;
  }
}
$("accList").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const row = b.closest(".acc"), uid = row.dataset.uid;
  try {
    if (b.dataset.act === "save") {
      const role = row.querySelector('[data-f="role"]').value;
      const leaderId = row.querySelector('[data-f="leaderId"]').value;
      if (role === "lanhdao" && !leaderId) return toast("Vai trò Lãnh đạo Ban cần gắn với một lãnh đạo trong danh mục.", "error");
      if (uid === st.acc.uid && role !== "admin" && !confirm("Bạn đang bỏ quyền Quản trị của chính mình. Tiếp tục?")) return;
      await store.updateAccount(uid, { role, leaderId: role === "lanhdao" ? leaderId : "" });
      toast("Đã cập nhật tài khoản.", "ok");
    } else {
      const off = !row.classList.contains("off");
      if (off && !confirm("Vô hiệu hoá tài khoản này? Người dùng sẽ không nhập được lịch nữa.")) return;
      await store.updateAccount(uid, { disabled: off });
      toast(off ? "Đã vô hiệu hoá." : "Đã kích hoạt lại.", "ok");
    }
    loadAccounts();
  } catch (err) {
    toast("Không thực hiện được: " + err.message, "error", 5000);
  }
});
$("addAccBtn").onclick = async () => {
  const a = {
    displayName: $("naName").value.trim(), position: $("naPos").value.trim(),
    email: $("naEmail").value.trim(), password: $("naPw").value,
    role: $("naRole").value, leaderId: $("naLeader").value,
  };
  if (!a.displayName || !a.email || a.password.length < 6) return toast("Cần nhập họ tên, email và mật khẩu tối thiểu 6 ký tự.", "error");
  if (a.role === "lanhdao" && !a.leaderId) return toast("Vai trò Lãnh đạo Ban cần gắn với một lãnh đạo trong danh mục.", "error");
  $("addAccBtn").disabled = true;
  try {
    await store.createAccount(a);
    ["naName", "naPos", "naEmail", "naPw"].forEach((id) => ($(id).value = ""));
    toast("Đã tạo tài khoản " + a.email + ".", "ok");
    loadAccounts();
  } catch (e) {
    const m = { "auth/email-already-in-use": "Email đã được dùng.", "auth/invalid-email": "Email không hợp lệ.", "auth/weak-password": "Mật khẩu quá yếu." }[e.code] || e.message;
    toast("Không tạo được tài khoản: " + m, "error", 5000);
  } finally {
    $("addAccBtn").disabled = false;
  }
};

// ---- Thống kê ----
async function loadStats() {
  try {
    const s = await store.getStats();
    $("statsBox").innerHTML = `<div class="stats"><div class="stat"><b>${(s.totalViews || 0).toLocaleString("vi-VN")}</b>Tổng lượt xem</div><div class="stat"><b>${(s.uniqueVisitors || 0).toLocaleString("vi-VN")}</b>Số trình duyệt đã xem</div></div><p class="muted">Chỉ đếm số lượt, không ghi nhận thông tin người xem.</p>`;
  } catch (e) {
    $("statsBox").textContent = "Không tải được: " + e.message;
  }
}

window.addEventListener("offline", () => setLive("off", "Mất kết nối mạng; thay đổi chưa lưu vẫn giữ trên màn hình"));
window.addEventListener("online", () => setLive("on", "Đã kết nối lại"));

