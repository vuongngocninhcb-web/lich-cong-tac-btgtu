// ============================================================================
// import-program.js — Nạp "Chương trình công tác cơ quan" xuất từ hệ thống
// điều hành (PDF hoặc Word), dạng bảng:
//     THỜI GIAN | BUỔI SÁNG | BUỔI CHIỀU
// Mỗi hàng là một ngày; trong ô có nhiều sự kiện, mỗi sự kiện gồm:
//     08h00-12h00: Nội dung ...
//     • Chủ trì: ...   • Địa điểm: ...   • Thành phần nội bộ: Đồng chí A, đồng chí B
// Sự kiện được xếp vào cột của từng Lãnh đạo Ban theo họ tên trong danh mục;
// người không có trong danh mục được xếp vào nhóm CBCC. Lãnh đạo Ban không có
// sự kiện trong buổi nào được ghi "Làm việc tại cơ quan" (Thứ Hai đến Thứ Sáu)
// hoặc "Nghỉ" (Thứ Bảy, Chủ Nhật).
// ============================================================================
import { loadScript, fromDateStr, toDateStr, getMonday, pad2 } from "./common.js?v=10";

const PDFJS_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const PDFJS_WORKER = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
export { DEFAULT_TEXT, WEEKEND_TEXT } from "./common.js?v=10";

const NFC = (s) => String(s || "").normalize("NFC");
const TIME_RE = /^\s*(\d{1,2}\s*[hg:]\s*\d{0,2}|cả ngày|cả buổi)/i;
const BULLET_RE = /^\s*[•●▪◦·\-–]\s*/;
const KEY_RE = /^(chủ trì|địa điểm|thành phần(?: nội bộ)?|thành phần tham dự|chuẩn bị|ghi chú)\s*:\s*/i;

// ---------------------------------------------------------------------------
// Tách các dòng của một ô (một buổi, một ngày) thành danh sách sự kiện
// lines: [{ t: "chữ", gap: true nếu cách dòng trước một khoảng trống }]
// ---------------------------------------------------------------------------
export function eventsFromLines(lines) {
  const evs = [];
  let cur = null, lastKey = null;
  const start = () => { cur = { title: "", fields: {} }; lastKey = null; evs.push(cur); };
  for (const { t: raw, gap } of lines) {
    const t = NFC(raw).replace(/\s+/g, " ").trim();
    if (!t) continue;
    const isBullet = BULLET_RE.test(t);
    const body = t.replace(BULLET_RE, "");
    const km = body.match(KEY_RE);
    if (km) {
      if (!cur) start();
      lastKey = km[1].toLowerCase().startsWith("thành phần") ? "thanhPhan" : km[1].toLowerCase().startsWith("chủ trì") ? "chuTri" : km[1].toLowerCase().startsWith("địa điểm") ? "diaDiem" : "khac";
      cur.fields[lastKey] = ((cur.fields[lastKey] || "") + " " + body.slice(km[0].length)).trim();
      continue;
    }
    const newEvent = !cur || TIME_RE.test(body) || (gap && (lastKey || cur.title)) || (isBullet && !lastKey && cur.title && false);
    if (newEvent) {
      start();
      cur.title = body;
    } else if (lastKey) {
      cur.fields[lastKey] = (cur.fields[lastKey] + " " + body).trim();
    } else {
      cur.title = (cur.title + " " + body).trim();
    }
  }
  return evs.filter((e) => e.title || Object.keys(e.fields).length).map(finishEvent);
}
function cleanTitle(s) {
  // Bỏ ghi chú kỹ thuật in hoa trong ngoặc, VD "(GỬI LẦN 2 BẢN ĐÚNG)"
  return s
    .replace(/\s*\(([^()]{6,})\)/g, (m, inner) => (/\p{Lu}{2,}/u.test(inner) && inner === inner.toUpperCase() && /\s/.test(inner.trim()) && !/\p{Ll}/u.test(inner) ? "" : m))
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}
function finishEvent(e) {
  const members = (e.fields.thanhPhan || "")
    .split(/[,;]|\s+và\s+/i)
    .map((s) => s.replace(/^\s*(đồng chí|đ\/c|đc)\s+/i, "").replace(/[.;]+$/, "").trim())
    .filter(Boolean);
  return { title: cleanTitle(e.title), chuTri: e.fields.chuTri || "", diaDiem: e.fields.diaDiem || "", thanhPhan: e.fields.thanhPhan || "", members };
}

// ---------------------------------------------------------------------------
// PDF: đọc chữ kèm toạ độ và các đường kẻ ngang của bảng (pdf.js)
// ---------------------------------------------------------------------------
let pdfjsP = null;
export async function getPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import(PDFJS_URL).then((m) => {
      m.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      return m;
    });
  }
  return pdfjsP;
}
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

async function horizontalLines(pdfjs, page, H, W) {
  const out = [];
  try {
    const ol = await page.getOperatorList();
    const O = pdfjs.OPS;
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], a = ol.argsArray[i];
      if (fn === O.save) stack.push(ctm.slice());
      else if (fn === O.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
      else if (fn === O.transform) ctm = mul(ctm, a);
      else if (fn === O.constructPath) {
        const mm = a && a[2];
        if (!mm || mm.length < 4 || !isFinite(mm[0])) continue;
        const p1 = apply(ctm, mm[0], mm[1]), p2 = apply(ctm, mm[2], mm[3]);
        const x0 = Math.min(p1[0], p2[0]), x1 = Math.max(p1[0], p2[0]);
        const y0 = Math.min(p1[1], p2[1]), y1 = Math.max(p1[1], p2[1]);
        if (y1 - y0 <= 2.5 && x1 - x0 >= W * 0.04) out.push({ y: H - (y0 + y1) / 2, x0, x1 });
      }
    }
  } catch (_) {}
  // Gom các đoạn kẻ cùng toạ độ y (bảng thường kẻ từng ô)
  out.sort((a, b) => a.y - b.y);
  const merged = [];
  for (const l of out) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.y - l.y) < 2) { last.x0 = Math.min(last.x0, l.x0); last.x1 = Math.max(last.x1, l.x1); }
    else merged.push({ ...l });
  }
  return merged;
}

export async function readPdf(file) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const H = vp.height, W = vp.width;
    const tc = await page.getTextContent();
    const items = tc.items
      .filter((it) => it.str !== undefined && it.str.trim() !== "")
      .map((it) => {
        const fs = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
        return { x: it.transform[4], w: it.width, y: H - it.transform[5] - fs * 0.35, fs, s: it.str };
      });
    pages.push({ H, W, items, lines: await horizontalLines(pdfjs, page, H, W) });
  }
  return pages;
}

// Gom các mảnh chữ cùng một dòng
export function toLines(items) {
  const sorted = items.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const it of sorted) {
    const r = rows.find((r) => Math.abs(r.y - it.y) < Math.max(2.5, it.fs * 0.35));
    if (r) r.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows
    .map((r) => {
      r.items.sort((a, b) => a.x - b.x);
      let t = "", end = null;
      for (const it of r.items) {
        if (end !== null && it.x - end > it.fs * 0.15 && !/\s$/.test(t) && !/^\s/.test(it.s)) t += " ";
        t += it.s;
        end = it.x + it.w;
      }
      return { y: r.y, x: r.items[0].x, t: NFC(t) };
    })
    .sort((a, b) => a.y - b.y);
}

const DATE_RE = /(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{4}))?/;

export async function parseProgramPdf(file) {
  const pages = await readPdf(file);
  const all = pages.flatMap((p, i) => p.items.map((it) => ({ ...it, page: i })));
  const hdrS = all.find((it) => /BUỔI\s*SÁNG/i.test(NFC(it.s)));
  const hdrC = all.find((it) => /BUỔI\s*CHIỀU/i.test(NFC(it.s)));
  if (!hdrS || !hdrC) throw new Error('Không thấy tiêu đề cột "BUỔI SÁNG", "BUỔI CHIỀU" trong file PDF.');
  // Ranh giới cột: các giờ bắt đầu sự kiện buổi sáng nằm sát mép trái cột sáng,
  // buổi chiều nằm sát mép trái cột chiều. Tiêu đề căn giữa không đủ tin cậy vì
  // cột chiều thường rộng hơn tiêu đề.
  const timeItems = all.filter((it) => it.x > hdrS.x * 0.5 && TIME_RE.test(NFC(it.s)) && !(it.page === hdrS.page && it.y < hdrS.y + 6));
  const tx = timeItems.map((it) => it.x).sort((a, b) => a - b);
  const leftX = tx.length ? tx[0] : hdrS.x * 0.5;
  const rightCand = tx.filter((x) => x > leftX + 40);
  const mid = rightCand.length ? rightCand[0] - 6 : (hdrS.x + hdrS.w / 2 + hdrC.x + hdrC.w / 2) / 2;

  // Năm và ngày đầu tuần từ dòng "Tuần 47 (Từ ngày 16/11/2026 đến ngày 22/11/2026)"
  const headText = toLines(pages[0].items.filter((it) => it.y < hdrS.y + 2)).map((l) => l.t).join(" ");
  const wm = headText.match(/t[ừu]\s*ngày\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  const tuan = (headText.match(/tuần\s*(\d{1,2})/i) || [])[1];

  // Vị trí bắt đầu cột Buổi sáng: dòng mở đầu sự kiện (giờ) nằm trái nhất
  const contentItems = all.filter((it) => !(it.page === hdrS.page && it.y < hdrS.y + 6));
  const timeXs = contentItems.filter((it) => it.x < mid && TIME_RE.test(NFC(it.s))).map((it) => it.x);
  const sangX = timeXs.length ? Math.min(...timeXs) : hdrS.x * 0.5;
  const colOf = (it) => (it.x < sangX - 6 ? 0 : it.x < mid ? 1 : 2);

  // Chia các hàng (ngày) theo đường kẻ ngang của bảng
  let segs = [];
  pages.forEach((p, pi) => {
    const top = pi === hdrS.page ? hdrS.y + 6 : 0;
    const ys = p.lines.filter((l) => l.y > top && l.x1 - l.x0 > p.W * 0.3).map((l) => l.y);
    const items = p.items.filter((it) => !(pi === hdrS.page && it.y < hdrS.y + 6) && !/BUỔI\s*(SÁNG|CHIỀU)|^THỜI\s*$|^GIAN\s*$/i.test(NFC(it.s).trim()));
    if (!ys.length) {
      segs.push({ page: pi, items, first: true, last: true, noLines: true });
      return;
    }
    const bounds = [top, ...ys, p.H + 1];
    const pageSegs = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const its = items.filter((it) => it.y >= bounds[i] && it.y < bounds[i + 1]);
      if (its.length) pageSegs.push({ page: pi, items: its });
    }
    pageSegs.forEach((s, i) => { s.first = i === 0; s.last = i === pageSegs.length - 1; });
    segs.push(...pageSegs);
  });
  // Ghép phần hàng bị ngắt sang trang sau (phần không có ngày tháng)
  const hasDate = (s) => s.items.some((it) => colOf(it) === 0 && DATE_RE.test(NFC(it.s)));
  const merged = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    s.chunks = [s];
    if (!hasDate(s) && s.first && merged.length && s.page > merged[merged.length - 1].page) {
      merged[merged.length - 1].chunks.push(s);
      continue;
    }
    merged.push(s);
  }
  // Phần không có ngày ở cuối trang: nối vào hàng ở đầu trang sau
  const rows = [];
  for (let i = 0; i < merged.length; i++) {
    const s = merged[i];
    const dated = s.chunks.some(hasDate);
    if (!dated && i + 1 < merged.length) { merged[i + 1].chunks.unshift(...s.chunks); continue; }
    rows.push(s);
  }

  const warnings = [];
  const year = wm ? Number(wm[3]) : new Date().getFullYear();
  const days = [];
  rows.forEach((r) => {
    const cols = [[], [], []];
    let yOff = 0;
    r.chunks.forEach((c) => {
      const base = c.page * 10000;
      c.items.forEach((it) => cols[colOf(it)].push({ ...it, y: it.y + base + yOff }));
    });
    const label = toLines(cols[0]).map((l) => l.t).join(" ");
    const dm = label.match(DATE_RE);
    if (!dm) return;
    const date = `${dm[3] || year}-${pad2(dm[2])}-${pad2(dm[1])}`;
    const sess = [1, 2].map((ci) => {
      const ls = toLines(cols[ci]);
      const L = medianGap(ls);
      return eventsFromLines(ls.map((l, i) => ({ t: l.t, gap: i > 0 && l.y - ls[i - 1].y > L * 1.6 && l.y - ls[i - 1].y < 5000 })));
    });
    days.push({ date, sang: sess[0], chieu: sess[1] });
  });
  if (!days.length) throw new Error("Không đọc được hàng ngày nào trong bảng.");
  const monday = wm ? toDateStr(getMonday(fromDateStr(`${wm[3]}-${pad2(wm[2])}-${pad2(wm[1])}`))) : toDateStr(getMonday(fromDateStr(days[0].date)));
  return { monday, week: tuan ? Number(tuan) : null, days, warnings };
}
function medianGap(ls) {
  const g = [];
  for (let i = 1; i < ls.length; i++) { const d = ls[i].y - ls[i - 1].y; if (d > 3 && d < 60) g.push(d); }
  if (!g.length) return 15;
  g.sort((a, b) => a - b);
  return g[Math.floor(g.length / 2)];
}

// ---------------------------------------------------------------------------
// Word (.docx) cùng dạng "THỜI GIAN | BUỔI SÁNG | BUỔI CHIỀU"
// ---------------------------------------------------------------------------
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const kids = (el, name) => [...el.children].filter((c) => c.localName === name && c.namespaceURI === W_NS);
function pText(p) {
  let s = "";
  const walk = (n) => { for (const c of n.children) { if (c.namespaceURI === W_NS && c.localName === "t") s += c.textContent; else if (c.namespaceURI === W_NS && (c.localName === "br" || c.localName === "cr")) s += "\n"; else if (c.namespaceURI === W_NS && c.localName === "tab") s += " "; else walk(c); } };
  walk(p);
  return s;
}
export async function parseProgramDocx(file) {
  await loadScript(JSZIP_URL);
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const xml = new DOMParser().parseFromString(await zip.file("word/document.xml").async("string"), "application/xml");
  const allText = [...xml.getElementsByTagNameNS(W_NS, "p")].map(pText).join("\n");
  const wm = allText.match(/t[ừu]\s*ngày\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i);
  const tuan = (allText.match(/tuần\s*(\d{1,2})/i) || [])[1];
  const year = wm ? Number(wm[3]) : new Date().getFullYear();
  let tbl = null;
  for (const t of xml.getElementsByTagNameNS(W_NS, "tbl")) {
    const txt = [...t.getElementsByTagNameNS(W_NS, "t")].map((x) => x.textContent).join(" ");
    if (/SÁNG/i.test(txt) && /CHIỀU/i.test(txt)) { tbl = t; break; }
  }
  if (!tbl) return null; // không phải dạng chương trình công tác
  const days = [];
  for (const tr of kids(tbl, "tr")) {
    const tcs = kids(tr, "tc");
    if (tcs.length < 3) continue;
    const label = kids(tcs[0], "p").map(pText).join(" ");
    const dm = label.match(DATE_RE);
    if (!dm) continue;
    const toLinesD = (tc) => {
      const out = [];
      let blank = false;
      kids(tc, "p").forEach((p) => pText(p).split("\n").forEach((t) => { if (!t.trim()) { blank = true; return; } out.push({ t, gap: blank }); blank = false; }));
      return out;
    };
    const date = `${dm[3] || year}-${pad2(dm[2])}-${pad2(dm[1])}`;
    const ex = days.find((d) => d.date === date);
    const s = eventsFromLines(toLinesD(tcs[1])), c = eventsFromLines(toLinesD(tcs[2]));
    if (ex) { ex.sang.push(...s); ex.chieu.push(...c); } else days.push({ date, sang: s, chieu: c });
  }
  if (!days.length) return null;
  const monday = wm ? toDateStr(getMonday(fromDateStr(`${wm[3]}-${pad2(wm[2])}-${pad2(wm[1])}`))) : toDateStr(getMonday(fromDateStr(days[0].date)));
  return { monday, week: tuan ? Number(tuan) : null, days, warnings: [] };
}

// ---------------------------------------------------------------------------
// Chuyển chương trình công tác thành nội dung từng ô của lịch
// ---------------------------------------------------------------------------
export const normName = (s) =>
  NFC(s).toLowerCase().replace(/^\s*(đ\/c|đồng chí|đc)\.?\s+/i, "").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();

function eventText(e, extraMembers) {
  const lines = [e.title];
  const sub = [];
  if (e.diaDiem) sub.push(`Địa điểm: ${e.diaDiem.replace(/[.;]+$/, "")}`);
  if (sub.length) lines.push(sub.join(". ") + ".");
  if (extraMembers) lines.push(`Thành phần: ${extraMembers}.`);
  return lines.join("\n");
}

/**
 * program: kết quả parseProgramPdf/parseProgramDocx
 * persons: danh mục; weekDays: weekInfo(...).days
 * Trả về { cells: {date_session_pid: text}, matched: Map pid->số sự kiện, others: Set tên, events }
 */
export function programToCells(program, persons, weekDays, opts = {}) {
  const leaders = persons.filter((p) => p.kind !== "group" && p.name);
  const group = persons.find((p) => p.kind === "group");
  const byName = leaders.map((p) => ({ p, n: normName(p.name) })).filter((x) => x.n);
  const cells = {};
  const matched = new Map();
  const others = new Set();
  let events = 0;
  const add = (date, s, pid, text) => {
    const k = `${date}_${s}_${pid}`;
    cells[k] = cells[k] ? cells[k] + "\n" + text : text;
  };
  for (const d of program.days) {
    for (const s of ["sang", "chieu"]) {
      for (const e of d[s]) {
        events++;
        const rest = [];
        const hit = new Set();
        for (const m of e.members) {
          const nm = normName(m);
          const f = byName.find((x) => x.n === nm || (nm.length > 6 && (x.n.endsWith(" " + nm) || nm.endsWith(" " + x.n))));
          if (f) hit.add(f.p.id);
          else rest.push(m);
        }
        hit.forEach((pid) => { add(d.date, s, pid, eventText(e)); matched.set(pid, (matched.get(pid) || 0) + 1); });
        if (group && (rest.length || !hit.size)) {
          rest.forEach((r) => others.add(r));
          add(d.date, s, group.id, eventText(e, rest.length ? rest.map((r) => "đồng chí " + r).join(", ") : ""));
        }
      }
    }
  }
  // Buổi không có lịch để trống; "Làm việc tại cơ quan"/"Nghỉ" chỉ hiện ở bản đầy đủ
  return { cells, matched, others, events, leaders, group };
}

export async function parseProgramFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return parseProgramPdf(file);
  if (name.endsWith(".docx")) return parseProgramDocx(file);
  throw new Error("Chỉ hỗ trợ file .pdf hoặc .docx.");
}
