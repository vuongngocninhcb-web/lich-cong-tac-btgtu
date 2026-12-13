// ============================================================================
// export.js — Xuất lịch công tác ra Word (.docx), PDF và in.
// Thể thức theo Hướng dẫn số 05-HD/VPTW, ngày 27/5/2026 của Văn phòng
// Trung ương Đảng: Times New Roman; A4; lề trên 20mm, dưới 20mm, trái 30mm,
// phải 15mm; số trang giữa, cỡ 14, cách mép trên 10mm, không hiện ở trang đầu.
// ============================================================================
import { SESSIONS, splitLines, escapeHtml, personLabel, personSub, loadScript } from "./common.js?v=10";

const JSZIP_URL = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const H2P_URL = "https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js";

// ---------------------------------------------------------------------------
// Mô hình dữ liệu dùng chung cho mọi định dạng xuất
// paragraph = [{ t: "chữ", b: true|false }]
// ---------------------------------------------------------------------------
function linesToParas(text, label) {
  const lines = splitLines(text);
  if (!lines.length) return label ? [[{ t: label, b: true }]] : [];
  return lines.map((l, i) => {
    const runs = [];
    if (i === 0 && label) runs.push({ t: label + " ", b: true });
    if (l.label) runs.push({ t: l.label + " ", b: true });
    runs.push({ t: l.text, b: false });
    return runs;
  });
}
function cellParas(s, c) {
  s = (s || "").trim();
  c = (c || "").trim();
  if (!s && !c) return [];
  if (s && s === c) return linesToParas(s);
  return [...linesToParas(s, "Sáng:"), ...linesToParas(c, "Chiều:")];
}

export function buildModel({ config, wi, cells, persons, meta }) {
  const single = persons.length === 1;
  const p0 = persons[0];
  const columns = single
    ? SESSIONS.map((s) => ({ head: [[{ t: s.label, b: true }]] }))
    : persons.map((p) => ({
        head: [[{ t: personLabel(p), b: true }], ...(personSub(p) ? [[{ t: personSub(p), b: false }]] : [])],
      }));
  const rows = wi.days.map((d) => ({
    day: d,
    cells: single
      ? SESSIONS.map((s) => linesToParas(cells[`${d.date}_${s.key}_${p0.id}`]?.text))
      : persons.map((p) => cellParas(cells[`${d.date}_sang_${p.id}`]?.text, cells[`${d.date}_chieu_${p.id}`]?.text)),
  }));
  const nm = personLabel(p0 || {});
  const who = !single ? "" : p0.kind === "group" ? nm : `${/^đ\/c\s*/i.test(nm) ? nm.replace(/^đ\/c\s*/i, "đồng chí ") : "đồng chí " + nm}${personSub(p0) ? ", " + personSub(p0) : ""}`;
  return {
    config, wi, single, columns, rows,
    note: (meta && meta.note) || "",
    trichYeu: single ? `Lịch công tác của ${who}` : config.doc.trichYeu,
    plainTitle: single ? `LỊCH CÔNG TÁC CỦA ${who.toUpperCase()}` : "LỊCH CÔNG TÁC CỦA LÃNH ĐẠO BAN TUYÊN GIÁO TỈNH UỶ",
    weekLine: `(${wi.rangeText})`,
    fileBase: `Lich cong tac tuan ${wi.week}-${wi.year}${single ? " - " + asciiName(personLabel(p0)) : ""}`,
  };
}
function asciiName(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^A-Za-z0-9 _.-]/g, "").trim();
}

// ---------------------------------------------------------------------------
// HTML (dùng cho PDF và In)
// ---------------------------------------------------------------------------
const runsHtml = (runs) => runs.map((r) => (r.b ? `<b>${escapeHtml(r.t)}</b>` : escapeHtml(r.t))).join("");
const parasHtml = (ps) => ps.map((p) => `<p>${runsHtml(p)}</p>`).join("");

function headBlockHtml(m) {
  const o = m.config.org;
  const year = m.wi.year;
  return `
  <table class="vb-head"><tr>
    <td class="l">
      <p>${escapeHtml(o.capTren)}</p>
      <p><b>${escapeHtml(o.coQuan)}</b></p>
      <p>*</p>
      <p>Số&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;-${escapeHtml(o.loaiKyHieu)}/${escapeHtml(o.kyHieu)}</p>
    </td>
    <td class="r">
      <p class="dcs"><b><u>ĐẢNG CỘNG SẢN VIỆT NAM</u></b></p>
      <p class="date"><i>${escapeHtml(o.diaDanh)}, ngày&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;tháng&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;năm ${year}</i></p>
    </td>
  </tr></table>
  <p class="vb-loai"><b>${escapeHtml(m.config.doc.loaiVanBan)}</b></p>
  <p class="vb-ty"><b>${escapeHtml(m.trichYeu)}</b></p>
  <p class="vb-ty"><b>${escapeHtml(m.weekLine)}</b></p>
  <p class="vb-dash">-----</p>`;
}
function plainHeadHtml(m) {
  return `<p class="vb-org">${escapeHtml(m.config.org.tenDonVi.toUpperCase())}</p>
  <p class="vb-loai"><b>${escapeHtml(m.plainTitle)}</b></p>
  <p class="vb-ty"><i>${escapeHtml(m.weekLine)}</i></p>`;
}
function tableHtml(m, rows = m.rows, withHead = true) {
  const n = m.columns.length;
  const colW = m.single ? "" : `style="width:${(100 - 17) / n}%"`;
  const head = withHead
    ? `<thead><tr><th style="width:17%">Thời gian</th>${m.columns.map((c) => `<th ${colW}>${parasHtml(c.head)}</th>`).join("")}</tr></thead>`
    : "";
  const body = rows
    .map((r) => `<tr><td class="day"><p><b>${r.day.label}</b></p><p>(${r.day.dmy})</p></td>${r.cells.map((c) => `<td>${parasHtml(c)}</td>`).join("")}</tr>`)
    .join("");
  return `<table class="vb-tbl">${head}<tbody>${body}</tbody></table>`;
}
function noteHtml(m) {
  return m.note ? `<p class="vb-note"><b>Ghi chú:</b> ${escapeHtml(m.note)}</p>` : "";
}
function sigHtml(m) {
  const d = m.config.doc;
  const items = String(d.noiNhan || "").split(/\n/).map((s) => s.trim()).filter(Boolean);
  return `<table class="vb-sig sig"><tr>
    <td class="l"><p class="nn"><u>Nơi nhận:</u></p>${items.map((s) => `<p class="nni">${escapeHtml(s)}</p>`).join("")}</td>
    <td class="r"><p><b>${escapeHtml(d.quyenHan)}</b></p><p>${escapeHtml(d.chucVu)}</p><p class="gap">&nbsp;</p><p><b>${escapeHtml(d.hoTen || "")}</b></p></td>
  </tr></table>`;
}
export const DOC_CSS = `
.vb{font-family:"Times New Roman",Times,"Noto Serif","Liberation Serif",serif;color:#000;background:#fff;font-size:14pt;line-height:1.25}
.vb p{margin:0}
.vb table{border-collapse:collapse;width:100%}
.vb-head td{vertical-align:top;text-align:center;font-size:14pt;border:none;padding:0}
.vb-head td.l{width:42%}.vb-head td.r{width:58%}
.vb-head .dcs{font-size:15pt}.vb-head .date{margin-top:6pt}
.vb-org{text-align:center;font-size:13pt}
.vb-loai{text-align:center;font-size:16pt;margin-top:14pt!important}
.vb-ty{text-align:center;font-size:14pt}
.vb-dash{text-align:center;margin-bottom:8pt!important}
.vb-tbl{margin-top:6pt;table-layout:fixed}
.html2pdf__page-break{background:#fff}
.vb-tbl th,.vb-tbl td{border:0.6pt solid #000;padding:3pt 4pt;vertical-align:top;font-size:12pt;line-height:1.25;text-align:left;word-wrap:break-word}
.vb-tbl th{text-align:center;vertical-align:middle}
.vb-tbl th p+p{font-weight:normal}
.vb-tbl td.day{text-align:center}
.vb-tbl td p+p{margin-top:2pt}
.vb-note{margin-top:8pt!important;text-align:justify;text-indent:10mm}
.vb-sig{margin-top:12pt}
.vb-sig td{vertical-align:top;border:none;padding:0}
.vb-sig td.l{width:45%}.vb-sig td.r{width:55%;text-align:center}
.vb-sig .nn{font-size:14pt}.vb-sig .nni{font-size:12pt}
.vb-sig .gap{height:60pt}
`;

export function docHtml(m, opts) {
  return `<div class="vb">${opts.formal ? headBlockHtml(m) : plainHeadHtml(m)}${tableHtml(m)}${noteHtml(m)}${opts.formal ? sigHtml(m) : ""}</div>`;
}

// ---------------------------------------------------------------------------
// IN (trình duyệt) — có thể chọn "Lưu dưới dạng PDF" trong hộp thoại in
// ---------------------------------------------------------------------------
export function printDoc(m, opts) {
  let area = document.getElementById("printArea");
  if (!area) {
    area = document.createElement("div");
    area.id = "printArea";
    document.body.appendChild(area);
  }
  let st = document.getElementById("printPageStyle");
  if (!st) {
    st = document.createElement("style");
    st.id = "printPageStyle";
    document.head.appendChild(st);
  }
  const orient = opts.orientation === "landscape" ? "landscape" : "portrait";
  st.textContent = `${DOC_CSS}
@page{size:A4 ${orient};margin:20mm 15mm 20mm 30mm;@top-center{content:counter(page);font-family:"Times New Roman",serif;font-size:14pt;vertical-align:bottom;padding-bottom:0;margin-top:10mm}}
@page:first{@top-center{content:none}}
.vb-tbl thead{display:table-header-group}.vb-tbl tr{break-inside:avoid}`;
  area.innerHTML = docHtml(m, opts);
  document.title = m.fileBase;
  window.print();
}

// ---------------------------------------------------------------------------
// PDF — dựng sẵn từng trang (tự phân trang theo hàng, lặp lại dòng tiêu đề bảng)
// ---------------------------------------------------------------------------
const MM = 96 / 25.4;
export async function exportPdf(m, opts) {
  await loadScript(H2P_URL);
  const portrait = opts.orientation !== "landscape";
  const wmm = portrait ? 165 : 252;
  const hmm = portrait ? 257 : 170;
  const pageH = hmm * MM * 0.97;

  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${wmm}mm;background:#fff`;
  host.innerHTML = `<style>${DOC_CSS}</style>`;
  document.body.appendChild(host);
  const measure = (html) => {
    const d = document.createElement("div");
    d.className = "vb";
    d.innerHTML = html;
    host.appendChild(d);
    const h = d.getBoundingClientRect().height;
    d.remove();
    return h;
  };
  try {
    const head = opts.formal ? headBlockHtml(m) : plainHeadHtml(m);
    const tail = noteHtml(m) + (opts.formal ? sigHtml(m) : "");
    // Gom các hàng thành từng trang
    const pages = [];
    let cur = [];
    let first = true;
    for (const r of m.rows) {
      const test = (first ? head : "") + tableHtml(m, [...cur, r]);
      if (cur.length && measure(test) > pageH) {
        pages.push({ first, rows: cur });
        first = false;
        cur = [r];
      } else cur.push(r);
    }
    pages.push({ first, rows: cur });
    // Phần ghi chú, chữ ký: nếu không đủ chỗ ở trang cuối thì sang trang mới
    const last = pages[pages.length - 1];
    let tailOwnPage = false;
    if (tail && measure((last.first ? head : "") + tableHtml(m, last.rows) + tail) > pageH) tailOwnPage = true;

    const parts = pages.map((p, i) => {
      let html = (p.first ? head : "") + tableHtml(m, p.rows);
      if (i === pages.length - 1 && !tailOwnPage) html += tail;
      return `<div class="vb pg">${html}</div>`;
    });
    if (tailOwnPage) parts.push(`<div class="vb pg">${tail}</div>`);
    const el = document.createElement("div");
    el.style.cssText = `width:${wmm}mm;background:#fff`;
    el.innerHTML = `<style>${DOC_CSS}</style>` + parts.join('<div class="html2pdf__page-break"></div>');
    host.appendChild(el);

    await window
      .html2pdf()
      .set({
        margin: [20, 30, 20, 15],
        filename: m.fileBase + ".pdf",
        image: { type: "jpeg", quality: 0.96 },
        html2canvas: { scale: 2, backgroundColor: "#ffffff", useCORS: true },
        jsPDF: { unit: "mm", format: "a4", orientation: portrait ? "portrait" : "landscape" },
        pagebreak: { mode: ["legacy"] },
      })
      .from(el)
      .toPdf()
      .get("pdf")
      .then((pdf) => {
        const n = pdf.internal.getNumberOfPages();
        const w = pdf.internal.pageSize.getWidth();
        pdf.setFont("times", "normal");
        pdf.setFontSize(14);
        for (let i = 2; i <= n; i++) {
          pdf.setPage(i);
          pdf.text(String(i), w / 2, 10, { align: "center", baseline: "top" });
        }
      })
      .save();
  } finally {
    host.remove();
  }
}

// ---------------------------------------------------------------------------
// WORD (.docx) — tự dựng tệp Office Open XML
// ---------------------------------------------------------------------------
const xe = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function r(t, o = {}) {
  const pr = [
    o.b ? "<w:b/>" : "",
    o.i ? "<w:i/>" : "",
    o.u ? '<w:u w:val="single"/>' : "",
    o.sz ? `<w:sz w:val="${o.sz * 2}"/><w:szCs w:val="${o.sz * 2}"/>` : "",
  ].join("");
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${xe(t)}</w:t></w:r>`;
}
function p(runs, o = {}) {
  const sp = `<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}" ${o.line ? `w:line="${o.line}" w:lineRule="${o.rule || "exact"}"` : 'w:line="240" w:lineRule="auto"'}/>`;
  const ind = o.indent ? `<w:ind w:firstLine="${o.indent}"/>` : "";
  const jc = o.align ? `<w:jc w:val="${o.align}"/>` : "";
  const keep = o.keepNext ? "<w:keepNext/>" : "";
  return `<w:p><w:pPr>${keep}${sp}${ind}${jc}</w:pPr>${runs}</w:p>`;
}
const NOB = '<w:tblBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>';
const B1 = '<w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/></w:tblBorders>';
function tbl(widths, rowsXml, borders) {
  const total = widths.reduce((a, b) => a + b, 0);
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/>${borders}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths
    .map((w) => `<w:gridCol w:w="${w}"/>`)
    .join("")}</w:tblGrid>${rowsXml}</w:tbl>`;
}
function tc(w, content, o = {}) {
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${o.vcenter ? '<w:vAlign w:val="center"/>' : ""}</w:tcPr>${content || p("")}</w:tc>`;
}
const tr = (cells, header) => `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells}</w:tr>`;

function cellXml(paras, o = {}) {
  if (!paras.length) return p("", { line: 300 });
  return paras
    .map((runs, i) => p(runs.map((x) => r(x.t, { b: x.b || o.b, sz: o.sz || 12 })).join(""), { line: 300, before: 20, after: 20, align: o.align }))
    .join("");
}

function buildDocumentXml(m, opts) {
  const portrait = opts.orientation !== "landscape";
  const W = portrait ? 11906 - 1701 - 850 : 16838 - 1701 - 850;
  const o = m.config.org;
  const d = m.config.doc;
  let body = "";
  const C = (t, ro, po = {}) => p(r(t, ro), { align: "center", ...po });

  if (opts.formal) {
    const wl = Math.round(W * 0.42), wr = W - wl;
    const left =
      C(o.capTren, { sz: 14 }) + C(o.coQuan, { sz: 14, b: true }) + C("*", { sz: 14 }) + C(`Số      -${o.loaiKyHieu}/${o.kyHieu}`, { sz: 14 });
    const right =
      C("ĐẢNG CỘNG SẢN VIỆT NAM", { sz: 15, b: true, u: true }) +
      C(`${o.diaDanh}, ngày      tháng      năm ${m.wi.year}`, { sz: 14, i: true }, { before: 120 });
    body += tbl([wl, wr], tr(tc(wl, left) + tc(wr, right)), NOB);
    body += C(d.loaiVanBan, { sz: 16, b: true }, { before: 360 });
    body += C(m.trichYeu, { sz: 14, b: true });
    body += C(m.weekLine, { sz: 14, b: true });
    body += C("-----", { sz: 14 }, { after: 160 });
  } else {
    body += C(o.tenDonVi.toUpperCase(), { sz: 13 });
    body += C(m.plainTitle, { sz: 16, b: true }, { before: 240 });
    body += C(m.weekLine, { sz: 14, i: true }, { after: 160 });
  }

  // Bảng lịch
  const w0 = Math.max(1560, Math.round(W * 0.13));
  const n = m.columns.length;
  const wc = Math.floor((W - w0) / n);
  const widths = [w0, ...Array(n).fill(wc)];
  let rows = tr(
    tc(w0, cellXml([[{ t: "Thời gian", b: true }]], { align: "center" }), { vcenter: true }) +
      m.columns.map((c) => tc(wc, cellXml(c.head.map((ps, i) => ps.map((x) => ({ ...x, b: i === 0 }))), { align: "center" }), { vcenter: true })).join(""),
    true
  );
  for (const row of m.rows) {
    rows += tr(
      tc(w0, cellXml([[{ t: row.day.label, b: true }], [{ t: `(${row.day.dmy})`, b: false }]], { align: "center" })) +
        row.cells.map((c) => tc(wc, cellXml(c, { align: "left" }))).join("")
    );
  }
  body += tbl(widths, rows, B1);

  if (m.note) {
    body += p(r("Ghi chú: ", { b: true, sz: 14 }) + r(m.note, { sz: 14 }), { before: 120, line: 360, align: "both", indent: 567 });
  }

  if (opts.formal) {
    const wl = Math.round(W * 0.45), wr = W - wl;
    const items = String(d.noiNhan || "").split(/\n/).map((s) => s.trim()).filter(Boolean);
    const left = p(r("Nơi nhận:", { sz: 14, u: true })) + items.map((s) => p(r(s, { sz: 12 }))).join("");
    const right =
      C(d.quyenHan, { sz: 14, b: true }) + C(d.chucVu, { sz: 14 }) + C("", {}) + C("", {}) + C("", {}) + C("", {}) + C(d.hoTen || "", { sz: 14, b: true });
    body += p("", { before: 120 });
    body += tbl([wl, wr], tr(tc(wl, left) + tc(wr, right)), NOB);
  }

  const pg = portrait ? '<w:pgSz w:w="11906" w:h="16838"/>' : '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}<w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/><w:headerReference w:type="first" r:id="rIdH2"/>${pg}<w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:color w:val="000000"/><w:sz w:val="28"/><w:szCs w:val="28"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
const HDR_PAGE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>2</w:t></w:r><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>`;
const HDR_EMPTY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:hdr>`;
const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/header2.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdH1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdH2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/></Relationships>`;

export async function buildDocxBlob(m, opts) {
  await loadScript(JSZIP_URL);
  const zip = new window.JSZip();
  zip.file("[Content_Types].xml", CT);
  zip.file("_rels/.rels", RELS);
  zip.file("word/_rels/document.xml.rels", DOC_RELS);
  zip.file("word/document.xml", buildDocumentXml(m, opts));
  zip.file("word/styles.xml", STYLES);
  zip.file("word/header1.xml", HDR_PAGE);
  zip.file("word/header2.xml", HDR_EMPTY);
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}
export async function exportDocx(m, opts) {
  const blob = await buildDocxBlob(m, opts);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = m.fileBase + ".docx";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

