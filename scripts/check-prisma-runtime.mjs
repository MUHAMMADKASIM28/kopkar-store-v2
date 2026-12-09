import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required for the Prisma runtime smoke test.");
}

const adapter = new PrismaPg({ connectionString, max: 1, connectionTimeoutMillis: 5_000 });
const prisma = new PrismaClient({ adapter });

try {
  const result = await prisma.$queryRaw\`SELECT 1::int AS ok\`;
  if (result[0]?.ok !== 1) {
    throw new Error("Prisma PostgreSQL runtime smoke test returned an unexpected result.");
  }
  console.log("Prisma PostgreSQL runtime smoke test passed.");
} finally {
  await prisma.$disconnect();
}
