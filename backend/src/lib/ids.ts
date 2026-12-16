import { Tx } from "./prisma";

/** Atomic, gap-tolerant sequence. Must run inside a transaction so a failure rolls the number back. */
export async function nextSequence(tx: Tx, key: string): Promise<number> {
  const row = await tx.counter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return row.value;
}

const pad = (n: number, w = 6) => String(n).padStart(w, "0");

/** "2025-26" -> "2526" */
export function shortYear(label: string): string {
  const m = label.match(/(\d{2})(\d{2})\D+(\d{2})/);
  if (m) return `${m[2]}${m[3]}`;
  return label.replace(/\D/g, "").slice(-4).padStart(4, "0");
}

export async function newRegistrationId(tx: Tx, yearLabel: string) {
  return `SSC-${shortYear(yearLabel)}-${pad(await nextSequence(tx, "registration"))}`;
}

export async function newCertificateNo(tx: Tx) {
  return `SSC-CERT-${new Date().getFullYear()}-${pad(await nextSequence(tx, "certificate"))}`;
}

export async function newReceiptNo(tx: Tx) {
  return `RCPT-${new Date().getFullYear()}-${pad(await nextSequence(tx, "receipt"))}`;
}

export async function newStudentLoginId(tx: Tx) {
  return `STU${pad(await nextSequence(tx, "student-login"), 6)}`;
}

/** Academic year label for a date, Indian academic calendar (June start). */
export function academicYearLabel(d = new Date()): string {
  const y = d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
}
