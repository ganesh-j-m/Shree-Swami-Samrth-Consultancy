import type { Request } from "express";
import { prisma, Prisma, Tx } from "./prisma";

type Entry = {
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Prisma.InputJsonValue;
};

/** Records who did what. Used for every admin / staff mutation and sensitive student actions. */
export async function audit(req: Request | null, entry: Entry, tx?: Tx, userId?: string | null) {
  const db = tx ?? prisma;
  await db.adminActivityLog.create({
    data: {
      userId: userId ?? req?.user?.id ?? null,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      details: entry.details,
      ipAddress: req?.ip ?? null,
      userAgent: req?.headers["user-agent"]?.slice(0, 250) ?? null,
    },
  });
}
