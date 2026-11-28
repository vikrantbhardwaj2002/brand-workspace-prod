// Browser version of backend/src/db/index.js, used by src/localApi/index.js in browser mode.
// Opens SQLite in the browser (sql.js = SQLite compiled to WebAssembly), applies the same
// backend/migrations/*.sql files, loads the same sample data, and keeps the database in this
// browser's IndexedDB so changes survive a refresh.
//
// Start-up code (schema, migrate, seed) uses node:sqlite's API: db.exec(sql), db.prepare(sql).get/all/run.
// wrap() below gives sql.js that same API; fromSqlite() then gives it the async API the services use.
import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { seed } from "../../../backend/src/db/seed.js";
import { migrate } from "../../../backend/src/db/migrate.js";
import { fromSqlite, withTransaction } from "../../../backend/src/db/database.js";
import { applyMigrations } from "../../../backend/src/db/migrations.js";

// Every backend/migrations/*.sql file, bundled as text: [{ name: "0001_initial.sql", sql }, ...]
const MIGRATION_FILES = Object.entries(
  import.meta.glob("../../../backend/migrations/*.sql", { query: "?raw", import: "default", eager: true }),
).map(([file, sql]) => ({ name: file.split("/").pop(), sql }));

// ── node:sqlite-style wrapper around a sql.js database ─────────────────────────
// node:sqlite takes numbers, strings, null and Uint8Array. Booleans become 1/0, undefined → null.
const bindable = (value) => (value === undefined ? null : typeof value === "boolean" ? Number(value) : value);

function wrap(raw) {
  return {
    sqlJs: raw, // the sql.js database itself (saveDatabase exports it)
    exec(sql) { raw.exec(sql); },
    prepare(sql) {
      const rows = (params) => {
        const stmt = raw.prepare(sql);
        try {
          stmt.bind(params.map(bindable));
          const out = [];
          while (stmt.step()) out.push(stmt.getAsObject());
          return out;
        } finally {
          stmt.free();
        }
      };
      return {
        get: (...params) => rows(params)[0],
        all: (...params) => rows(params),
        run: (...params) => {
          rows(params);
          const lastInsertRowid = raw.exec("SELECT last_insert_rowid()")[0]?.values[0][0] ?? 0;
          return { changes: raw.getRowsModified(), lastInsertRowid };
        },
      };
    },
  };
}

// ── storage: the whole database file as one IndexedDB record ───────────────────
const IDB_NAME = "brand-workspace-local-api";
const IDB_STORE = "files";
const IDB_KEY = "brand_workspace.db";

function idb(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(IDB_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(IDB_STORE, mode);
      const request = action(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => { open.result.close(); resolve(request?.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
const loadBytes = () => idb("readonly", (store) => store.get(IDB_KEY)).catch(() => undefined);
const saveBytes = (bytes) => idb("readwrite", (store) => store.put(bytes, IDB_KEY));
export const deleteSavedDatabase = () => idb("readwrite", (store) => store.delete(IDB_KEY));

// ── open (once per page load) ──────────────────────────────────────────────────
let opening = null;

export function openDatabase() {
  opening ??= (async () => {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    const saved = await loadBytes();
    const raw = wrap(saved ? new SQL.Database(saved) : new SQL.Database());
    raw.exec("PRAGMA foreign_keys = ON");
    migrate(raw); // databases made before backend/migrations/ existed (does nothing on a new one)
    applyMigrations(raw, MIGRATION_FILES);
    const db = fromSqlite(raw);
    const { count } = raw.prepare("SELECT COUNT(*) AS count FROM users").get();
    if (count === 0) {
      withTransaction(raw, () => seed(raw));
      await saveDatabase(db);
    }
    return db;
  })();
  return opening;
}

// Called after every request that may have changed data.
// sql.js export() re-opens the database and resets pragmas, so foreign keys are switched back on.
export async function saveDatabase(db) {
  const sqlJs = db.raw.sqlJs;
  const bytes = sqlJs.export();
  sqlJs.exec("PRAGMA foreign_keys = ON;");
  await saveBytes(bytes);
}
