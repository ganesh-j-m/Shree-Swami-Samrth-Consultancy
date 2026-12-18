import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { storage } from "../lib/storage";
import { memo } from "../lib/memo";
import { getSetting } from "./settings";

export const NAVY = "#162951";
export const SAFFRON = "#F67D20";
export const BROWN = "#BA5004";
const BUNDLED_LOGO = path.join(__dirname, "../../assets/logo-mark.png");

export interface Brand {
  name: string; tagline: string; address: string; phone: string; email: string; website: string; footerNote: string; registrationNo: string;
  logo: Buffer | null; // always an image: the uploaded logo, otherwise the bundled official emblem
}

/** Organisation name, contact details and logo, managed by the Admin in Settings. Used by every generated PDF and Excel file. */
export const getBrand = (): Promise<Brand> =>
  memo("brand", 30000, async () => {
    const c = await getSetting("consultancy");
    let logo: Buffer | null = null;
    try { logo = await storage.get("branding/logo"); } catch { /* none uploaded */ }
    if (!logo && fs.existsSync(BUNDLED_LOGO)) logo = fs.readFileSync(BUNDLED_LOGO);
    return { name: c.name, tagline: c.tagline, address: c.address, phone: c.phone, email: c.email, website: c.website, footerNote: c.footerNote, registrationNo: c.registrationNo, logo };
  });

const contactLine = (b: Brand) => [b.phone && `Tel: ${b.phone}`, b.email, b.website].filter(Boolean).join("   |   ");

/** Letterhead: logo, organisation name, contact line and a brand-coloured rule. Returns the y position below it. */
export function drawLetterhead(doc: PDFKit.PDFDocument, b: Brand, title?: string): number {
  const m = doc.page.margins.left;
  const W = doc.page.width - m - doc.page.margins.right;
  if (b.logo) { try { doc.image(b.logo, m, 28, { fit: [46, 46] }); } catch { /* unreadable logo: skip */ } }
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(15).text(b.name, m + 56, 30, { width: W - 56, lineBreak: false });
  doc.fillColor("#555").font("Helvetica").fontSize(8).text([b.tagline, b.address].filter(Boolean).join("  •  ").slice(0, 150), m + 56, 49, { width: W - 56, lineBreak: false });
  doc.fillColor("#555").fontSize(8).text(contactLine(b), m + 56, 61, { width: W - 56, lineBreak: false });
  doc.moveTo(m, 80).lineTo(m + W, 80).lineWidth(2).stroke(SAFFRON);
  doc.moveTo(m, 83).lineTo(m + W, 83).lineWidth(0.6).stroke(NAVY);
  let y = 94;
  if (title) { doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(13).text(title, m, y, { width: W }); y = doc.y + 6; }
  return y;
}

/** Adds the footer (contact, note, "Page x of y") to every page. Call once, after all content, before doc.end(). */
export function stampFooters(doc: PDFKit.PDFDocument, b: Brand) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const m = doc.page.margins.left;
    const W = doc.page.width - m - doc.page.margins.right;
    const y = doc.page.height - 38;
    const keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // allow text inside the bottom margin without triggering a page break
    doc.moveTo(m, y - 4).lineTo(m + W, y - 4).lineWidth(0.5).stroke("#CBD5E1");
    doc.fillColor("#666").font("Helvetica").fontSize(7.5)
      .text([b.name, contactLine(b), b.footerNote].filter(Boolean).join("  |  ").slice(0, 170), m, y, { width: W - 70, lineBreak: false })
      .text(`Page ${i - range.start + 1} of ${range.count}`, m + W - 70, y, { width: 70, align: "right", lineBreak: false });
    doc.page.margins.bottom = keep;
  }
}

export type Cell = string | number | null;
export interface TableSpec { title: string; subtitle?: string; columns: string[]; rows: Cell[][]; widths?: number[] }

/** Branded PDF table with repeating header row, zebra rows and page numbers. */
export async function brandedTablePdf(t: TableSpec, opts: { landscape?: boolean } = {}): Promise<Buffer> {
  const b = await getBrand();
  const doc = new PDFDocument({ size: "A4", layout: opts.landscape === false ? "portrait" : "landscape", margins: { top: 40, bottom: 50, left: 30, right: 30 }, bufferPages: true, info: { Title: t.title, Author: b.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const m = 30;
  const W = doc.page.width - 2 * m;
  const total = (t.widths ?? t.columns.map(() => 1)).reduce((a, c) => a + c, 0);
  const cw = (t.widths ?? t.columns.map(() => 1)).map((w) => (w / total) * W);
  const x = (i: number) => m + cw.slice(0, i).reduce((a, c) => a + c, 0);
  let y = drawLetterhead(doc, b, t.title);
  doc.fillColor("#666").font("Helvetica").fontSize(8).text(`${t.subtitle ? t.subtitle + "   |   " : ""}Generated ${new Date().toLocaleString("en-IN")}   |   ${t.rows.length} rows`, m, y - 2, { width: W });
  y = doc.y + 6;
  const head = () => {
    doc.rect(m, y, W, 18).fill(NAVY);
    doc.fillColor("#fff").font("Helvetica-Bold").fontSize(7.5);
    t.columns.forEach((c, i) => doc.text(c, x(i) + 3, y + 5, { width: cw[i] - 5, height: 12, ellipsis: true, lineBreak: false }));
    y += 21;
  };
  head();
  doc.font("Helvetica").fontSize(7.5);
  t.rows.forEach((row, idx) => {
    if (y > doc.page.height - 62) { doc.addPage(); y = 50; head(); doc.font("Helvetica").fontSize(7.5); }
    if (idx % 2 === 0) doc.rect(m, y - 2, W, 14).fill("#F4F6FB");
    doc.fillColor("#111");
    row.forEach((c, i) => doc.text(String(c ?? ""), x(i) + 3, y + 1, { width: cw[i] - 5, height: 11, ellipsis: true, lineBreak: false }));
    y += 14;
  });
  if (!t.rows.length) doc.fillColor("#888").fontSize(9).text("No records for the selected filters.", m, y + 4);
  stampFooters(doc, b);
  doc.end();
  return done;
}

/** Branded Excel workbook: logo + organisation block on top, styled header row, frozen panes, auto widths. */
export async function brandedXlsx(t: TableSpec, safe: (c: Cell) => Cell = (c) => (typeof c === "string" && /^[=+\-@\t\r]/.test(c) ? `'${c}` : c)): Promise<Buffer> {
  const b = await getBrand();
  const wb = new ExcelJS.Workbook();
  wb.creator = b.name;
  const ws = wb.addWorksheet(t.title.slice(0, 31));
  const n = Math.max(t.columns.length, 4);
  if (b.logo) {
    try {
      const mime = b.logo[0] === 0xff ? "jpeg" : "png";
      const id = wb.addImage({ buffer: b.logo as any, extension: mime });
      ws.addImage(id, { tl: { col: 0, row: 0 }, ext: { width: 56, height: 56 } });
    } catch { /* skip unreadable logo */ }
  }
  const put = (row: number, text: string, font: Partial<ExcelJS.Font>) => {
    ws.mergeCells(row, 2, row, n);
    const c = ws.getCell(row, 2);
    c.value = text; c.font = font as ExcelJS.Font; c.alignment = { vertical: "middle" };
  };
  put(1, b.name, { bold: true, size: 16, color: { argb: "FF162951" } });
  put(2, [b.tagline, b.address].filter(Boolean).join("  •  "), { size: 9, color: { argb: "FF555555" } });
  put(3, contactLine(b), { size: 9, color: { argb: "FF555555" } });
  put(4, `${t.title}${t.subtitle ? " — " + t.subtitle : ""}   (generated ${new Date().toLocaleString("en-IN")})`, { bold: true, size: 11, color: { argb: "FFBA5004" } });
  ws.getRow(1).height = 24; ws.getRow(2).height = 16; ws.getRow(3).height = 16; ws.getRow(4).height = 20;
  const hr = ws.getRow(6);
  t.columns.forEach((c, i) => (hr.getCell(i + 1).value = c));
  hr.font = { bold: true, color: { argb: "FFFFFFFF" } };
  hr.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF162951" } }; c.alignment = { vertical: "middle" }; });
  hr.height = 20;
  t.rows.forEach((row, ri) => {
    const r = ws.addRow(row.map(safe));
    if (ri % 2 === 0) r.eachCell({ includeEmpty: true }, (c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6FB" } }; });
  });
  ws.columns.forEach((c, i) => {
    const longest = Math.max(String(t.columns[i] ?? "").length, ...t.rows.slice(0, 200).map((row) => String(row[i] ?? "").length));
    c.width = Math.min(45, Math.max(11, longest + 2));
  });
  ws.views = [{ state: "frozen", ySplit: 6 }];
  ws.headerFooter.oddFooter = `&L${b.name}&RPage &P of &N`;
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
