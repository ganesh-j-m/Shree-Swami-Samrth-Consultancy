import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "../generated/prisma/client";
import { env } from "../config/env";

export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL, max: 10, idleTimeoutMillis: 300_000, connectionTimeoutMillis: 15_000, keepAlive: true }),
});

export type Tx = Prisma.TransactionClient;
export { Prisma };
