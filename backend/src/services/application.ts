import { randomUUID } from "node:crypto";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { prisma, Prisma } from "../lib/prisma";
import { badRequest, conflict, notFound } from "../lib/http";
import { decrypt, encrypt, maskLast4 } from "../lib/crypto";
import { nextSequence } from "../lib/ids";
import { drawLetterhead, getBrand, NAVY, SAFFRON, stampFooters } from "./brand";

// ───────────────────────── The 14 document slots (13 categories; Aadhaar front/back are separate files) ─────────────────────────
export interface DocSlot { key: string; label: string; required: boolean; imageOnly?: boolean; type: "PHOTO" | "AADHAAR" | "INCOME_CERTIFICATE" | "BONAFIDE" | "MARKSHEET" | "OTHER"; name: string; hint?: string }
export const DOC_SLOTS: DocSlot[] = [
  { key: "PASSPORT_PHOTO", label: "Passport Size Photo", required: true, imageOnly: true, type: "PHOTO", name: "PassportPhoto" },
  { key: "AADHAAR_FRONT", label: "Aadhaar Card – Front", required: true, type: "AADHAAR", name: "AadhaarFront" },
  { key: "AADHAAR_BACK", label: "Aadhaar Card – Back", required: true, type: "AADHAAR", name: "AadhaarBack" },
  { key: "INCOME_CERTIFICATE", label: "Income Certificate (Current Year)", required: true, type: "INCOME_CERTIFICATE", name: "IncomeCertificate" },
  { key: "BANK_PASSBOOK", label: "Bank Passbook", required: true, type: "OTHER", name: "BankPassbook" },
  { key: "BONAFIDE", label: "Bonafide Certificate", required: true, type: "BONAFIDE", name: "Bonafide" },
  { key: "MARKSHEET_10", label: "10th Marksheet", required: true, type: "MARKSHEET", name: "10thMarksheet" },
  { key: "SANAD_10", label: "10th Sanad", required: true, type: "OTHER", name: "10thSanad" },
  { key: "MARKSHEET_12", label: "12th Marksheet", required: true, type: "MARKSHEET", name: "12thMarksheet" },
  { key: "CASTE_CERTIFICATE", label: "Cast Certificate (optional)", required: false, type: "OTHER", name: "CastCertificate" },
  { key: "PREVIOUS_MARKSHEET", label: "Previous Year Mark Sheet", required: true, type: "MARKSHEET", name: "PreviousYearMarksheet" },
  { key: "CURRENT_BONAFIDE", label: "College/School Bonafide (Current Year)", required: true, type: "BONAFIDE", name: "CurrentYearBonafide" },
  { key: "FEES_RECEIPT", label: "College/School Fees Paid Receipt (Current Year)", required: true, type: "OTHER", name: "FeesReceipt" },
  { key: "COLLEGE_FEE_STRUCTURE", label: "College Fees Structure (take it from college)", required: true, type: "OTHER", name: "CollegeFeesStructure", hint: "Take it from your college office" },
];
export const slotByKey = (k: string) => DOC_SLOTS.find((s) => s.key === k);

/** Keeps the name safe for downloads: letters/digits/space/_/- only. */
export const suggestFileName = (studentName: string, slot: DocSlot, ext: string) =>
  `${(studentName || "Student").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "") || "Student"}_${slot.name}.${ext}`;

// ───────────────────────── The 39-field Final Information Form ─────────────────────────
export const FORM_FIELDS = [
  "fullName", "singleParent", "deceasedParent", "parentDeathYear", "casteCategory", "annualFamilyIncome", "differentlyAbled", "siblings", "aadhaarAddress",
  "email", "mobile", "whatsapp", "parentMobile",
  "school10Name", "percent10", "passYear10", "totalMarks10", "obtained10", "roll10", "group12", "college12Name", "percent12", "passYear12", "totalMarks12", "obtained12", "roll12",
  "courseName", "courseDuration", "lastResult", "currentYear", "instituteName", "courseEndYear",
  "fatherNameMobile", "motherNameMobile", "fatherIncome", "reference", "bankHolderName", "bankAccountNumber", "ifsc",
] as const;
export type FormKey = (typeof FORM_FIELDS)[number];

const thisYear = new Date().getFullYear();
const req = (n = 150) => z.string({ required_error: "Required" }).trim().min(1, "Required").max(n);
const phone = z.string({ required_error: "Required" }).trim().regex(/^\d{10}$/, "Enter exactly 10 digits");
const num = (min: number, max: number, msg?: string) => z.coerce.number({ invalid_type_error: msg ?? "Enter a number", required_error: "Required" }).min(min, msg ?? `Minimum ${min}`).max(max, msg ?? `Maximum ${max}`);
const year = (min: number, max: number) => z.coerce.number({ invalid_type_error: "Enter a valid year", required_error: "Required" }).int("Enter a valid year").min(min, `Year must be ${min} or later`).max(max, `Year cannot be after ${max}`);
const optionalYear = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(1950).max(thisYear).optional());

export const finalFormSchema = z
  .object({
    fullName: req(120),
    singleParent: z.enum(["YES", "NO"], { errorMap: () => ({ message: "Select Yes or No" }) }),
    deceasedParent: z.enum(["FATHER", "MOTHER"]).optional(),
    parentDeathYear: optionalYear,
    casteCategory: req(60),
    annualFamilyIncome: num(0, 1e9),
    differentlyAbled: z.enum(["YES", "NO"], { errorMap: () => ({ message: "Select Yes or No" }) }),
    siblings: num(0, 30).pipe(z.number().int("Enter a whole number")),
    aadhaarAddress: req(500).refine((v) => /\b\d{6}\b/.test(v), "Include the 6-digit PIN code"),
    email: z.string({ required_error: "Required" }).trim().toLowerCase().email("Enter a valid email"),
    mobile: phone, whatsapp: phone, parentMobile: phone,
    school10Name: req(150), percent10: num(0, 100, "Percentage must be between 0 and 100"), passYear10: year(1990, thisYear), totalMarks10: num(1, 2000), obtained10: num(0, 2000), roll10: req(40),
    group12: z.enum(["PCB", "PCMB", "OTHER"], { errorMap: () => ({ message: "Select a group" }) }),
    college12Name: req(150), percent12: num(0, 100, "Percentage must be between 0 and 100"), passYear12: year(1990, thisYear), totalMarks12: num(1, 2000), obtained12: num(0, 2000), roll12: req(40),
    courseName: req(120),
    courseDuration: z.enum(["2", "3", "4", "OTHER"], { errorMap: () => ({ message: "Select the course duration" }) }),
    lastResult: req(20).refine((v) => { const n = parseFloat(v); return /^\d{1,3}(\.\d{1,2})?\s*(%|cgpa)?$/i.test(v.trim()) && n >= 0 && n <= 100; }, "Enter CGPA (e.g. 8.5) or percentage (e.g. 72.4%)"),
    currentYear: z.enum(["1", "2", "3", "4", "5"], { errorMap: () => ({ message: "Select your current year" }) }),
    instituteName: req(200),
    courseEndYear: year(thisYear - 1, thisYear + 8),
    fatherNameMobile: req(150), motherNameMobile: req(150), fatherIncome: num(0, 1e9), reference: req(200),
    bankHolderName: req(120),
    bankAccountNumber: z.string({ required_error: "Required" }).trim().regex(/^\d{9,18}$/, "Account number must be 9–18 digits"),
    ifsc: z.string({ required_error: "Required" }).trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC (e.g. SBIN0001234)"),
  })
  .superRefine((d, ctx) => {
    if (d.singleParent === "YES") {
      if (!d.deceasedParent) ctx.addIssue({ code: "custom", path: ["deceasedParent"], message: "Select which parent passed away" });
      if (!d.parentDeathYear) ctx.addIssue({ code: "custom", path: ["parentDeathYear"], message: "Enter the year (e.g. 2018)" });
    }
    if (d.obtained10 > d.totalMarks10) ctx.addIssue({ code: "custom", path: ["obtained10"], message: "Obtained marks cannot exceed total marks" });
    if (d.obtained12 > d.totalMarks12) ctx.addIssue({ code: "custom", path: ["obtained12"], message: "Obtained marks cannot exceed total marks" });
    if (d.passYear12 < d.passYear10) ctx.addIssue({ code: "custom", path: ["passYear12"], message: "12th passing year cannot be before the 10th passing year" });
  });

export type FormData = Record<string, any>;

/** Parses the form and returns per-field error messages (used both for submit and for the final review). */
export function validateForm(raw: FormData) {
  const r = finalFormSchema.safeParse({ ...raw, singleParent: raw.singleParent, ifsc: typeof raw.ifsc === "string" ? raw.ifsc : raw.ifsc });
  if (r.success) return { ok: true as const, data: r.data };
  const fieldErrors: Record<string, string> = {};
  for (const i of r.error.issues) { const k = String(i.path[0] ?? "_"); fieldErrors[k] ??= i.message; }
  return { ok: false as const, fieldErrors };
}

const clean = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 600) : typeof v === "number" && Number.isFinite(v) ? v : "");

/** Draft: only known keys, simple values. The bank account number is encrypted before it touches the database. */
export function sanitizeDraft(input: FormData): FormData {
  const out: FormData = {};
  for (const k of FORM_FIELDS) {
    if (!(k in input)) continue;
    const v = clean(input[k]);
    if (k === "bankAccountNumber") {
      const digits = String(v).replace(/\s+/g, "");
      if (digits && !/^\d{1,18}$/.test(digits)) continue; // never store junk in the encrypted slot
      if (digits) { out.bankAccountEnc = encrypt(digits); out.bankAccountLast4 = digits.slice(-4); }
      continue;
    }
    out[k] = k === "ifsc" ? String(v).toUpperCase() : v;
  }
  return out;
}

/** Same data back for the owner/admin form. `reveal: false` masks the account number. */
export function presentForm(stored: FormData, reveal: boolean): FormData {
  const { bankAccountEnc, bankAccountLast4, ...rest } = stored ?? {};
  const out: FormData = { ...rest };
  if (bankAccountEnc) out.bankAccountNumber = reveal ? decrypt(bankAccountEnc) : maskLast4(String(bankAccountLast4 ?? ""));
  return out;
}

export const mergeDraft = (existing: FormData, patch: FormData) => {
  const next = { ...existing, ...sanitizeDraft(patch) };
  if (patch.singleParent === "NO") { delete next.deceasedParent; delete next.parentDeathYear; }
  return next;
};

export async function ensureApplication(studentId: string) {
  return prisma.finalApplication.upsert({ where: { studentId }, create: { studentId }, update: {} });
}

/** Locks the information and issues the application reference. A second call after approval of an edit creates a new version. */
export async function submitInformation(studentId: string, userId: string, note?: string) {
  const app = await ensureApplication(studentId);
  if (!["DRAFT", "CORRECTION_REQUIRED"].includes(app.status)) throw conflict("This information has already been submitted and is locked. Use 'Request correction' if something must be changed.", "LOCKED");
  const current = presentForm(app.data as FormData, true);
  const v = validateForm(current);
  if (!v.ok) throw badRequest("Please correct the highlighted fields before submitting", { fieldErrors: v.fieldErrors });
  const stored = { ...(app.data as FormData) };
  return prisma.$transaction(async (tx) => {
    const year = new Date().getFullYear();
    const ref = app.applicationRef ?? `SSC-APP-${year}-${String(await nextSequence(tx, "application-ref")).padStart(6, "0")}`;
    const version = app.currentVersion + 1;
    await tx.finalApplicationVersion.create({ data: { id: randomUUID(), applicationId: app.id, version, data: stored as Prisma.InputJsonValue, note: note ?? (version === 1 ? "Initial submission" : "Resubmitted after correction"), submittedById: userId } });
    return tx.finalApplication.update({ where: { id: app.id }, data: { status: app.submittedAt ? "SUBMITTED" : "INFO_SUBMITTED", currentVersion: version, applicationRef: ref, infoSubmittedAt: new Date(), adminRemarks: app.status === "CORRECTION_REQUIRED" ? null : app.adminRemarks } });
  });
}

export async function documentSummary(studentId: string) {
  const docs = await prisma.uploadedDocument.findMany({ where: { studentId, slot: { not: null }, deletedAt: null } });
  const by = new Map(docs.map((d) => [d.slot!, d]));
  const required = DOC_SLOTS.filter((s) => s.required);
  const uploaded = required.filter((s) => by.has(s.key)).length;
  const missing = required.filter((s) => !by.has(s.key)).map((s) => s.label);
  const rejected = DOC_SLOTS.filter((s) => by.get(s.key)?.verificationStatus === "REJECTED").map((s) => s.label);
  const approved = DOC_SLOTS.filter((s) => by.get(s.key)?.verificationStatus === "VERIFIED").length;
  return { requiredTotal: required.length, uploaded, pending: required.length - uploaded, missing, rejected, approved, totalUploaded: docs.length, complete: missing.length === 0 && rejected.length === 0 };
}

export type StageLabel = "Registration Confirmed" | "Information Pending" | "Documents Pending" | "Application Submitted" | "Under Review" | "Correction Required" | "Documents Verified" | "Application Approved" | "Application Rejected";

export function stageLabel(app: { status: string; infoSubmittedAt: Date | null; data: unknown } | null, docsComplete: boolean): StageLabel {
  if (!app) return "Registration Confirmed";
  switch (app.status) {
    case "SUBMITTED": return "Application Submitted";
    case "UNDER_REVIEW": return "Under Review";
    case "CORRECTION_REQUIRED": return "Correction Required";
    case "DOCUMENTS_VERIFIED": return "Documents Verified";
    case "APPROVED": return "Application Approved";
    case "REJECTED": return "Application Rejected";
    case "INFO_SUBMITTED": return "Documents Pending";
    default: return Object.keys((app.data as object) ?? {}).length ? "Information Pending" : "Registration Confirmed";
  }
}

// ───────────────────────── PDFs ─────────────────────────
const ascii = (v: unknown) => String(v ?? "").replace(/\u2022/g, "X").replace(/[^\u0020-\u00FF\u20B9]/g, "?");
const dmy = (d?: Date | string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" }) : "—");

function kv(doc: PDFKit.PDFDocument, rows: Array<[string, unknown]>, x: number, y: number, w: number) {
  rows.forEach(([k, v], i) => {
    if (y > doc.page.height - 70) { doc.addPage(); y = 60; }
    if (i % 2 === 0) doc.rect(x, y - 3, w, 20).fill("#F4F6FB");
    doc.fillColor("#475569").font("Helvetica-Bold").fontSize(9).text(k, x + 8, y + 2, { width: w * 0.42, lineBreak: false, ellipsis: true });
    doc.fillColor("#0f172a").font("Helvetica").fontSize(9.5).text(ascii(v) || "—", x + w * 0.45, y + 1, { width: w * 0.53, lineBreak: false, ellipsis: true });
    y += 20;
  });
  return y;
}

const toBuf = (doc: PDFKit.PDFDocument) => new Promise<Buffer>((res) => { const c: Buffer[] = []; doc.on("data", (d) => c.push(d)); doc.on("end", () => res(Buffer.concat(c))); doc.end(); });

/** Registration Confirmation — only available after the Admin has verified the registration payment. */
export async function renderRegistrationConfirmationPdf(studentId: string) {
  const s = await prisma.student.findUnique({ where: { id: studentId }, include: { profile: { include: { college: true } }, payments: { where: { status: "SUCCESS", purpose: "REGISTRATION_FEE" }, orderBy: { paidAt: "desc" }, take: 1 } } });
  if (!s || s.status !== "REGISTERED") throw notFound("Registration is not confirmed yet");
  const b = await getBrand();
  const p = s.payments[0];
  const doc = new PDFDocument({ size: "A4", margins: { top: 40, bottom: 56, left: 48, right: 48 }, bufferPages: true, info: { Title: `Registration Confirmation ${s.registrationId}`, Author: b.name } });
  let y = drawLetterhead(doc, b, "REGISTRATION CONFIRMATION");
  const W = doc.page.width - 96;
  doc.roundedRect(48, y + 2, W, 44, 8).fill("#ECFDF5");
  doc.fillColor("#047857").font("Helvetica-Bold").fontSize(12).text("Registration confirmed – payment verified", 62, y + 11, { width: W - 28 });
  doc.fillColor("#065f46").font("Helvetica").fontSize(8.5).text("This document confirms registration with the consultancy only. It is not a government document and does not guarantee any scholarship.", 62, y + 28, { width: W - 28 });
  y += 62;
  y = kv(doc, [
    ["Student full name", s.profile?.fullName], ["Registration ID", s.registrationId], ["College name", s.profile?.college?.name], ["Mobile number", s.profile?.mobile],
    ["Registration date", dmy(s.registeredAt)], ["Payment reference ID", p?.referenceId ?? p?.receiptNo], ["Receipt number", p?.receiptNo],
    ["Payment verification status", "VERIFIED"], ["Payment verified on", dmy(p?.reviewedAt ?? p?.paidAt)],
  ], 48, y, W);
  y += 14;
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(10).text("Official contact details", 48, y); y += 16;
  y = kv(doc, [["Organisation", b.name], ["Address", b.address], ["Phone", b.phone], ["Email", b.email], ["Website", b.website]].filter(([, v]) => v) as Array<[string, unknown]>, 48, y, W);
  doc.fillColor("#64748b").font("Helvetica").fontSize(8.5).text(`PDF generated on ${new Date().toLocaleString("en-IN")}`, 48, y + 14);
  stampFooters(doc, b);
  return { pdf: await toBuf(doc), fileName: `Registration-Confirmation-${s.registrationId}.pdf` };
}

const SECTIONS: Array<[string, Array<[FormKey, string]>]> = [
  ["1. Personal & family background", [["fullName", "Student full name"], ["singleParent", "Single-parent child"], ["deceasedParent", "Parent who passed away"], ["parentDeathYear", "Year of passing"], ["casteCategory", "Cast category"], ["annualFamilyIncome", "Annual family income (INR)"], ["differentlyAbled", "Differently-abled"], ["siblings", "No. of siblings"], ["aadhaarAddress", "Address as per Aadhaar"]]],
  ["2. Contact details", [["email", "Email"], ["mobile", "Mobile"], ["whatsapp", "WhatsApp"], ["parentMobile", "Father/Mother mobile"]]],
  ["3. 10th & 12th details", [["school10Name", "10th school"], ["percent10", "10th %"], ["passYear10", "10th passing year"], ["totalMarks10", "10th total marks"], ["obtained10", "10th obtained marks"], ["roll10", "10th roll no."], ["group12", "12th group"], ["college12Name", "12th college"], ["percent12", "12th %"], ["passYear12", "12th passing year"], ["totalMarks12", "12th total marks"], ["obtained12", "12th obtained marks"], ["roll12", "12th roll no."]]],
  ["4. Current education", [["courseName", "Course"], ["courseDuration", "Duration (years)"], ["lastResult", "Last sem/year CGPA or %"], ["currentYear", "Current academic year"], ["instituteName", "Institute"], ["courseEndYear", "Course passing year"]]],
  ["5. Parents, reference & bank", [["fatherNameMobile", "Father name & mobile"], ["motherNameMobile", "Mother name & mobile"], ["fatherIncome", "Father annual income (INR)"], ["reference", "Reference"], ["bankHolderName", "Name as per passbook"], ["bankAccountNumber", "Bank account number"], ["ifsc", "IFSC"]]],
];

/** Submitted information as a PDF. The bank account number is always masked (last 4 digits only). */
export async function renderInfoPdf(studentId: string) {
  const app = await prisma.finalApplication.findUnique({ where: { studentId }, include: { student: { select: { registrationId: true } } } });
  if (!app || !app.applicationRef) throw notFound("No submitted information found");
  const b = await getBrand();
  const d = presentForm(app.data as FormData, false);
  const doc = new PDFDocument({ size: "A4", margins: { top: 40, bottom: 56, left: 48, right: 48 }, bufferPages: true, info: { Title: `Application ${app.applicationRef}`, Author: b.name } });
  let y = drawLetterhead(doc, b, "FINAL INFORMATION FORM");
  const W = doc.page.width - 96;
  y = kv(doc, [["Application reference", app.applicationRef], ["Registration ID", app.student.registrationId], ["Version", app.currentVersion], ["Submitted on", dmy(app.infoSubmittedAt)], ["Status", app.status.replace(/_/g, " ")]], 48, y, W) + 8;
  for (const [title, fields] of SECTIONS) {
    if (y > doc.page.height - 120) { doc.addPage(); y = 60; }
    doc.rect(48, y, W, 18).fill(NAVY); doc.fillColor("#fff").font("Helvetica-Bold").fontSize(9.5).text(title, 56, y + 5); y += 24;
    y = kv(doc, fields.filter(([k]) => d[k] !== undefined && d[k] !== "").map(([k, l]) => [l, d[k]] as [string, unknown]), 48, y, W) + 8;
  }
  doc.fillColor(SAFFRON).fontSize(8).text("Bank account number is masked for security.", 48, y + 2);
  stampFooters(doc, b);
  return { pdf: await toBuf(doc), fileName: `Application-${app.applicationRef}.pdf` };
}
