// Adds columns introduced after a database was first created. schema.sql only creates tables
// that do not exist yet, so a database file made earlier needs these ALTER TABLEs.
// Used by both the Node backend (db/index.js) and browser mode (src/localApi/db.js), so it may
// only use db.exec / db.prepare(...).all().

const ADDED_COLUMNS = [
  // "Send to" for approval and editor review (ERD v10)
  ["influencer_campaigns", "approval_sent_to", "INTEGER REFERENCES users(id)"],
  ["influencer_campaigns", "editor_approval_sent_to", "INTEGER REFERENCES users(id)"],
  ["approval_history", "sent_to", "INTEGER REFERENCES users(id)"],
  ["editor_status_history", "sent_to", "INTEGER REFERENCES users(id)"],
];

export function migrate(db) {
  for (const [table, column, definition] of ADDED_COLUMNS) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
