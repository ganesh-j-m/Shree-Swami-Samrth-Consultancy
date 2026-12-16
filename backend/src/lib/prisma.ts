
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  Prisma,
} from "../generated/prisma/client";

import { env } from "../config/env";

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,

  // Maximum connections per backend process.
  max: 10,

  // Maximum time to establish a connection.
  connectionTimeoutMillis: 10000,

  // Close idle connections after 30 seconds.
  idleTimeoutMillis: 30000,
});

export const prisma = new PrismaClient({
  adapter,

  // Keep production logging lightweight.
  log:
    env.NODE_ENV === "development"
      ? ["error", "warn"]
      : ["error"],
});

export type Tx = Prisma.TransactionClient;

export { Prisma };
