import "dotenv/config";
import { defineConfig } from "prisma/config";

// A local-only fallback allows schema validation and client generation without
// database credentials. Introspection and migration commands must use a real
// DATABASE_URL supplied through the environment or an untracked .env file.
const datasourceUrl =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@127.0.0.1:5432/kopkar_store";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: datasourceUrl,
  },
});
