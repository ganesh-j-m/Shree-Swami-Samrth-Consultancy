import { z } from "zod";

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function pageArgs(q: { page: number; pageSize: number }) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function paged<T>(items: T[], total: number, q: { page: number; pageSize: number }) {
  return { items, total, page: q.page, pageSize: q.pageSize, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) };
}

/** JSON-safe conversion for Prisma Decimal / BigInt / Date values. */
export function plain<T>(v: T): any {
  return JSON.parse(
    JSON.stringify(v, (_k, val) => (typeof val === "bigint" ? Number(val) : val))
  );
}
