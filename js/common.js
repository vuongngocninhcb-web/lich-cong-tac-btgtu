// ============================================================================
// common.js — Hàm dùng chung: ngày, tuần (ISO 8601, tuần bắt đầu Thứ Hai),
// định dạng nội dung, danh mục.
// ============================================================================
import { DEFAULT_CONFIG } from "./config.js?v=10";

export const WEEKDAYS = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ Nhật"];
export const SESSIONS = [
  { key: "sang", label: "Sáng" },
  { key: "chieu", label: "Chiều" },
];
export const ROLES = {
  admin: "Quản trị",
  lanhdao: "Lãnh đạo Ban",
  vanphong: "Lãnh đạo Văn phòng",
};

export const pad2 = (n) => String(n).padStart(2, "0");
export const toDateStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function fromDateStr(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
export function formatDMY(d) {
  if (typeof d === "string") d = fromDateStr(d);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function formatDM(d) {
  if (typeof d === "string") d = fromDateStr(d);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
}
export function getMonday(date) {
  const d = new Date(date);
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  d.setHours(0, 0, 0, 0);
  return d;
}
function isoParts(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
}
export function getWeekId(date) {
  const { year, week } = isoParts(date);
  return `${year}-W${pad2(week)}`;
}
export function weekIdToMonday(weekId) {
  const [y, w] = weekId.split("-W").map(Number);
  const monday = getMonday(new Date(y, 0, 4));
  monday.setDate(monday.getDate() + (w - 1) * 7);
  return monday;
}
export function shiftWeek(weekId, n) {
  const m = weekIdToMonday(weekId);
  m.setDate(m.getDate() + n * 7);
  return getWeekId(m);
}
export function todayStr() {
  return toDateStr(new Date());
}
// Thông tin đầy đủ của một tuần
export function weekInfo(weekId) {
  const monday = weekIdToMonday(weekId);
  const [year, week] = weekId.split("-W").map(Number);
  const days = WEEKDAYS.map((label, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return { date: toDateStr(d), label, dmy: formatDMY(d), dm: formatDM(d) };
  });
  return {
    weekId, year, week,
    startDate: days[0].date, endDate: days[6].date,
    days,
    rangeText: `Tuần ${week}, từ ngày ${days[0].dmy} đến ngày ${days[6].dmy}`,
    shortText: `Tuần ${pad2(week)} (${days[0].dm} - ${days[6].dmy})`,
  };
}
// Danh sách các tuần của một năm ISO
export function weeksOfYear(year) {
  const out = [];
  let id = `${year}-W01`;
  while (Number(id.split("-W")[0]) === year) {
    out.push(weekInfo(id));
    id = shiftWeek(id, 1);
  }
  return out;
}

// Khoá một ô lịch: ngày + buổi + người
export const cellKey = (date, session, personId) => `${date}_${session}_${personId}`;
export const cellDocId = (weekId, date, session, personId) => `${weekId}_${cellKey(date, session, personId)}`;

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Tách nội dung một buổi thành các dòng; tự tách phần "Tối: ..." xuống dòng riêng
export function splitLines(text) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  const out = [];
  raw.split(/\n+/).forEach((line) => {
    const segs = line.split(/\s*(?=\bTối\s*:)/);
    segs.forEach((s) => {
      const t = s.trim();
      if (!t) return;
      const m = t.match(/^Tối\s*:\s*(.*)$/s);
      if (m) out.push({ label: "Tối:", text: m[1] });
      else out.push({ label: "", text: t });
    });
  });
  return out;
}
export function sessionHtml(text) {
  return splitLines(text)
    .map((l) => {
      if (!l.label && /^Địa điểm\s*:/.test(l.text)) return `<div class="ln place">${escapeHtml(l.text)}</div>`;
      const sub = !l.label && /^(Chủ trì|Thành phần)\s*:/.test(l.text);
      // Thời gian ở đầu dòng (VD 08h00-12h00, 14h00, 7 giờ 30) in đậm màu xanh
      const m = !sub && l.text.match(/^(\d{1,2}\s*(?:h|giờ|g)\s*\d{0,2}(?:\s*phút)?(?:\s*[-–]\s*\d{1,2}\s*(?:h|giờ|g)\s*\d{0,2}(?:\s*phút)?)?)(\s*:?)/i);
      const body = m ? `<span class="tm">${escapeHtml(m[1])}</span>${escapeHtml(m[2] + l.text.slice(m[0].length))}` : escapeHtml(l.text);
      return `<div class="ln${sub ? " sub" : ""}">${l.label ? `<b>${l.label}</b> ` : ""}${body}</div>`;
    })
    .join("");
}

export function mergeConfig(data) {
  const base = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  if (!data) return base;
  return {
    persons: Array.isArray(data.persons) && data.persons.length ? data.persons : base.persons,
    org: { ...base.org, ...(data.org || {}) },
    doc: { ...base.doc, ...(data.doc || {}) },
  };
}
export function personLabel(p) {
  return p.name ? p.name : p.title || "(chưa đặt tên)";
}
export function personSub(p) {
  return p.name ? p.title || "" : "";
}

export function debounce(fn, ms) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}
export function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.dataset.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Không tải được thư viện: " + src));
    document.head.appendChild(s);
  });
}
export function toast(msg, type = "info", ms = 3200) {
  let box = document.getElementById("toastBox");
  if (!box) {
    box = document.createElement("div");
    box.id = "toastBox";
    document.body.appendChild(box);
  }
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.classList.add("out"), ms);
  setTimeout(() => el.remove(), ms + 400);
}
export function timeHM(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

// Nội dung mặc định khi Lãnh đạo Ban không có lịch (chỉ hiện ở "bản đầy đủ")
export const DEFAULT_TEXT = "Làm việc tại cơ quan";
export const WEEKEND_TEXT = "Nghỉ";
export const isFiller = (t) => {
  const x = String(t || "").trim().replace(/\.$/, "");
  return x === DEFAULT_TEXT || x === WEEKEND_TEXT;
};
/**
 * Trả về nội dung các ô để hiển thị, xuất file.
 * full = false: bỏ các ô chỉ ghi "Làm việc tại cơ quan"/"Nghỉ" (để trống).
 * full = true : ô trống của Lãnh đạo Ban ghi "Làm việc tại cơ quan" (Thứ Hai - Thứ Sáu), "Nghỉ" (Thứ Bảy, Chủ Nhật).
 */
// Bỏ phần "Chủ trì: ..." trong nội dung đã lưu (chỉ hiển thị thời gian, nội dung, địa điểm)
export function stripChuTri(text) {
  return String(text || "")
    .split("\n")
    .map((l) => l.replace(/(^|\.\s+)Chủ trì\s*:\s*[^.\n]*\.?\s*/i, "$1").trim())
    .filter(Boolean)
    .join("\n");
}
export function effectiveCells(cells, persons, days, full) {
  const out = {};
  Object.entries(cells || {}).forEach(([k, v]) => { if (!isFiller(v.text)) out[k] = { ...v, text: stripChuTri(v.text) }; });
  if (full) {
    days.forEach((d, i) => persons.forEach((p) => {
      if (p.kind === "group") return;
      SESSIONS.forEach((s) => {
        const k = `${d.date}_${s.key}_${p.id}`;
        if (!out[k]) out[k] = { text: i >= 5 ? WEEKEND_TEXT : DEFAULT_TEXT, filler: true };
      });
    }));
  }
  return out;
}
