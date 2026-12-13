// ============================================================================
// view.js — Trang xem lịch công tác (công khai)
// ============================================================================
import { IS_DEMO } from "./config.js?v=10";
import { store } from "./store.js?v=10";
import {
  SESSIONS, weekInfo, getWeekId, shiftWeek, weeksOfYear, todayStr, escapeHtml,
  sessionHtml, personLabel, personSub, mergeConfig, timeHM, toast, effectiveCells,
} from "./common.js?v=10";
import { buildModel, exportPdf, exportDocx, printDoc } from "./export.js?v=10";

const $ = (id) => document.getElementById(id);
const isMobile = () => window.matchMedia("(max-width:760px)").matches;

const st = {
  weekId: getWeekId(new Date()),
  person: "all",
  view: localStorage.getItem("lctView") || (isMobile() ? "cards" : "table"),
  config: mergeConfig(null),
  full: false,
  showGroup: false,
  data: null,
  prevCells: null,
  yearIndex: new Map(),
  firstScrollDone: false,
};
let unWeek = null, unYear = null, indexYear = null;

// ---- Đọc / ghi trạng thái trên địa chỉ trang (để chia sẻ đường dẫn) ----
function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (/^\d{4}-W\d{2}$/.test(h.get("w") || "")) st.weekId = h.get("w");
  if (h.get("p")) st.person = h.get("p");
  if (["table", "cards"].includes(h.get("v"))) st.view = h.get("v");
}
function writeHash() {
  const h = new URLSearchParams();
  if (st.weekId !== getWeekId(new Date())) h.set("w", st.weekId);
  if (st.person !== "all") h.set("p", st.person);
  history.replaceState(null, "", h.toString() ? "#" + h : location.pathname + location.search);
}

// ---- Trạng thái kết nối ----
function setLive(state, text) {
  $("liveDot").className = "dot " + state;
  $("liveText").textContent = text;
}
window.addEventListener("offline", () => setLive("off", "Mất kết nối mạng, đang chờ kết nối lại…"));
window.addEventListener("online", () => setLive("on", "Đã kết nối lại, đang đồng bộ…"));

// ---- Bộ chọn năm, tuần ----
function renderYearSel() {
  const cur = new Date().getFullYear();
  const y = weekInfo(st.weekId).year;
  const years = new Set([cur - 1, cur, cur + 1, y]);
  $("yearSel").innerHTML = [...years].sort().map((v) => `<option value="${v}" ${v === y ? "selected" : ""}>${v}</option>`).join("");
}
function renderWeekSel() {
  const wi = weekInfo(st.weekId);
  const nowId = getWeekId(new Date());
  $("weekSel").innerHTML = weeksOfYear(wi.year)
    .map((w) => {
      const has = st.yearIndex.has(w.weekId);
      const tag = w.weekId === nowId ? " · tuần này" : "";
      return `<option value="${w.weekId}" ${w.weekId === st.weekId ? "selected" : ""}>${has ? "● " : "○ "}${w.shortText}${tag}</option>`;
    })
    .join("");
}
function subscribeYear(year) {
  if (indexYear === year) return;
  indexYear = year;
  unYear && unYear();
  unYear = store.subscribeYearIndex(year, (m) => {
    st.yearIndex = m;
    renderWeekSel();
  });
}

// ---- Danh sách người được hiển thị (mặc định ẩn nhóm CBCC) ----
const visiblePersons = () => st.config.persons.filter((p) => p.kind !== "group" || st.showGroup);
function shownPersons() {
  return st.person === "all" ? visiblePersons() : st.config.persons.filter((p) => p.id === st.person);
}

// ---- Bộ lọc cá nhân ----
function renderChips() {
  const items = [{ id: "all", label: "Tất cả" }, ...visiblePersons().map((p) => ({ id: p.id, label: personLabel(p) }))];
  if (!items.some((i) => i.id === st.person)) st.person = "all";
  $("personChips").innerHTML = items
    .map((i) => `<button class="chip ${i.id === st.person ? "on" : ""}" data-p="${i.id}" role="tab">${escapeHtml(i.label)}</button>`)
    .join("");
}
$("personChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-p]");
  if (!b) return;
  st.person = b.dataset.p;
  writeHash();
  renderChips();
  render();
  b.scrollIntoView({ inline: "nearest", block: "nearest" });
});

// ---- Chế độ hiển thị ----
function renderSeg() {
  document.querySelectorAll("#viewSeg button").forEach((b) => b.classList.toggle("on", b.dataset.view === st.view));
}
$("viewSeg").addEventListener("click", (e) => {
  const b = e.target.closest("[data-view]");
  if (!b) return;
  st.view = b.dataset.view;
  localStorage.setItem("lctView", st.view);
  renderSeg();
  render();
});

// ---- Bản đầy đủ (buổi không có lịch ghi "Làm việc tại cơ quan", "Nghỉ") ----
$("groupChk").addEventListener("change", (e) => {
  st.showGroup = e.target.checked;
  renderChips();
  render();
});
$("fullChk").addEventListener("change", (e) => {
  st.full = e.target.checked;
  render();
});

// ---- Vẽ nội dung ----
let eff = {};
const txt = (date, s, pid) => eff[`${date}_${s}_${pid}`]?.text || "";
const isFill = (date, s, pid) => !!eff[`${date}_${s}_${pid}`]?.filler;
function sessBlock(label, cls, text, fill) {
  if (!text) return "";
  return `<div class="sess${fill ? " fill" : ""}"><span class="sl ${cls}">${label}</span><div class="sv">${sessionHtml(text)}</div></div>`;
}
function personCell(date, pid) {
  return sessBlock("Sáng", "", txt(date, "sang", pid), isFill(date, "sang", pid)) + sessBlock("Chiều", "c", txt(date, "chieu", pid), isFill(date, "chieu", pid));
}

function render() {
  if (!st.data) return;
  const wi = weekInfo(st.weekId);
  const today = todayStr();
  const persons = shownPersons();
  const single = persons.length === 1 && st.person !== "all";
  eff = effectiveCells(st.data.cells, st.config.persons, wi.days, st.full);
  let html = "";

  if (single) {
    const p = persons[0];
    html += `<div class="phead"><div class="pn">${escapeHtml(personLabel(p))}</div>${personSub(p) ? `<div class="pt" style="margin:0">${escapeHtml(personSub(p))}</div>` : ""}</div>`;
  }

  if (st.view === "table") {
    if (single) {
      const p = persons[0];
      html += `<div class="tbl-wrap"><table class="sched single"><thead><tr><th class="dc">Thời gian</th>${SESSIONS.map((s) => `<th>${s.label}</th>`).join("")}</tr></thead><tbody>`;
      html += wi.days
        .map((d) => `<tr class="${d.date === today ? "today" : ""}"><td class="dc">${d.label}<span class="d">${d.dmy}</span></td>${SESSIONS.map((s) => {
          const t = txt(d.date, s.key, p.id);
          return `<td data-ck="${d.date}|${p.id}" class="${isFill(d.date, s.key, p.id) ? "fill" : ""}">${t ? sessionHtml(t) : ""}</td>`;
        }).join("")}</tr>`)
        .join("");
      html += `</tbody></table></div>`;
    } else {
      html += `<div class="tbl-wrap"><table class="sched"><thead><tr><th class="dc">Thời gian</th>${persons
        .map((p) => `<th>${escapeHtml(personLabel(p))}${personSub(p) ? `<span class="s">${escapeHtml(personSub(p))}</span>` : ""}</th>`)
        .join("")}</tr></thead><tbody>`;
      html += wi.days
        .map((d) => `<tr class="${d.date === today ? "today" : ""}" id="row-${d.date}"><td class="dc">${d.label}<span class="d">${d.dmy}</span></td>${persons
          .map((p) => `<td data-ck="${d.date}|${p.id}">${personCell(d.date, p.id)}</td>`)
          .join("")}</tr>`)
        .join("");
      html += `</tbody></table></div>`;
    }
  } else {
    html += `<div class="cards ${single ? "" : "desk"}">`;
    html += wi.days
      .map((d) => {
        const isToday = d.date === today;
        const has = persons.some((p) => txt(d.date, "sang", p.id) || txt(d.date, "chieu", p.id));
        const head = `<div class="dhead"><span>${d.label}${isToday ? '<span class="badge">Hôm nay</span>' : ""}</span><span class="d">${d.dmy}</span></div>`;
        if (!has) return `<div class="dcard empty-day ${isToday ? "today" : ""}" id="card-${d.date}">${head.replace('class="d">', 'class="d">Chưa có lịch · ')}</div>`;
        const rows = persons
          .filter((p) => txt(d.date, "sang", p.id) || txt(d.date, "chieu", p.id))
          .map((p) => {
            const s = txt(d.date, "sang", p.id), c = txt(d.date, "chieu", p.id);
            const name = single ? "" : `<div class="pn">${escapeHtml(personLabel(p))}</div>${personSub(p) ? `<div class="pt">${escapeHtml(personSub(p))}</div>` : ""}`;
            const body = sessBlock("Sáng", "", s, isFill(d.date, "sang", p.id)) + sessBlock("Chiều", "c", c, isFill(d.date, "chieu", p.id));
            return `<div class="prow" data-ck="${d.date}|${p.id}">${name}${body}</div>`;
          })
          .join("");
        return `<div class="dcard ${isToday ? "today" : ""}" id="card-${d.date}">${head}${rows}</div>`;
      })
      .join("");
    html += `</div>`;
  }
  $("content").innerHTML = html;

  // Đánh dấu các ô vừa thay đổi
  if (st.changed && st.changed.size) {
    st.changed.forEach((ck) => document.querySelectorAll(`[data-ck="${ck}"]`).forEach((el) => {
      el.classList.remove("flash");
      void el.offsetWidth;
      el.classList.add("flash");
    }));
    st.changed = null;
  }
  // Lần đầu mở trên điện thoại: cuộn tới ngày hôm nay
  if (!st.firstScrollDone && st.view === "cards" && isMobile()) {
    st.firstScrollDone = true;
    const el = document.getElementById("card-" + today);
    if (el && wi.days[0].date !== today) setTimeout(() => window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 160, behavior: "smooth" }), 150);
  }
}

function renderHead() {
  const wi = weekInfo(st.weekId);
  $("weekTitle").textContent = wi.rangeText;
  const m = st.data?.meta;
  $("weekUpd").textContent = m?.updatedAt ? `Cập nhật: ${m.updatedAt.toLocaleString("vi-VN")}${m.updatedBy ? " · " + m.updatedBy : ""}` : "";
  $("noteBox").innerHTML = m?.note ? `<div class="note"><b>Thông báo:</b> ${escapeHtml(m.note)}</div>` : "";
  const any = st.data && Object.keys(st.data.cells).length;
  $("statusBox").innerHTML = st.data && !any ? `<div class="banner info">Chưa có lịch công tác cho tuần này.</div>` : "";
}

// ---- Chuyển tuần ----
function goWeek(id) {
  st.weekId = id;
  st.data = null;
  st.prevCells = null;
  writeHash();
  renderYearSel();
  subscribeYear(weekInfo(id).year);
  renderWeekSel();
  $("content").innerHTML = `<div class="loading"><div class="spin"></div>Đang tải lịch công tác…</div>`;
  renderHead();
  unWeek && unWeek();
  unWeek = store.subscribeWeek(
    id,
    (data) => {
      // Xác định các ô thay đổi so với lần trước (để làm nổi bật)
      if (st.prevCells) {
        const ch = new Set();
        const keys = new Set([...Object.keys(st.prevCells), ...Object.keys(data.cells)]);
        keys.forEach((k) => {
          if ((st.prevCells[k]?.text || "") !== (data.cells[k]?.text || "")) {
            const [date, , pid] = k.split("_");
            ch.add(`${date}|${pid}`);
          }
        });
        st.changed = ch;
        if (ch.size) toast(`Lịch vừa được cập nhật (${ch.size} mục).`, "info", 2600);
      }
      st.prevCells = data.cells;
      st.data = data;
      const live = store.caps.realtime ? `Trực tuyến · đồng bộ lúc ${timeHM(new Date())}` : `Cập nhật lúc ${timeHM(new Date())} · bấm để tải lại`;
      setLive(navigator.onLine && !data.fromCache ? "on" : "off", navigator.onLine ? live : "Ngoại tuyến · hiển thị dữ liệu đã lưu");
      renderHead();
      render();
    },
    (e) => {
      console.error(e);
      setLive("off", "Không kết nối được máy chủ dữ liệu");
      $("content").innerHTML = `<div class="banner error">Không tải được lịch công tác. Đề nghị kiểm tra kết nối mạng hoặc liên hệ quản trị viên.</div>`;
    }
  );
}
$("prevW").onclick = () => goWeek(shiftWeek(st.weekId, -1));
$("nextW").onclick = () => goWeek(shiftWeek(st.weekId, 1));
$("thisW").onclick = () => goWeek(getWeekId(new Date()));
$("weekSel").onchange = (e) => goWeek(e.target.value);
$("yearSel").onchange = (e) => {
  const y = Number(e.target.value);
  const nowId = getWeekId(new Date());
  goWeek(Number(nowId.split("-W")[0]) === y ? nowId : `${y}-W01`);
};

// ---- Xuất file ----
const dlg = $("exportDlg");
function currentModel() {
  const persons = shownPersons();
  const wi = weekInfo(st.weekId);
  const cells = effectiveCells(st.data?.cells || {}, st.config.persons, wi.days, $("optFull").checked);
  return buildModel({ config: st.config, wi, cells, persons, meta: st.data?.meta });
}
function exportOpts() {
  return { orientation: document.querySelector('input[name="orient"]:checked').value, formal: $("optFormal").checked };
}
$("exportBtn").onclick = () => {
  if (!st.data) return toast("Lịch đang tải, đề nghị chờ trong giây lát.");
  const orient = localStorage.getItem("lctOrient") || st.config.doc.orientation || "portrait";
  (orient === "landscape" ? $("oL") : $("oP")).checked = true;
  $("optFull").checked = st.full;
  const p = st.config.persons.find((x) => x.id === st.person);
  $("exportScope").textContent = `Phạm vi: ${weekInfo(st.weekId).rangeText}; ${p ? personLabel(p) : st.showGroup ? "Lãnh đạo Ban và CBCC thuộc Ban" : "Lãnh đạo Ban (không kèm CBCC; tích \"Hiện CBCC\" để kèm)"}.`;
  dlg.showModal();
};
dlg.addEventListener("click", (e) => { if (e.target.matches("[data-close]") || e.target === dlg) dlg.close(); });
document.querySelectorAll('input[name="orient"]').forEach((r) => r.addEventListener("change", () => localStorage.setItem("lctOrient", r.value)));
async function run(btn, fn) {
  btn.disabled = true;
  const t = btn.textContent;
  btn.textContent = "Đang xử lý…";
  try {
    await fn();
    dlg.close();
  } catch (e) {
    console.error(e);
    toast("Không xuất được file: " + e.message, "error", 5000);
  } finally {
    btn.disabled = false;
    btn.textContent = t;
  }
}
$("doPdf").onclick = (e) => run(e.currentTarget, () => exportPdf(currentModel(), exportOpts()));
$("doDocx").onclick = (e) => run(e.currentTarget, () => exportDocx(currentModel(), exportOpts()));
$("doPrint").onclick = () => { const o = exportOpts(); dlg.close(); setTimeout(() => printDoc(currentModel(), o), 50); };

window.addEventListener("hashchange", () => {
  const w = st.weekId;
  readHash();
  renderChips();
  renderSeg();
  if (st.weekId !== w) goWeek(st.weekId);
  else render();
});

// ---- Khởi động ----
readHash();
if (IS_DEMO) $("demoBanner").innerHTML = `<div class="demo">Đang ở chế độ chạy thử: dữ liệu chỉ lưu trên trình duyệt này. Điền URL ứng dụng Google Apps Script trong js/config.js để dùng chính thức.</div>`;
if (!store.caps.realtime) {
  $("footNote").textContent = "Lịch tự làm mới 2 phút một lần; bấm vào dòng trạng thái ở đầu trang để tải ngay.";
  const lv = document.querySelector(".mast .live");
  lv.style.cursor = "pointer";
  lv.title = "Tải lại lịch";
  lv.addEventListener("click", () => { setLive("", "Đang tải lại…"); store.refresh(); });
}
renderSeg();
store.subscribeConfig(
  (cfg) => {
    st.config = cfg;
    renderChips();
    render();
  },
  (e) => console.warn(e)
);
goWeek(st.weekId);
store.recordView();

// Khi để trang mở qua đêm: tự chuyển mốc "Hôm nay"
let lastDay = todayStr();
setInterval(() => {
  if (todayStr() !== lastDay) {
    const wasThisWeek = st.weekId === getWeekId(new Date(Date.now() - 86400000));
    lastDay = todayStr();
    if (wasThisWeek) goWeek(getWeekId(new Date()));
    else render();
  }
}, 60000);
