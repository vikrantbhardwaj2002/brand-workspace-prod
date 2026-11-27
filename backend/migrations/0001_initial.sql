-- Brand Workspace — first migration: every table (SQLite / Cloudflare D1).
--
-- The files in backend/migrations/ are the ONLY place the schema is defined. They run in name
-- order, once each, and are recorded in the d1_migrations table:
--   • Cloudflare D1:  npm run cf:migrate   (wrangler d1 migrations apply)
--   • Node and browser mode: automatically on start (backend/src/db/migrations.js)
-- To change the schema, ADD a new file (0002_add_x.sql, …). Never edit a file that has already
-- run on the production database.
--
-- Mirrors Brand_Workspace_Backend_ERD.excalidraw (draft v10). Every table carries the
-- audit fields created_at / created_by / modified_at / modified_by (created_by and
-- modified_by point at USERS.id).
--
-- Moving to PostgreSQL: INTEGER PRIMARY KEY AUTOINCREMENT → BIGSERIAL, REAL → NUMERIC(12,2),
-- INTEGER booleans → BOOLEAN, TEXT dates/datetimes → DATE / TIMESTAMPTZ. Everything else is the same.

-- Foreign keys: D1 always enforces them; Node and browser mode switch them on when opening.

-- ── People ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT,                              -- the password base64-encoded, "b64$..." (see passwords.js). NULL = cannot sign in
  is_active     INTEGER NOT NULL DEFAULT 1,
  remarks       TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL,
  created_by    INTEGER REFERENCES users(id),
  modified_at   TEXT    NOT NULL,
  modified_by   INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id     INTEGER NOT NULL REFERENCES users(id),
  role        TEXT    NOT NULL,                    -- influencer, influencer_lead, editor, editor_lead, perf_team, admin
  remarks     TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL,
  created_by  INTEGER REFERENCES users(id),
  modified_at TEXT    NOT NULL,
  modified_by INTEGER REFERENCES users(id),
  PRIMARY KEY (user_id, role)
);

-- ── Masters ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  is_active   INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  remarks     TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL,
  created_by  INTEGER REFERENCES users(id),
  modified_at TEXT    NOT NULL,
  modified_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS services (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id  INTEGER NOT NULL REFERENCES categories(id),
  service_name TEXT    NOT NULL COLLATE NOCASE,
  is_active    INTEGER NOT NULL DEFAULT 1,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  remarks      TEXT    NOT NULL DEFAULT '',
  created_at   TEXT    NOT NULL,
  created_by   INTEGER REFERENCES users(id),
  modified_at  TEXT    NOT NULL,
  modified_by  INTEGER REFERENCES users(id),
  UNIQUE (category_id, service_name)
);

CREATE TABLE IF NOT EXISTS agencies (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_name   TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  poc           TEXT    NOT NULL DEFAULT '',
  mobile_number TEXT    NOT NULL DEFAULT '',
  is_active     INTEGER NOT NULL DEFAULT 1,
  remarks       TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL,
  created_by    INTEGER REFERENCES users(id),
  modified_at   TEXT    NOT NULL,
  modified_by   INTEGER REFERENCES users(id)
);

-- ── Campaign (the campaign ID is the one key every other table points to) ────
CREATE TABLE IF NOT EXISTS influencer_campaigns (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_code                TEXT UNIQUE,            -- NULL allowed many times; a real code only once
  service_id                 INTEGER REFERENCES services(id),
  agency_id                  INTEGER REFERENCES agencies(id),   -- NULL = Direct
  poc_user_id                INTEGER REFERENCES users(id),
  -- influencer
  influencer_name            TEXT NOT NULL,
  platform                   TEXT NOT NULL DEFAULT '',
  profile_url                TEXT NOT NULL DEFAULT '',
  social_handle              TEXT NOT NULL DEFAULT '',
  follower_count             INTEGER,
  mobile                     TEXT NOT NULL DEFAULT '',
  gender                     TEXT NOT NULL DEFAULT '',
  language                   TEXT NOT NULL DEFAULT '',
  city                       TEXT NOT NULL DEFAULT '',
  region                     TEXT NOT NULL DEFAULT '',
  niche                      TEXT NOT NULL DEFAULT '',
  influencer_tier            TEXT NOT NULL DEFAULT '',
  male_audience_pct          REAL,
  female_audience_pct        REAL,
  -- campaign
  date                       TEXT NOT NULL DEFAULT '',  -- UI sends "Jan-2026" or "2026-01-31" (see README)
  live_date                  TEXT,                      -- YYYY-MM-DD
  end_date                   TEXT,                      -- auto: live_date + 30 days
  per_live_date              TEXT,
  content_type               TEXT NOT NULL DEFAULT '',
  cohort                     TEXT NOT NULL DEFAULT '',
  video_link                 TEXT NOT NULL DEFAULT '',
  ad_code                    TEXT NOT NULL DEFAULT '',
  ads_name                   TEXT NOT NULL DEFAULT '',
  ad_rights_days             INTEGER,
  comment_added              INTEGER,                   -- 1 = Yes, 0 = No, NULL = not set
  influencer_fee             REAL,
  agency_fee                 REAL,
  other_cost                 REAL,
  -- editor assignment
  editor_assigned_to         INTEGER REFERENCES users(id),
  editor_assigned_date       TEXT,
  editor_assigned_to_remarks TEXT NOT NULL DEFAULT '',
  editor_output_url          TEXT NOT NULL DEFAULT '',
  -- performance
  views                      INTEGER,
  likes                      INTEGER,
  comments                   INTEGER,
  shares                     INTEGER,
  reposts                    INTEGER,
  saves                      INTEGER,
  -- current status (each workflow status always equals the last row of its history table)
  approval_status            TEXT NOT NULL DEFAULT 'Pending',  -- … Approved (= "Locked") → Live (post is live)
  approval_sent_to           INTEGER REFERENCES users(id),  -- influencer lead it was last sent to for approval
  editor_status              TEXT NOT NULL DEFAULT 'Pending',
  editor_approval_sent_to    INTEGER REFERENCES users(id),  -- editor lead it was last sent to for approval
                                                            -- (not editor_assigned_to = the editor doing the work)
  perf_team_status           TEXT,                      -- NULL (no perf history) until editor_status is Closed,
                                                        -- then starts at 'Pending'; stays NULL if editing is Dropped
  -- audit
  remarks                    TEXT NOT NULL DEFAULT '',
  created_at                 TEXT NOT NULL,
  created_by                 INTEGER REFERENCES users(id),
  modified_at                TEXT NOT NULL,
  modified_by                INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS coupon_sales (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_code    TEXT    NOT NULL,                 -- matches influencer_campaigns.coupon_code
  job_created_at TEXT,
  city           TEXT    NOT NULL DEFAULT '',
  state          TEXT    NOT NULL DEFAULT '',
  category       TEXT    NOT NULL DEFAULT '',
  sale           REAL    NOT NULL DEFAULT 0,
  num_of_orders  INTEGER NOT NULL DEFAULT 0,
  coupon_applied INTEGER NOT NULL DEFAULT 0,
  remarks        TEXT    NOT NULL DEFAULT '',
  created_at     TEXT    NOT NULL,
  created_by     INTEGER REFERENCES users(id),
  modified_at    TEXT    NOT NULL,
  modified_by    INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_coupon_sales_code ON coupon_sales(coupon_code);

-- ── Workflow history (append-only; one row per status change) ───────────────
CREATE TABLE IF NOT EXISTS approval_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  status      TEXT    NOT NULL,
  sent_to     INTEGER REFERENCES users(id),        -- whom a "Sent for approval" step was sent to
  remarks     TEXT    NOT NULL DEFAULT '',         -- the comment typed in the dialog
  created_at  TEXT    NOT NULL,
  created_by  INTEGER REFERENCES users(id),        -- who made the change
  modified_at TEXT    NOT NULL,
  modified_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_approval_history_campaign ON approval_history(campaign_id);

CREATE TABLE IF NOT EXISTS editor_status_history (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id       INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  status            TEXT    NOT NULL,
  sent_to           INTEGER REFERENCES users(id),  -- whom a "Sent for approval" step was sent to
  editor_output_url TEXT    NOT NULL DEFAULT '',
  remarks           TEXT    NOT NULL DEFAULT '',
  created_at        TEXT    NOT NULL,
  created_by        INTEGER REFERENCES users(id),
  modified_at       TEXT    NOT NULL,
  modified_by       INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_editor_history_campaign ON editor_status_history(campaign_id);

CREATE TABLE IF NOT EXISTS perf_team_history (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id   INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  status        TEXT    NOT NULL,
  per_live_date TEXT,
  ads_name      TEXT    NOT NULL DEFAULT '',
  remarks       TEXT    NOT NULL DEFAULT '',
  created_at    TEXT    NOT NULL,
  created_by    INTEGER REFERENCES users(id),
  modified_at   TEXT    NOT NULL,
  modified_by   INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_perf_history_campaign ON perf_team_history(campaign_id);

-- ── Meta Ads (view only in the UI) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS meta_ads_performance (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id    INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  platform       TEXT    NOT NULL DEFAULT '',
  perf_live_date TEXT,
  spends         REAL,
  ctr            REAL,
  cpv            REAL,
  cpi            REAL,
  cpr            REAL,
  cpla           REAL,
  hook_pct       REAL,
  hold_pct       REAL,
  vtr25          REAL,
  vtr50          REAL,
  vtr100         REAL,
  remarks        TEXT    NOT NULL DEFAULT '',
  created_at     TEXT    NOT NULL,
  created_by     INTEGER REFERENCES users(id),
  modified_at    TEXT    NOT NULL,
  modified_by    INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_meta_ads_campaign ON meta_ads_performance(campaign_id);

-- ── Sign-in protection (not in the ERD) ────────────────────────────────────
-- Wrong-password count per email (lower case). After too many, sign-in for that email pauses
-- for a while (services/users.js). The row is deleted on a correct sign-in.
CREATE TABLE IF NOT EXISTS login_attempts (
  email           TEXT    PRIMARY KEY,
  failed_count    INTEGER NOT NULL,
  first_failed_at INTEGER NOT NULL                 -- milliseconds since 1970 (Date.now())
);
