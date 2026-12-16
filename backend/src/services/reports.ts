import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { prisma, Prisma } from "../lib/prisma";
import { studentScope, type AuthUser } from "../middleware/auth";
import { getSetting } from "./settings";

export const REPORT_TYPES = ["students", "payments", "awards", "colleges", "scholarships", "success", "periodic"] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const reportQuery = z.object({
  format: z.enum(["json", "xlsx", "csv", "pdf"]).default("json"),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  collegeId: z.coerce.number().int().optional(),
  scholarshipId: z.string().optional(),
  academicYearId: z.coerce.number().int().optional(),
  period: z.enum(["daily", "monthly", "annual"]).default("monthly"),
});
export type ReportParams = z.infer<typeof reportQuery>;

type Cell = string | number | null;
export interface Report {
  title: string;
  columns: string[];
  rows: Cell[][];
}

const dmy = (d?: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const range = (field: string, p: ReportParams) => ({
  [field]: { ...(p.from ? { gte: p.from } : {}), ...(p.to ? { lte: new Date(p.to.getTime() + 864e5 - 1) } : {}) },
});
const hasRange = (p: ReportParams) => Boolean(p.from || p.to);

export async function buildReport(type: ReportType, p: ReportParams, u: AuthUser): Promise<Report> {
  const scope = studentScope(u);
  const collegeWhere = p.collegeId ? { profile: { is: { collegeId: p.collegeId } } } : {};
  const sw: Prisma.StudentWhereInput = { deletedAt: null, ...scope, ...collegeWhere, ...(p.academicYearId ? { academicYearId: p.academicYearId } : {}) };

  switch (type) {
    case "students": {
      const rows = await prisma.student.findMany({
        where: { ...sw, ...(hasRange(p) ? range("createdAt", p) : {}) },
        include: { profile: { include: { college: true, course: true } }, user: { select: { isActive: true, loginId: true } }, academicYear: true },
        orderBy: { createdAt: "desc" },
        take: 20000,
      });
      return {
        title: "Student register",
        columns: ["Registration ID", "Login ID", "Name", "Mobile", "Email", "College", "Course", "PRN", "District", "Academic year", "Status", "Active", "Registered on", "Created on"],
        rows: rows.map((s) => [s.registrationId, s.user.loginId, s.profile?.fullName ?? "", s.profile?.mobile ?? "", s.profile?.email ?? "", s.profile?.college?.name ?? "", s.profile?.course?.name ?? "", s.profile?.prn ?? "", s.profile?.district ?? "", s.academicYear?.label ?? "", s.status, s.user.isActive ? "Yes" : "No", dmy(s.registeredAt), dmy(s.createdAt)]),
      };
    }
    case "payments": {
      const rows = await prisma.payment.findMany({
        where: { student: sw, ...(hasRange(p) ? range("createdAt", p) : {}) },
        include: { student: { include: { profile: { include: { college: true } } } }, transactions: { where: { razorpayPaymentId: { not: null } }, take: 1 } },
        orderBy: { createdAt: "desc" },
        take: 20000,
      });
      return {
        title: "Payments",
        columns: ["Receipt", "Student", "Registration ID", "College", "Amount (INR)", "Status", "Method", "Paid on", "Gateway order", "Gateway payment", "Created"],
        rows: rows.map((x) => [x.receiptNo, x.student.profile?.fullName ?? "", x.student.registrationId, x.student.profile?.college?.name ?? "", Number(x.amount), x.status, x.method, dmy(x.paidAt), x.razorpayOrderId, x.transactions[0]?.razorpayPaymentId ?? "", dmy(x.createdAt)]),
      };
    }
    case "awards": {
      const rows = await prisma.scholarshipAward.findMany({
        where: { application: { student: sw, ...(p.scholarshipId ? { scholarshipId: p.scholarshipId } : {}) }, ...(hasRange(p) ? range("awardDate", p) : {}) },
        include: { application: { include: { scholarship: true, student: { include: { profile: { include: { college: true } } } } } } },
        orderBy: { awardDate: "desc" },
        take: 20000,
      });
      return {
        title: "Scholarship awards",
        columns: ["Student", "Registration ID", "College", "Scholarship", "Provider", "Amount (INR)", "Award date", "Verification", "Application status"],
        rows: rows.map((a) => [a.application.student.profile?.fullName ?? "", a.application.student.registrationId, a.application.student.profile?.college?.name ?? "", a.application.scholarship.name, a.application.scholarship.provider, Number(a.amount), dmy(a.awardDate), a.verificationStatus, a.application.status]),
      };
    }
    case "scholarships": {
      const rows = await prisma.$queryRaw<any[]>`
        SELECT sch.name, sch.provider, sch.category::text AS category, sch.status::text AS status, sch.deadline,
          count(a.id)::int AS applications,
          count(a.id) FILTER (WHERE a.status = 'APPROVED')::int AS approved,
          count(a.id) FILTER (WHERE a.status = 'REJECTED')::int AS rejected,
          count(a.id) FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded,
          coalesce(sum(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'), 0)::float8 AS amount
        FROM "Scholarship" sch
        LEFT JOIN "ScholarshipApplication" a ON a."scholarshipId" = sch.id
        LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
        WHERE sch."deletedAt" IS NULL ${p.scholarshipId ? Prisma.sql`AND sch.id = ${p.scholarshipId}` : Prisma.empty}
        GROUP BY sch.id ORDER BY applications DESC, sch.name`;
      return {
        title: "Scholarship-wise report",
        columns: ["Scholarship", "Provider", "Category", "Status", "Deadline", "Applications", "Approved", "Rejected", "Awarded (verified)", "Amount awarded (INR)"],
        rows: rows.map((r) => [r.name, r.provider, r.category, r.status, dmy(r.deadline), r.applications, r.approved, r.rejected, r.awarded, r.amount]),
      };
    }
    case "colleges": {
      const ids = u.role === "SUPER_ADMIN" ? [] : u.collegeScope;
      const rows = await prisma.$queryRaw<any[]>`
        SELECT c.name, c.district,
          count(DISTINCT s.id)::int AS students,
          count(DISTINCT s.id) FILTER (WHERE s.status = 'REGISTERED')::int AS registered,
          coalesce(sum(p.amount) FILTER (WHERE p.status = 'SUCCESS'), 0)::float8 AS revenue,
          count(DISTINCT a.id)::int AS applications,
          count(DISTINCT a."studentId") FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded_students,
          coalesce(sum(aw.amount) FILTER (WHERE aw."verificationStatus" = 'APPROVED'), 0)::float8 AS award_amount
        FROM "College" c
        LEFT JOIN "StudentProfile" sp ON sp."collegeId" = c.id
        LEFT JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
        LEFT JOIN "Payment" p ON p."studentId" = s.id
        LEFT JOIN "ScholarshipApplication" a ON a."studentId" = s.id
        LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
        WHERE c."deletedAt" IS NULL ${ids.length ? Prisma.sql`AND c.id IN (${Prisma.join(ids)})` : Prisma.empty} ${p.collegeId ? Prisma.sql`AND c.id = ${p.collegeId}` : Prisma.empty}
        GROUP BY c.id ORDER BY students DESC, c.name`;
      return {
        title: "College-wise report",
        columns: ["College", "District", "Students", "Registered", "Revenue (INR)", "Applications", "Students awarded", "Amount awarded (INR)"],
        rows: rows.map((r) => [r.name, r.district, r.students, r.registered, r.revenue, r.applications, r.awarded_students, r.award_amount]),
      };
    }
    case "success": {
      const rows = await prisma.$queryRaw<any[]>`
        SELECT sch.name,
          count(a.id)::int AS applications,
          count(a.id) FILTER (WHERE aw."verificationStatus" = 'APPROVED')::int AS awarded
        FROM "Scholarship" sch
        LEFT JOIN "ScholarshipApplication" a ON a."scholarshipId" = sch.id
        LEFT JOIN "ScholarshipAward" aw ON aw."applicationId" = a.id
        WHERE sch."deletedAt" IS NULL
        GROUP BY sch.id HAVING count(a.id) > 0 ORDER BY awarded DESC`;
      return {
        title: "Student success report",
        columns: ["Scholarship", "Applications", "Verified awards", "Success rate (%)"],
        rows: rows.map((r) => [r.name, r.applications, r.awarded, r.applications ? Math.round((r.awarded / r.applications) * 1000) / 10 : 0]),
      };
    }
    case "periodic": {
      const unit = p.period === "daily" ? "day" : p.period === "annual" ? "year" : "month";
      const fmt = p.period === "daily" ? "YYYY-MM-DD" : p.period === "annual" ? "YYYY" : "YYYY-MM";
      const from = p.from ?? new Date(Date.now() - (p.period === "daily" ? 30 : p.period === "monthly" ? 365 : 365 * 5) * 864e5);
      const to = p.to ?? new Date();
      const ids = u.role === "SUPER_ADMIN" ? [] : u.collegeScope;
      const f = ids.length ? Prisma.sql`AND sp."collegeId" IN (${Prisma.join(ids)})` : Prisma.empty;
      const [regs, pays] = await Promise.all([
        prisma.$queryRaw<any[]>`SELECT to_char(date_trunc(${unit}, s."createdAt"), ${fmt}) AS k, count(*)::int AS n FROM "Student" s LEFT JOIN "StudentProfile" sp ON sp."studentId" = s.id WHERE s."deletedAt" IS NULL AND s."createdAt" BETWEEN ${from} AND ${to} ${f} GROUP BY 1`,
        prisma.$queryRaw<any[]>`SELECT to_char(date_trunc(${unit}, p."paidAt"), ${fmt}) AS k, count(*)::int AS n, sum(p.amount)::float8 AS amt FROM "Payment" p LEFT JOIN "StudentProfile" sp ON sp."studentId" = p."studentId" WHERE p.status = 'SUCCESS' AND p."paidAt" BETWEEN ${from} AND ${to} ${f} GROUP BY 1`,
      ]);
      const keys = [...new Set([...regs.map((r) => r.k), ...pays.map((r) => r.k)])].sort();
      const R = new Map(regs.map((r) => [r.k, r.n]));
      const P = new Map(pays.map((r) => [r.k, r]));
      return {
        title: `${p.period[0].toUpperCase()}${p.period.slice(1)} report`,
        columns: ["Period", "New students", "Successful payments", "Revenue (INR)"],
        rows: keys.map((k) => [k, R.get(k) ?? 0, P.get(k)?.n ?? 0, P.get(k)?.amt ?? 0]),
      };
    }
  }
}

// ─────────────────────────── Exporters ───────────────────────────

/** Neutralises spreadsheet formula injection (cells starting with = + - @ are executed by Excel). */
const safeCell = (v: Cell): Cell => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCsv(r: Report): string {
  const esc = (v: Cell) => {
    const s = String(safeCell(v) ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [r.columns, ...r.rows].map((row) => row.map(esc).join(",")).join("\r\n");
}

export async function toXlsx(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(r.title.slice(0, 31));
  ws.addRow(r.columns).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E2B55" } };
  r.rows.forEach((row) => ws.addRow(row.map(safeCell)));
  ws.columns.forEach((c, i) => {
    const longest = Math.max(r.columns[i].length, ...r.rows.slice(0, 200).map((row) => String(row[i] ?? "").length));
    c.width = Math.min(45, Math.max(10, longest + 2));
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function toPdf(r: Report): Promise<Buffer> {
  const consultancy = await getSetting("consultancy");
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 30, info: { Title: r.title, Author: consultancy.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));

  const W = doc.page.width - 60;
  const colW = W / r.columns.length;
  const header = () => {
    doc.fillColor("#1E2B55").font("Helvetica-Bold").fontSize(14).text(`${consultancy.name} — ${r.title}`, 30, 30);
    doc.font("Helvetica").fontSize(8).fillColor("#666").text(`Generated ${new Date().toLocaleString("en-IN")}  |  ${r.rows.length} rows`, 30, 50);
    const y = 68;
    doc.rect(30, y, W, 18).fill("#1E2B55");
    doc.fillColor("#fff").font("Helvetica-Bold").fontSize(7.5);
    r.columns.forEach((c, i) => doc.text(c, 33 + i * colW, y + 5, { width: colW - 4, height: 12, ellipsis: true, lineBreak: false }));
    return y + 22;
  };
  let y = header();
  doc.font("Helvetica").fontSize(7.5);
  r.rows.forEach((row, idx) => {
    if (y > doc.page.height - 45) {
      doc.addPage();
      y = header();
      doc.font("Helvetica").fontSize(7.5);
    }
    if (idx % 2 === 0) doc.rect(30, y - 2, W, 14).fill("#F4F6FB");
    doc.fillColor("#111");
    row.forEach((c, i) => doc.text(String(c ?? ""), 33 + i * colW, y + 1, { width: colW - 4, height: 11, ellipsis: true, lineBreak: false }));
    y += 14;
  });
  doc.end();
  return done;
}

export async function sendReport(res: import("express").Response, report: Report, format: ReportParams["format"], base: string) {
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "json") return res.json(report);
  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${base}-${stamp}.csv"`);
    return res.send(toCsv(report));
  }
  if (format === "xlsx") {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${base}-${stamp}.xlsx"`);
    return res.send(await toXlsx(report));
  }
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${base}-${stamp}.pdf"`);
  return res.send(await toPdf(report));
}
