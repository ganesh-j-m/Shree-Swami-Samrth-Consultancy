import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { notFound } from "../lib/http";
import { storage } from "../lib/storage";
import { getSetting } from "./settings";

const NAVY = "#162951";
const GOLD = "#BA5004";
const SAFFRON = "#F67D20";
const LOGO_MARK = path.join(__dirname, "../../assets/logo-mark.png"); // official logo emblem

const toBuffer = (doc: PDFKit.PDFDocument) =>
  new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });

const inr = (n: number | string) => `INR ${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
const dmy = (d: Date | string) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });

/** Vector version of the consultancy emblem (lotus over an open book), drawn at (x, y) with the given size in points. */
function drawEmblem(doc: PDFKit.PDFDocument, x: number, y: number, size: number) {
  if (fs.existsSync(LOGO_MARK)) {
    doc.image(LOGO_MARK, x, y, { fit: [size, size], align: "center", valign: "center" });
    return;
  }
  doc.save();
  doc.translate(x, y).scale(size / 200);
  doc.circle(100, 100, 94).lineWidth(4).stroke(NAVY);
  doc.circle(100, 100, 87).lineWidth(1.5).stroke(GOLD);
  doc.path("M96 107 C78 108 62 100 54 88 C70 88 86 94 96 107 Z").fill(GOLD);
  doc.path("M104 107 C122 108 138 100 146 88 C130 88 114 94 104 107 Z").fill(GOLD);
  doc.path("M98 106 C80 100 68 86 66 66 C82 72 94 86 98 106 Z").fill(SAFFRON);
  doc.path("M102 106 C120 100 132 86 134 66 C118 72 106 86 102 106 Z").fill(SAFFRON);
  doc.path("M100 46 C114 66 114 92 100 106 C86 92 86 66 100 46 Z").fill(SAFFRON);
  doc.path("M100 112 C86 102 64 100 44 104 L44 144 C64 140 86 142 100 152 Z").fill(NAVY);
  doc.path("M100 112 C114 102 136 100 156 104 L156 144 C136 140 114 142 100 152 Z").fill(NAVY);
  doc.restore();
}

async function loadLogo(): Promise<Buffer | null> {
  try {
    return await storage.get("branding/logo");
  } catch {
    return null;
  }
}

/** Registration certificate — states plainly that it confirms registration with the consultancy only. */
export async function renderCertificatePdf(certificateId: string): Promise<{ pdf: Buffer; fileName: string }> {
  const cert = await prisma.certificate.findUnique({
    where: { id: certificateId },
    include: { student: { include: { profile: { include: { college: true } }, academicYear: true, documents: { where: { type: "PHOTO", deletedAt: null }, orderBy: { createdAt: "desc" }, take: 1 } } } },
  });
  if (!cert) throw notFound("Certificate not found");
  const [consultancy, settings] = await Promise.all([getSetting("consultancy"), getSetting("certificate")]);
  const s = cert.student;

  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: `${settings.title} ${cert.certificateNo}`, Author: consultancy.name } });
  const W = doc.page.width;
  const H = doc.page.height;

  // Borders
  doc.rect(18, 18, W - 36, H - 36).lineWidth(3).stroke(NAVY);
  doc.rect(26, 26, W - 52, H - 52).lineWidth(1).stroke(GOLD);

  // Header
  const logo = null as Buffer | null; // the official logo (assets/logo-mark.png) is always used
  if (logo) {
    try {
      doc.image(logo, W / 2 - 32, 40, { fit: [64, 64], align: "center" });
    } catch {
      drawEmblem(doc, W / 2 - 32, 40, 64);
    }
  } else drawEmblem(doc, W / 2 - 32, 40, 64);
  doc.fillColor(NAVY).font("Times-Bold").fontSize(26).text(consultancy.name.toUpperCase(), 40, 112, { width: W - 80, align: "center", characterSpacing: 1 });
  if (consultancy.tagline) doc.fillColor("#555").font("Times-Italic").fontSize(11).text(consultancy.tagline, 40, 144, { width: W - 80, align: "center" });
  doc.fillColor(SAFFRON).font("Helvetica-Bold").fontSize(15).text(settings.title.toUpperCase(), 40, 170, { width: W - 80, align: "center", characterSpacing: 4 });

  // Body
  doc.fillColor("#333").font("Times-Roman").fontSize(13).text("This is to certify that", 40, 204, { width: W - 80, align: "center" });
  doc.fillColor(NAVY).font("Times-BoldItalic").fontSize(32).text(s.profile?.fullName ?? "—", 40, 224, { width: W - 80, align: "center" });
  doc.moveTo(W / 2 - 170, 266).lineTo(W / 2 + 170, 266).lineWidth(0.8).stroke(GOLD);

  const where = s.profile?.college?.name ?? "";
  doc.fillColor("#333").font("Times-Roman").fontSize(12.5).text(
    `${where ? `of ${where}, ` : ""}is registered with ${consultancy.name} (Registration ID ${s.registrationId}) for scholarship guidance, application assistance and application tracking services for the academic year ${s.academicYear?.label ?? ""}, with effect from ${dmy(s.registeredAt ?? cert.issuedAt)}.`,
    90, 278, { width: W - 180, align: "center", lineGap: 3 }
  );

  // Photo
  const photoDoc = s.documents[0];
  if (photoDoc) {
    try {
      const img = await storage.get(photoDoc.storageKey);
      doc.rect(60, 372, 84, 104).lineWidth(1).stroke(GOLD);
      doc.image(img, 62, 374, { fit: [80, 100], align: "center", valign: "center" });
    } catch {
      /* photo unavailable — certificate still valid */
    }
  }

  // Details
  doc.font("Helvetica").fontSize(9.5).fillColor("#444");
  doc.text(`Certificate No: ${cert.certificateNo}`, 160, 400);
  doc.text(`Registration ID: ${s.registrationId}`, 160, 415);
  doc.text(`Date of issue: ${dmy(cert.issuedAt)}`, 160, 430);

  // QR
  const verifyUrl = `${env.FRONTEND_URL.replace(/\/$/, "")}/verify/${cert.qrToken}`;
  const qr = await QRCode.toBuffer(verifyUrl, { margin: 1, width: 220, color: { dark: NAVY, light: "#FFFFFF" } });
  doc.image(qr, W / 2 - 40, 390, { width: 80 });
  doc.fontSize(8).fillColor("#555").text("Scan to verify", W / 2 - 40, 472, { width: 80, align: "center" });

  // Signature
  doc.moveTo(W - 230, 440).lineTo(W - 60, 440).lineWidth(0.8).stroke("#666");
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(settings.signatoryName, W - 230, 446, { width: 170, align: "center" });
  doc.font("Helvetica").fontSize(9).fillColor("#555").text(settings.signatoryTitle, W - 230, 460, { width: 170, align: "center" });

  // Disclaimer (required wording)
  doc.font("Helvetica-Oblique").fontSize(8).fillColor("#777").text(
    "This certificate confirms registration with the consultancy only. It is not a government document, a scholarship award, an approval by any scholarship provider, or a guarantee of any scholarship." +
      (settings.footerNote ? ` ${settings.footerNote}` : ""),
    60, 500, { width: W - 120, align: "center" }
  );
  doc.fontSize(8).text(`Verify at ${env.FRONTEND_URL.replace(/\/$/, "")}/verify`, 60, 524, { width: W - 120, align: "center" });

  return { pdf: await toBuffer(doc), fileName: `Registration-Certificate-${cert.certificateNo}.pdf` };
}

export async function renderReceiptPdf(paymentId: string): Promise<{ pdf: Buffer; fileName: string }> {
  const p = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { student: { include: { profile: { include: { college: true } } } }, academicYear: true, transactions: { orderBy: { createdAt: "desc" } } },
  });
  if (!p) throw notFound("Payment not found");
  const consultancy = await getSetting("consultancy");
  const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `Receipt ${p.receiptNo}`, Author: consultancy.name } });
  const W = doc.page.width;

  drawEmblem(doc, 50, 45, 50);
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(16).text(consultancy.name, 112, 52);
  doc.font("Helvetica").fontSize(9).fillColor("#555").text([consultancy.address, consultancy.phone, consultancy.email].filter(Boolean).join("  |  "), 112, 74, { width: W - 160 });
  doc.moveTo(50, 110).lineTo(W - 50, 110).lineWidth(1.5).stroke(GOLD);

  doc.fillColor(SAFFRON).font("Helvetica-Bold").fontSize(14).text(p.status === "REFUNDED" ? "PAYMENT RECEIPT (REFUNDED)" : "PAYMENT RECEIPT", 50, 125);
  const rows: Array<[string, string]> = [
    ["Receipt No", p.receiptNo],
    ["Date", dmy(p.paidAt ?? p.createdAt)],
    ["Student", p.student.profile?.fullName ?? "—"],
    ["Registration ID", p.student.registrationId ?? "—"],
    ["College", p.student.profile?.college?.name ?? "—"],
    ["Academic year", p.academicYear?.label ?? "—"],
    ["Description", "Consultancy registration / service fee"],
    ["Payment method", p.method === "OFFLINE" ? "Recorded by office (offline)" : "Online"],
    ["Gateway order ID", p.razorpayOrderId ?? "—"],
    ["Gateway payment ID", p.transactions.find((t) => t.razorpayPaymentId)?.razorpayPaymentId ?? "—"],
    ["Status", p.status],
  ];
  let y = 160;
  doc.font("Helvetica").fontSize(10.5);
  for (const [k, v] of rows) {
    doc.fillColor("#666").text(k, 50, y, { width: 150 });
    doc.fillColor("#111").text(v, 210, y, { width: W - 260 });
    y += 22;
  }
  doc.rect(50, y + 10, W - 100, 44).fill("#F4F6FB");
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(13).text("Amount paid", 66, y + 25).text(inr(Number(p.amount)), 0, y + 25, { align: "right", width: W - 66 });
  doc.font("Helvetica-Oblique").fontSize(8.5).fillColor("#777").text(
    "This receipt is for the consultancy's registration/service fee. It is not a scholarship award. Computer generated receipt.",
    50, y + 80, { width: W - 100 }
  );
  return { pdf: await toBuffer(doc), fileName: `Receipt-${p.receiptNo}.pdf` };
}

/** Public verification payload — deliberately limited: no contact details, documents, scores or financial data. */
export async function verifyCertificate(code: string) {
  const cert = await prisma.certificate.findFirst({
    where: { OR: [{ certificateNo: code.trim() }, { qrToken: code.trim() }] },
    include: { student: { include: { profile: { select: { fullName: true } } } } },
  });
  const consultancy = await getSetting("consultancy");
  if (!cert) return { valid: false as const, reason: "No certificate found for this number" };
  if (cert.revokedAt) return { valid: false as const, reason: "This certificate has been revoked", certificateNo: cert.certificateNo };
  return {
    valid: true as const,
    certificateNo: cert.certificateNo,
    certificateType: "Registration with consultancy (not a scholarship award)",
    studentName: cert.student.profile?.fullName ?? "",
    registrationId: cert.student.registrationId,
    consultancyName: consultancy.name,
    registeredOn: cert.student.registeredAt ?? cert.issuedAt,
    issuedOn: cert.issuedAt,
  };
}
