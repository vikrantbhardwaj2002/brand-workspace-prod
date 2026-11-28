// Writes the DATA (no tables) of the local SQLite file as INSERT statements into d1-import.sql,
// ready to load into an empty Cloudflare D1 database whose tables were made by the migrations:
//
//   npm run cf:export-data
//   npx wrangler d1 execute brand-workspace --remote --file=d1-import.sql
//
// Reads backend/data/brand_workspace.db (or DB_PATH). Start the local backend once first, so the
// file has had every migration and its passwords are base64-encoded.
// Skipped: d1_migrations (D1 keeps its own), login_attempts (temporary counts) and
// login_history (local test sign-ins, not real ones). Dummy orders (scripts/dummy-orders.js) are left out too.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { DEFAULT_DB_PATH } from "../src/db/index.js";

const SKIPPED_TABLES = new Set(["d1_migrations", "login_attempts", "login_history"]);
const OUTPUT = "d1-import.sql";

const db = new DatabaseSync(DEFAULT_DB_PATH, { readOnly: true });
const allTables = db.prepare(`SELECT name FROM sqlite_master
  WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid`).all()
  .map((row) => row.name)
  .filter((name) => !SKIPPED_TABLES.has(name));
const tables = parentsFirst(allTables);

// Orders tables so every table comes after the tables its foreign keys point to
// (users before campaigns, campaigns before their history rows). D1 checks foreign keys on
// every INSERT, so a history row inserted before its campaign would fail the whole import.
function parentsFirst(names) {
  const parents = new Map(names.map((name) => [name,
    db.prepare(`PRAGMA foreign_key_list("${name}")`).all().map((fk) => fk.table).filter((t) => t !== name)]));
  const ordered = [];
  const visit = (name, path = []) => {
    if (ordered.includes(name)) return;
    if (path.includes(name)) throw new Error(`Foreign keys form a loop: ${[...path, name].join(" → ")}`);
    for (const parent of parents.get(name) ?? []) visit(parent, [...path, name]);
    ordered.push(name);
  };
  names.forEach((name) => visit(name));
  return ordered;
}

function sqlValue(value) {
  if (value === null) return "NULL";
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString("hex")}'`;
  return `'${String(value).replace(/'/g, "''")}'`;
}

// Rows point at each other (created_by → users.id, ...), so foreign keys are checked only at the end.
const lines = ["PRAGMA defer_foreign_keys = true;"];
let total = 0;
for (const table of tables) {
  // Dummy orders from scripts/dummy-orders.js (order_id "DUMMY-…") never go to D1.
  const notDummy = table === "orders" ? "WHERE order_id NOT LIKE 'DUMMY-%'" : "";
  const rows = db.prepare(`SELECT * FROM "${table}" ${notDummy} ORDER BY rowid`).all(); // users: the system user (id 1) first
  for (const row of rows) {
    const columns = Object.keys(row);
    lines.push(`INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(", ")}) VALUES (${columns.map((c) => sqlValue(row[c])).join(", ")});`);
  }
  console.log(`${table}: ${rows.length} rows`);
  total += rows.length;
}
fs.writeFileSync(OUTPUT, lines.join("\n") + "\n");
console.log(`Wrote ${total} rows to ${OUTPUT}`);
