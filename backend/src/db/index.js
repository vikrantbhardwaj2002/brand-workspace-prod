// Opens the SQLite database (Node's built-in node:sqlite), creates the tables from
// schema.sql and loads the sample data the first time.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "../config.js";
import { seed, SAMPLE_PASSWORDS } from "./seed.js";
import { migrate } from "./migrate.js";
import { storedPassword, verifyPassword } from "../auth.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function openDatabase(dbPath = config.dbPath) {
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(fs.readFileSync(path.join(here, "schema.sql"), "utf8"));
  migrate(db); // columns added after this database was created
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM users").get();
  if (count === 0) transaction(db, () => seed(db));
  else convertOldHashedPasswords(db);
  return db;
}

// Databases created before passwords were kept in plain text hold "scrypt$..." values.
// Rows whose password is one of the sample passwords are switched to plain text here;
// any other hashed row is switched the next time that user signs in (services/users.js).
function convertOldHashedPasswords(db) {
  const rows = db.prepare("SELECT id, password_hash FROM users WHERE password_hash LIKE 'scrypt$%'").all();
  const update = db.prepare("UPDATE users SET password_hash = ? WHERE id = ?");
  for (const row of rows) {
    const plain = SAMPLE_PASSWORDS.find((candidate) => verifyPassword(candidate, row.password_hash));
    if (plain) update.run(storedPassword(plain), row.id);
  }
}

// Runs fn inside BEGIN/COMMIT; rolls everything back if fn throws.
export function transaction(db, fn) {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export const nowIso = () => new Date().toISOString();
