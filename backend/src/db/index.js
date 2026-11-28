// Node only: opens the SQLite file (node:sqlite), applies the older fixes in migrate.js, then
// backend/migrations/*.sql, and loads the sample data the first time. Returns the async database (database.js)
// that routes and services use. Production (Cloudflare D1) does not use this file.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromSqlite, withTransaction } from "./database.js";
import { seed } from "./seed.js";
import { migrate } from "./migrate.js";
import { applyMigrations } from "./migrations.js";
import { storedPassword, needsReencoding } from "../passwords.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(here, "../../migrations");

// ":memory:" gives a throw-away database (used by the tests).
export const DEFAULT_DB_PATH = process.env.DB_PATH || path.resolve(here, "../../data/brand_workspace.db");

export function openDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const raw = new DatabaseSync(dbPath);
  raw.exec("PRAGMA foreign_keys = ON");
  migrate(raw); // databases made before backend/migrations/ existed (does nothing on a new one)
  applyMigrations(raw, readMigrationFiles());
  const { count } = raw.prepare("SELECT COUNT(*) AS count FROM users").get();
  if (count === 0) withTransaction(raw, () => seed(raw));
  else encodeOldPasswords(raw);
  return fromSqlite(raw);
}

// Databases created before passwords were base64-encoded hold them in plain text: encode them now.
function encodeOldPasswords(raw) {
  const rows = raw.prepare("SELECT id, password_hash FROM users WHERE password_hash <> ''").all()
    .filter((row) => needsReencoding(row.password_hash));
  const update = raw.prepare("UPDATE users SET password_hash = ? WHERE id = ?");
  for (const row of rows) update.run(storedPassword(row.password_hash), row.id);
}

const readMigrationFiles = () => fs.readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith(".sql"))
  .map((name) => ({ name, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), "utf8") }));
