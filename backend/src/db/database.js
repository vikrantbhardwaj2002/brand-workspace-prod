// The one way routes and services talk to the database. Every call is async and maps 1:1 to
// Cloudflare D1, so the same service code runs on:
//   • node:sqlite            local `npm run backend` and the tests   fromSqlite(new DatabaseSync(...))
//   • sql.js in the browser  browser mode (src/localApi/db.js)        fromSqlite(<node:sqlite-style wrapper>)
//   • Cloudflare D1          production (src/worker.js)               fromD1(env.DB)
//
//   await db.all(sql, ...params)              → array of rows
//   await db.get(sql, ...params)              → first row, or null
//   await db.run(sql, ...params)              → { changes, lastRowId }
//   await db.batch([[sql, ...params], ...])   → one { changes, lastRowId } per statement
//
// batch() is all or nothing: every statement is written, or none is. D1 has no BEGIN/COMMIT,
// so batch() is the only way to write several rows together. Statements in a batch cannot use
// JavaScript results of earlier ones; use SQL instead (a sub-SELECT, or a WHERE that checks a value).

export const nowIso = () => new Date().toISOString();

// `raw` is a node:sqlite DatabaseSync, or anything with the same exec / prepare().all/get/run API.
export function fromSqlite(raw) {
  const run = (sql, params) => {
    const result = raw.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastRowId: Number(result.lastInsertRowid) };
  };
  return {
    raw, // the synchronous database underneath: start-up code (schema, migrate, seed) and tests use it
    all: async (sql, ...params) => raw.prepare(sql).all(...params),
    get: async (sql, ...params) => raw.prepare(sql).get(...params) ?? null,
    run: async (sql, ...params) => run(sql, params),
    batch: async (statements) => withTransaction(raw, () => statements.map(([sql, ...params]) => run(sql, params))),
  };
}

// `d1` is the D1 binding the Worker gets as env.DB (see wrangler.toml).
export function fromD1(d1) {
  // D1 refuses undefined as a value; SQLite's NULL is what the services mean by it.
  const statement = (sql, params) => d1.prepare(sql).bind(...params.map((value) => (value === undefined ? null : value)));
  const summary = (result) => ({ changes: result.meta.changes, lastRowId: result.meta.last_row_id });
  return {
    all: async (sql, ...params) => (await statement(sql, params).all()).results,
    get: async (sql, ...params) => statement(sql, params).first(), // null when there is no row
    run: async (sql, ...params) => summary(await statement(sql, params).run()),
    batch: async (statements) => (await d1.batch(statements.map(([sql, ...params]) => statement(sql, params)))).map(summary),
  };
}

// Runs fn inside BEGIN/COMMIT on a synchronous database; rolls everything back if fn throws.
// Only for start-up code (seed) and fromSqlite().batch: request code uses db.batch().
export function withTransaction(raw, fn) {
  raw.exec("BEGIN");
  try {
    const result = fn();
    raw.exec("COMMIT");
    return result;
  } catch (error) {
    raw.exec("ROLLBACK");
    throw error;
  }
}
