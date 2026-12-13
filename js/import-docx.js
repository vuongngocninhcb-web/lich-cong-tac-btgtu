// ============================================================================
// import-docx.js — Đọc bảng lịch công tác từ file Word (.docx) theo mẫu
// "Thời gian | Người 1 | Người 2 | ...", mỗi hàng là một ngày (Thứ Hai ...
// Chủ Nhật), trong ô ghi "Sáng: ...", "Chiều: ...", "Tối: ...".
// Chỉ đọc và trả kết quả để điền vào ô nhập; người nhập xem lại rồi mới Lưu.
// ============================================================================
import { loadScript, fromDateStr, toDateStr, getMonday } from "./common.js?v=10";

const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

const kids = (el, name) => [...el.children].filter((c) => c.localName === name && c.namespaceURI === W);
function paraText(p) {
  let s = "";
  const walk = (n) => {
    for (const c of n.children) {
      if (c.namespaceURI === W && c.localName === "t") s += c.textContent;
      else if (c.namespaceURI === W && c.localName === "tab") s += " ";
      else if (c.namespaceURI === W && c.localName === "br") s += "\n";
      else walk(c);
    }
  };
  walk(p);
  return s;
}
const cellParas = (tc) => kids(tc, "p").map(paraText).flatMap((t) => t.split("\n"));

const E = "(?![\\p{L}\\d])";
const DAY_RE = ["th[ứu]\\s*(hai|2)", "th[ứu]\\s*(ba|3)", "th[ứu]\\s*(t[ưu]|4)", "th[ứu]\\s*(n[ăa]m|5)", "th[ứu]\\s*(s[áa]u|6)", "th[ứu]\\s*(b[ảa]y|7)", "ch[ủu]\\s*nh[ậa]t"].map((s) => new RegExp(s + E, "iu"));
const dayIndex = (t) => {
  const n = String(t).normalize("NFC");
  return DAY_RE.findIndex((re) => re.test(n));
};

// Tách nội dung một ô thành Sáng / Chiều (phần "Tối:" ghép vào cuối buổi Chiều)
export function splitSessions(paras) {
  const lines = paras.map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out = { sang: [], chieu: [] };
  let cur = null, saw = false;
  const pre = [], toi = [];
  for (const l of lines) {
    let m;
    if ((m = l.match(/^s[áa]ng\s*:?\s*(.*)$/i))) { cur = "sang"; saw = true; if (m[1]) out.sang.push(m[1]); continue; }
    if ((m = l.match(/^chi[ềe]u\s*:?\s*(.*)$/i))) { cur = "chieu"; saw = true; if (m[1]) out.chieu.push(m[1]); continue; }
    if ((m = l.match(/^t[ốo]i\s*:?\s*(.*)$/i))) { cur = "toi"; saw = true; if (m[1]) toi.push(m[1]); continue; }
    if (cur === "toi") toi.push(l);
    else if (cur) out[cur].push(l);
    else pre.push(l);
  }
  if (!saw) {
    const all = pre.join("\n");
    return { sang: all, chieu: all };
  }
  if (pre.length) out.sang.unshift(...pre);
  if (toi.length) out.chieu.push("Tối: " + toi.join(" "));
  return { sang: out.sang.join("\n"), chieu: out.chieu.join("\n") };
}

export async function parseDocx(file) {
  await loadScript(JSZIP_URL);
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const entry = zip.file("word/document.xml");
  if (!entry) throw new Error("Không đọc được nội dung file Word.");
  const xml = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
  const body = xml.getElementsByTagNameNS(W, "body")[0];
  const warnings = [];

  // Ngày bắt đầu tuần trong tiêu đề, VD "(Tuần 50, từ ngày 07/12/2026 đến ngày 13/12/2026)"
  let monday = null;
  for (const p of xml.getElementsByTagNameNS(W, "p")) {
    const m = paraText(p).match(/t[ừu]\s*ngày\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
    if (m) {
      monday = toDateStr(getMonday(fromDateStr(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`)));
      break;
    }
  }

  // Chọn bảng có nhiều hàng chứa tên thứ trong tuần nhất
  let best = null, bestScore = 0;
  for (const t of body.getElementsByTagNameNS(W, "tbl")) {
    const rows = kids(t, "tr").map((tr) => kids(tr, "tc").map(cellParas));
    const score = rows.filter((r) => r[0] && dayIndex(r[0].join(" ")) >= 0).length;
    if (score > bestScore) { best = rows; bestScore = score; }
  }
  if (!best) throw new Error("Không tìm thấy bảng lịch công tác (cột đầu là Thứ Hai ... Chủ Nhật) trong file.");

  const firstDayRow = best.findIndex((r) => r[0] && dayIndex(r[0].join(" ")) >= 0);
  const header = firstDayRow > 0 ? best[firstDayRow - 1].slice(1).map((ps) => ps.join(" ").replace(/\s+/g, " ").trim()) : [];
  const days = [];
  let lastIdx = -1;
  for (let i = firstDayRow; i < best.length; i++) {
    const row = best[i];
    let di = dayIndex((row[0] || []).join(" "));
    if (di < 0) {
      // Hàng tiếp nối của cùng một ngày (ô ngày bị gộp)
      if (lastIdx < 0) continue;
      di = lastIdx;
    }
    lastIdx = di;
    const cols = row.slice(1).map(splitSessions);
    const ex = days.find((d) => d.index === di);
    if (ex) cols.forEach((c, j) => {
      if (!ex.cols[j]) ex.cols[j] = c;
      else { ex.cols[j].sang = [ex.cols[j].sang, c.sang].filter(Boolean).join("\n"); ex.cols[j].chieu = [ex.cols[j].chieu, c.chieu].filter(Boolean).join("\n"); }
    });
    else days.push({ index: di, cols });
  }
  if (!monday) warnings.push("Không xác định được ngày của tuần trong file; dữ liệu được điền vào tuần đang mở.");
  if (days.length < 5) warnings.push(`Chỉ đọc được ${days.length} ngày trong bảng; đề nghị kiểm tra lại.`);
  return { monday, header, days, warnings };
}
