// Applies the files in backend/migrations/ that a database has not had yet, in name order, and
// records each one in d1_migrations: the same table `wrangler d1 migrations apply` uses on
// Cloudflare D1. So local (Node), browser-mode and D1 databases all follow one schema history.
//
// `files` is [{ name: "0001_initial.sql", sql: "..." }, ...]. Node reads them from disk
// (db/index.js); browser mode bundles them (src/localApi/db.js).
import { withTransaction } from "./database.js";

export function applyMigrations(raw, files) {
  raw.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`);
  const applied = new Set(raw.prepare("SELECT name FROM d1_migrations").all().map((row) => row.name));
  const pending = files.filter((file) => !applied.has(file.name)).sort((a, b) => a.name.localeCompare(b.name));
  for (const { name, sql } of pending) {
    withTransaction(raw, () => {
      raw.exec(sql);
      raw.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
    });
  }
}
