// LEGACY: only for local / browser databases made before backend/migrations/ existed. Cloudflare D1
// starts from migrations/0001_initial.sql and never needs this file. New schema changes go in a new
// migrations/000N_*.sql file, not here.
//
// Adds columns introduced after a database was first created. 0001_initial.sql only creates tables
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

const columnsOf = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);

// Runs BEFORE the migration files (db/index.js, src/localApi/db.js): an old database is first brought
// to the shape of 0001_initial.sql, so 0002_… and later files can rely on every column being there.
// A new database has no tables yet, so there is nothing to fix.
export function migrate(db) {
  const hasCampaigns = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'influencer_campaigns'").all().length > 0;
  if (!hasCampaigns) return;
  // Once migrations/0009 has run, editor_approval_sent_to belongs to ad_videos: never add it back.
  const hasAdVideos = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ad_videos'").all().length > 0;
  for (const [table, column, definition] of ADDED_COLUMNS) {
    if (hasAdVideos && column === "editor_approval_sent_to") continue;
    const columns = columnsOf(db, table);
    if (!columns.length) continue; // table removed by a later migration (editor_status_history: 0019)
    if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
  dropCampaignStatus(db);
  allowEmptyPerfStatus(db);
  clearUnstartedPerf(db);
}

// Perf now starts only when editor status is Closed, so perf_team_status must allow NULL.
// SQLite cannot drop NOT NULL from a column, so the table is rebuilt from its own CREATE
// statement (SQLite's documented 12-step way): same columns and data, only that column changed.
function allowEmptyPerfStatus(db) {
  const column = db.prepare("PRAGMA table_info(influencer_campaigns)").all().find((c) => c.name === "perf_team_status");
  if (!column || !column.notnull) return;

  const createSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'influencer_campaigns'").all()[0].sql;
  const newSql = createSql
    .replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?["`]?influencer_campaigns["`]?/i, "CREATE TABLE influencer_campaigns_new")
    .replace(/perf_team_status\s+TEXT\s+NOT NULL\s+DEFAULT\s+'Pending'/i, "perf_team_status TEXT");
  if (newSql === createSql || !newSql.startsWith("CREATE TABLE influencer_campaigns_new")) {
    throw new Error("Could not rebuild influencer_campaigns to allow an empty perf_team_status.");
  }
  // indexes / triggers written by hand (UNIQUE autoindexes have no SQL and come back by themselves)
  const extras = db.prepare(`SELECT sql FROM sqlite_master
    WHERE tbl_name = 'influencer_campaigns' AND type IN ('index', 'trigger') AND sql IS NOT NULL`).all().map((r) => r.sql);

  db.exec("PRAGMA foreign_keys = OFF"); // history tables point at this table; must be set outside a transaction
  db.exec("BEGIN");
  try {
    db.exec(newSql);
    db.exec("INSERT INTO influencer_campaigns_new SELECT * FROM influencer_campaigns");
    db.exec("DROP TABLE influencer_campaigns");
    db.exec("ALTER TABLE influencer_campaigns_new RENAME TO influencer_campaigns");
    extras.forEach((sql) => db.exec(sql));
    if (db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Foreign key check failed after rebuilding influencer_campaigns.");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

// Campaigns whose editing is not Closed got an automatic perf "Pending" row when they were created.
// Under the new rule perf has no status or history before editing is Closed, so those are removed —
// but only where perf was never touched (every perf step is "Pending"). Campaigns whose perf
// already moved (Live / Rejected / Dropped) are left as they are; the UI shows them locked.
// Safe to run on every start: once cleared, perf is NULL and nothing matches again.
function clearUnstartedPerf(db) {
  // Very old databases have no perf workflow yet: nothing to clear.
  const hasPerfHistory = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'perf_team_history'").all().length > 0;
  if (!hasPerfHistory || !columnsOf(db, "influencer_campaigns").includes("perf_team_status")) return;
  const untouched = `editor_status <> 'Closed' AND perf_team_status = 'Pending'
    AND NOT EXISTS (SELECT 1 FROM perf_team_history h WHERE h.campaign_id = influencer_campaigns.id AND h.status <> 'Pending')`;
  const ids = db.prepare(`SELECT id FROM influencer_campaigns WHERE ${untouched}`).all().map((r) => r.id);
  if (!ids.length) return;
  db.exec("BEGIN");
  try {
    for (const id of ids) {
      db.prepare("DELETE FROM perf_team_history WHERE campaign_id = ?").run(id);
      db.prepare("UPDATE influencer_campaigns SET perf_team_status = NULL WHERE id = ?").run(id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// campaign_status was removed (ERD v11): "Locked" is now approval "Approved", and the
// influencer's post going live is the approval step Approved → "Live".
// Approved campaigns whose old campaign_status was "Live" move to approval "Live" (with a
// history row, so the status still equals the last history row); then the column is dropped.
function dropCampaignStatus(db) {
  if (!columnsOf(db, "influencer_campaigns").includes("campaign_status")) return;
  const now = new Date().toISOString();
  db.exec("BEGIN");
  try {
    const rows = db.prepare(`SELECT id, modified_by FROM influencer_campaigns
      WHERE campaign_status = 'Live' AND approval_status = 'Approved'`).all();
    // Before migrations/0027 this is approval "Live" (0027 then moves it on); after it, the draft is approved.
    const hasStages = columnsOf(db, "influencer_campaigns").includes("approval_stage");
    for (const row of rows) {
      if (hasStages) {
        db.prepare(`INSERT INTO approval_history (campaign_id, stage, status, remarks, created_at, created_by, modified_at, modified_by)
          VALUES (?, 'Shoot Aligned & Draft', 'Approved', 'Moved from the old Campaign Status column', ?, ?, ?, ?)`)
          .run(row.id, now, row.modified_by ?? null, now, row.modified_by ?? null);
        db.prepare("UPDATE influencer_campaigns SET approval_stage = 'Shoot Aligned & Draft', approval_status = 'Approved' WHERE id = ?").run(row.id);
        continue;
      }
      db.prepare(`INSERT INTO approval_history (campaign_id, status, remarks, created_at, created_by, modified_at, modified_by)
        VALUES (?, 'Live', 'Moved from the old Campaign Status column', ?, ?, ?, ?)`)
        .run(row.id, now, row.modified_by ?? null, now, row.modified_by ?? null);
      db.prepare("UPDATE influencer_campaigns SET approval_status = 'Live' WHERE id = ?").run(row.id);
    }
    db.exec("ALTER TABLE influencer_campaigns DROP COLUMN campaign_status");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
