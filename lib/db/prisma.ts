import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL belum dikonfigurasi. Prisma belum boleh digunakan sebelum koneksi PostgreSQL disiapkan.",
    );
  }

  const adapter = new PrismaPg({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
  });

  return new PrismaClient({ adapter });
}

/**
 * Shared Prisma Client singleton.
 *
 * Application data access uses Prisma against PostgreSQL. The database provider
 * is configured only through DATABASE_URL and may currently be Supabase
 * PostgreSQL; moving to another PostgreSQL host does not require changing
 * application queries.
 */
export const prisma =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
