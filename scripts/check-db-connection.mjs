import dotenv from "dotenv";
import { Client } from "pg";

// Node scripts do not load Next.js' .env.local automatically.
dotenv.config({ path: ".env.local" });
dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error("DATABASE_URL tidak ditemukan. Periksa file .env.local.");
  process.exit(1);
}

const client = new Client({
  connectionString,
  connectionTimeoutMillis: 8000,
  query_timeout: 8000,
});

try {
  await client.connect();
  const result = await client.query(
    "select current_database() as database, 1 as connected",
  );
  console.log("Koneksi PostgreSQL berhasil.");
  console.log(`Database: ${result.rows[0].database}`);
  console.log("Status: connected");
} catch (error) {
  console.error("Koneksi PostgreSQL gagal.");
  console.error(error instanceof Error ? error.message : "Unknown connection error");
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
