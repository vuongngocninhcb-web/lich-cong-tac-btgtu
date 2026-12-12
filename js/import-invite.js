// ============================================================================
// import-invite.js — Đọc giấy mời, công văn mời, kế hoạch, thông báo...
// (PDF, Word .docx, ảnh chụp/scan) và tự nhận diện: ngày, giờ, địa điểm,
// nội dung, chủ trì. Người nhập kiểm tra lại, chọn Lãnh đạo Ban tham dự rồi lưu.
// Nhận diện theo cách viết thông dụng của văn bản hành chính; kết quả luôn
// hiển thị để người nhập sửa trước khi lưu.
// ============================================================================
import { loadScript, pad2 } from "./common.js?v=5";
import { getPdfjs, readPdf, toLines } from "./import-program.js?v=5";

const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const TESS_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const TESS_OPTS = {
  workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
  corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1",
  langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/vie@1.0.0/4.0.0_best_int",
};
const NFC = (s) => String(s || "").normalize("NFC");

// ---------------------------------------------------------------------------
// 1. Lấy chữ từ file
// ---------------------------------------------------------------------------
async function ocrCanvases(canvases, onProgress) {
  await loadScript(TESS_URL);
  const worker = await window.Tesseract.createWorker("vie", 1, {
    ...TESS_OPTS,
    logger: (m) => onProgress && m.status === "recognizing text" && onProgress(`Đang nhận dạng chữ (OCR) ${Math.round(m.progress * 100)}%`),
  });
  const out = [];
  try {
    for (const c of canvases) {
      const { data } = await worker.recognize(c);
      out.push(...data.text.split(/\n/));
    }
  } finally {
    await worker.terminate();
  }
  return out;
}
async function pdfToCanvases(file, maxPages = 4) {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const list = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 2.2 });
    const c = document.createElement("canvas");
    c.width = vp.width;
    c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    list.push(c);
  }
  return list;
}
async function imageToCanvas(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Không mở được ảnh.")); i.src = url; });
    const scale = Math.min(1, 3000 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
function pText(p) {
  let s = "";
  const walk = (n) => { for (const c of n.children) { if (c.namespaceURI === W_NS && c.localName === "t") s += c.textContent; else if (c.namespaceURI === W_NS && (c.localName === "br" || c.localName === "cr")) s += "\n"; else if (c.namespaceURI === W_NS && c.localName === "tab") s += " "; else walk(c); } };
  walk(p);
  return s;
}
async function docxLines(file) {
  await loadScript(JSZIP_URL);
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const xml = new DOMParser().parseFromString(await zip.file("word/document.xml").async("string"), "application/xml");
  const body = xml.getElementsByTagNameNS(W_NS, "body")[0];
  const lines = [];
  // Bảng tiêu đề (tên cơ quan | quốc hiệu) đọc theo từng ô để không trộn hai cột
  const walk = (el) => {
    for (const c of el.children) {
      if (c.namespaceURI !== W_NS) continue;
      if (c.localName === "p") lines.push(...pText(c).split("\n"));
      else if (c.localName === "tbl" || c.localName === "tr" || c.localName === "tc" || c.localName === "sdt" || c.localName === "sdtContent") walk(c);
    }
  };
  walk(body);
  return lines;
}

/** Trả về { lines: [chuỗi], ocr: boolean } */
export async function extractText(file, onProgress) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".docx")) return { lines: await docxLines(file), ocr: false };
  if (name.endsWith(".pdf")) {
    const pages = await readPdf(file);
    // Tách các cột trên cùng một dòng (VD tên cơ quan | quốc hiệu) khi cách nhau xa
    const lines = pages.flatMap((p) => {
      const out = [];
      toLines(p.items).forEach((l) => {
        const row = p.items.filter((it) => Math.abs(it.y - l.y) < Math.max(2.5, it.fs * 0.35)).sort((a, b) => a.x - b.x);
        let cur = [], end = null;
        const flush = () => { if (cur.length) out.push(toLines(cur).map((x) => x.t).join(" ")); cur = []; };
        row.forEach((it) => { if (end !== null && it.x - end > it.fs * 3) flush(); cur.push({ ...it, y: l.y }); end = it.x + it.w; });
        flush();
      });
      return out;
    });
    const chars = lines.join("").replace(/\s/g, "").length;
    if (chars > 80) return { lines, ocr: false };
    onProgress && onProgress("File PDF dạng ảnh scan, đang nhận dạng chữ (OCR)…");
    return { lines: await ocrCanvases(await pdfToCanvases(file), onProgress), ocr: true };
  }
  if (/\.(png|jpe?g|webp|bmp|gif)$/.test(name) || (file.type || "").startsWith("image/")) {
    onProgress && onProgress("Đang nhận dạng chữ trong ảnh (OCR)…");
    return { lines: await ocrCanvases([await imageToCanvas(file)], onProgress), ocr: true };
  }
  if (name.endsWith(".doc")) throw new Error("File .doc (Word cũ) chưa hỗ trợ; đề nghị lưu lại dạng .docx hoặc PDF.");
  throw new Error("Chỉ hỗ trợ file PDF, Word (.docx) hoặc ảnh (JPG, PNG).");
}

// ---------------------------------------------------------------------------
// 2. Nhận diện thông tin cuộc họp, hội nghị
// ---------------------------------------------------------------------------
const DOC_TYPES = /^(GIẤY MỜI|KẾ HOẠCH|THÔNG BÁO|CHƯƠNG TRÌNH|CÔNG VĂN|TRIỆU TẬP|GIẤY TRIỆU TẬP|THƯ MỜI|LỊCH)\b/;
const KEYS_STOP = /^(kính gửi|căn cứ|thực hiện|theo|để|nơi nhận|thời gian|địa điểm|thành phần|nội dung|chủ trì|[-–•*]\s*$|-{3,})/i;
const DOC_CODE = /\d+\s*[-–]?\s*[A-ZĐ]{1,6}\/[A-ZĐ0-9]/;

function cleanLine(s) {
  return NFC(s)
    .replace(/CỘNG H[ÒO]A X[ÃA] HỘI CHỦ NGH[ĨI]A( VIỆT NAM)?|ĐẢNG CỘNG SẢN VIỆT NAM|Độc lập\s*-\s*Tự do\s*-\s*Hạnh phúc/gi, " ")
    .replace(/^\s*VIỆT NAM\s*$/u, "")
    .replace(/^(.*\p{Lu}.*?)\s+VIỆT NAM\s*$/u, (m, a) => (a === a.toUpperCase() ? a : m))
    .replace(/[​\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const trimPunct = (s) => String(s || "").replace(/^[\s,:;.\-–]+|[\s,;:.\-–]+$/g, "").replace(/\s+/g, " ").trim();

function findDates(text, defaultYear) {
  const out = [];
  const push = (m, d, mo, y) => {
    d = +d; mo = +mo; y = y ? +y : defaultYear;
    if (d < 1 || d > 31 || mo < 1 || mo > 12 || y < 2000 || y > 2100) return;
    out.push({ i: m.index, end: m.index + m[0].length, date: `${y}-${pad2(mo)}-${pad2(d)}`, raw: m[0], });
  };
  let m;
  const r1 = /ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(\d{4})/gi;
  while ((m = r1.exec(text))) push(m, m[1], m[2], m[3]);
  const r2 = /(?<![\d\/])(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{4})(?!\d)/g;
  while ((m = r2.exec(text))) push(m, m[1], m[2], m[3]);
  const r3 = /ngày\s*(\d{1,2})\s*\/\s*(\d{1,2})(?![\/\d])/gi;
  while ((m = r3.exec(text))) push(m, m[1], m[2], null);
  return out.sort((a, b) => a.i - b.i);
}
function findTimes(text) {
  const out = [];
  const re = /(?<![\d\/.,])(\d{1,2})\s*(?:giờ|h|g|:)\s*(\d{2})?\s*(?:phút|')?(?![\d\/])/gi;
  let m;
  while ((m = re.exec(text))) {
    const h = +m[1], mi = m[2] ? +m[2] : 0;
    if (h > 23 || mi > 59) continue;
    // Loại "1:2000", số trang...: phải có "giờ"/"h" hoặc dạng hh:mm
    if (/:/.test(m[0]) && !m[2]) continue;
    out.push({ i: m.index, end: m.index + m[0].length, h, mi });
  }
  return out;
}
export const fmtTime = (t) => (t ? `${pad2(t.h)}h${pad2(t.mi)}` : "");

/**
 * lines: các dòng chữ của văn bản
 * Trả về { date, endDate, start{h,mi}, end{h,mi}, session, title, location, chuTri, issuer, docType, text, mentions }
 */
export function parseInvite(rawLines, opts = {}) {
  const lines = rawLines.map(cleanLine).filter(Boolean);
  const text = lines.join("\n");
  // Năm ban hành (dòng "Cao Bằng, ngày ... tháng ... năm 2026")
  let issueLine = lines.findIndex((l, i) => i < 15 && /^[\p{L}\s.]{2,40},\s*ngày/iu.test(l));
  const iy = issueLine >= 0 ? (lines[issueLine].match(/(\d{4})/) || [])[1] : null;
  const defaultYear = iy ? +iy : opts.year || new Date().getFullYear();

  // Loại văn bản, trích yếu
  let docType = "", title = "";
  const ti = lines.findIndex((l, i) => i < 25 && DOC_TYPES.test(l));
  if (ti >= 0) {
    docType = lines[ti].match(DOC_TYPES)[1];
    const parts = [];
    const rest = lines[ti].replace(DOC_TYPES, "").trim();
    if (rest) parts.push(rest);
    for (let j = ti + 1; j < Math.min(lines.length, ti + 5); j++) {
      const l = lines[j];
      if (KEYS_STOP.test(l) || /^-+$/.test(l) || /^\*+$/.test(l)) break;
      parts.push(l);
    }
    title = parts.join(" ");
  }
  const vv = lines.findIndex((l, i) => i < 25 && /^V\/v\b/i.test(l));
  if (vv >= 0 && (!title || docType === "CÔNG VĂN")) {
    const parts = [lines[vv].replace(/^V\/v\s*/i, "")];
    for (let j = vv + 1; j < Math.min(lines.length, vv + 5); j++) {
      const l = lines[j];
      if (KEYS_STOP.test(l)) break;
      if (/^[\p{L}\s.]{2,40},\s*ngày/iu.test(l) || (l === l.toUpperCase() && /\p{Lu}{2}/u.test(l))) continue; // dòng của cột bên phải
      if (/^[\p{Ll}(]/u.test(l)) parts.push(l); else break;
    }
    title = parts.join(" ");
  }
  // Câu "trân trọng kính mời ... dự/tham dự ..." (công văn, khi trích yếu chung chung)
  const flow = text.replace(/\n(?=[\p{Ll}(])/gu, " ");
  const inv = flow.match(/(?:kính\s+)?mời[^.\n]{0,160}?\b(?:tới\s+)?(?:tham\s+)?dự\s+([^.;\n]{8,220})/i);
  if ((!title || /^(mời|về việc mời)\b/i.test(title) && title.length < 20) && inv) title = "Dự " + inv[1];
  const nd = flow.match(/(?:^|\n)\s*[-–•]?\s*\d*\.?\s*nội dung\s*:\s*([^\n]{6,250})/i);
  if (!title && nd) title = nd[1];
  title = trimPunct(title).replace(/^(về việc|v\/v)\s+/i, "").replace(/^mời\s+(tham\s+)?dự(?=\s|$)/i, "Dự").replace(/^tham\s+dự(?=\s|$)/i, "Dự");
  if (docType === "KẾ HOẠCH") title = title.replace(/^tổ chức\s+/i, "Dự ");
  if (docType === "GIẤY MỜI" && title && !/^(dự|họp|tham)/i.test(title)) title = "Dự " + title.charAt(0).toLowerCase() + title.slice(1);
  title = cap(title);

  // Ngày giờ: ưu tiên phần sau các từ khoá thời gian
  const dates = findDates(flow, defaultYear).filter((d) => {
    const before = flow.slice(Math.max(0, d.i - 45), d.i);
    const lineStart = flow.lastIndexOf("\n", d.i) + 1;
    const line = flow.slice(lineStart, flow.indexOf("\n", d.i) < 0 ? undefined : flow.indexOf("\n", d.i));
    if (issueLine >= 0 && line.startsWith(lines[issueLine].slice(0, 12)) && /^[\p{L}\s.]{2,40},\s*ngày/iu.test(line)) return false; // ngày ban hành
    if (DOC_CODE.test(before) || /(số|ký hiệu)\s*[\w\-\/]*\s*$/i.test(before)) return false; // ngày của văn bản được viện dẫn
    if (/^(căn cứ|thực hiện|theo)\b/i.test(line)) return false;
    return true;
  });
  const anchorRe = /(thời gian|vào (hồi|lúc)|bắt đầu|khai mạc|lúc\s*\d|từ\s*\d{1,2}\s*(giờ|h))/gi;
  const anchors = [];
  let am;
  while ((am = anchorRe.exec(flow))) anchors.push(am.index);
  let best = null;
  for (const d of dates) {
    const near = anchors.length ? Math.min(...anchors.map((a) => Math.abs(a - d.i))) : 999;
    const score = near + (d.i < flow.length * 0.08 ? 300 : 0);
    if (!best || score < best.score) best = { ...d, score };
  }
  const times = findTimes(flow).filter((t) => !dates.some((d) => t.i >= d.i && t.i < d.end));
  let start = null, end = null;
  if (best) {
    const cand = times.map((t) => ({ ...t, dist: t.end <= best.i ? best.i - t.end : t.i - best.end })).filter((t) => t.dist < 140).sort((a, b) => a.dist - b.dist);
    if (cand.length) {
      start = cand[0];
      // Nếu giờ gần nhất là giờ kết thúc ("từ 14 giờ đến 17 giờ"), lấy giờ bắt đầu đứng trước
      if (/(đến|tới|-|–)\s*$/i.test(flow.slice(Math.max(0, start.i - 10), start.i))) {
        const prev = times.filter((t) => t.end <= start.i && start.i - t.end < 40).pop();
        if (prev) start = prev;
      }
      // Giờ kết thúc: "từ 8 giờ đến 11 giờ", "08h00 - 11h30"
      const after = flow.slice(start.end, start.end + 40);
      const em = after.match(/^\s*(?:đến|tới|-|–)\s*(\d{1,2})\s*(?:giờ|h|g|:)\s*(\d{2})?/i);
      if (em) end = { h: +em[1], mi: em[2] ? +em[2] : 0 };
      if (start.i > best.end) {
        // trường hợp giờ đứng sau ngày, kiểm tra giờ đứng trước có gần hơn không
        const pre = times.filter((t) => t.end <= best.i && best.i - t.end < 60).pop();
        if (pre) start = pre;
      }
    }
  } else if (times.length) start = times[0];
  // Nhiều ngày: "từ ngày 15/12 đến ngày 17/12/2026"
  let endDate = "";
  if (best) {
    const tail = flow.slice(best.end, best.end + 60);
    const m2 = tail.match(/^\s*(?:\([^)]*\))?\s*(?:đến|tới|-|–)\s*(?:hết\s*)?(?:ngày\s*)?/i);
    if (m2) {
      const nd2 = findDates(tail.slice(m2[0].length - (/ngày\s*$/i.test(m2[0]) ? 5 : 0)), +best.date.slice(0, 4));
      if (nd2.length && nd2[0].i < 12 && nd2[0].date > best.date) endDate = nd2[0].date;
    }
  }

  // Địa điểm
  let location = "";
  const lm = flow.match(/địa điểm\s*(?:tổ chức)?\s*:\s*([^\n]{3,200})/i);
  if (lm) location = lm[1];
  else {
    const from = best ? best.i : 0;
    const seg = flow.slice(from, from + 400);
    const tm = seg.match(/\btại\s+([^.;\n]{4,180})/i) || flow.match(/\btại\s+((?:hội trường|phòng họp|trụ sở|trung tâm|nhà văn hoá|nhà văn hóa)[^.;\n]{2,160})/i);
    if (tm) location = tm[1];
  }
  location = trimPunct(location.replace(/\s*[,;]?\s*(thời gian|thành phần|nội dung)\s*:.*$/i, "").replace(/\s*\(?\s*có\s+chương trình.*$/i, ""));

  // Chủ trì
  let chuTri = "";
  const cm = flow.match(/chủ trì\s*:\s*([^\n.;]{3,160})/i) || flow.match(/\bdo\s+((?:đồng chí|đ\/c)\s+[^,.;\n]{3,80}?)\s*,?\s*[^,.;\n]{0,80}?\s+chủ trì/i);
  if (cm) chuTri = trimPunct(cm[1]);

  // Cơ quan ban hành: dòng in hoa ngay trên dấu * hoặc dòng "Số"
  let issuer = "";
  const si = lines.findIndex((l, i) => i < 15 && (/^\*+$/.test(l) || /^Số\s*[:\d]/i.test(l)));
  if (si > 0) {
    const ups = [];
    for (let j = si - 1; j >= 0 && ups.length < 3; j--) {
      const l = lines[j].replace(/[-–_*]+/g, "").trim();
      if (!l) continue;
      if (l === l.toUpperCase() && /\p{Lu}{2}/u.test(l)) ups.unshift(l);
      else break;
    }
    issuer = ups.join(" ");
  }

  // Buổi
  let session = "sang";
  if (start) {
    if (start.h >= 12) session = "chieu";
    if (end && start.h < 12 && end.h >= 13) session = "ca";
  }
  return {
    docType, title, location, chuTri, issuer,
    date: best ? best.date : "", endDate,
    start: start ? { h: start.h, mi: start.mi } : null,
    end, session,
    text: flow,
    confidence: { date: !!best, time: !!start, title: !!title, location: !!location },
  };
}

/** Dòng nội dung ghi vào lịch */
export function inviteText({ start, end, title, chuTri, location, members }) {
  const t = start ? fmtTime(start) + (end ? "-" + fmtTime(end) : "") + ": " : "";
  const lines = [(start && start.h >= 18 ? "Tối: " : "") + t + (title || "")];
  const sub = [];
  if (chuTri) sub.push(`Chủ trì: ${chuTri}`);
  if (location) sub.push(`Địa điểm: ${location}`);
  if (sub.length) lines.push(sub.join(". ") + ".");
  if (members) lines.push(`Thành phần: ${members}.`);
  return lines.join("\n");
}
