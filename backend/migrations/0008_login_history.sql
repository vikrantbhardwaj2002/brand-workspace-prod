-- One row per sign-in try, successful or not (services/users.js → recordLogin). Rows are never
-- changed; rows older than 90 days are deleted on the next sign-in (IP and browser are personal
-- data, so they are not kept for ever). Not the same as login_attempts, which only counts wrong
-- passwords for the 15-minute pause and is cleared on a correct sign-in.
CREATE TABLE IF NOT EXISTS login_history (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER REFERENCES users(id),        -- NULL when the email is not a user
  email          TEXT    NOT NULL,                    -- as typed, trimmed and lower case
  success        INTEGER NOT NULL CHECK (success IN (0, 1)),
  failure_reason TEXT,                                -- NULL on success; see services/users.js
  method         TEXT    NOT NULL DEFAULT 'password', -- how they signed in
  ip_address     TEXT,                                -- CF-Connecting-IP (Cloudflare); NULL locally
  country        TEXT,                                -- Cloudflare's two-letter country code
  user_agent     TEXT,                                -- browser and device
  created_at     INTEGER NOT NULL                     -- milliseconds since 1970 (Date.now())
);
CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_login_history_created ON login_history(created_at);
