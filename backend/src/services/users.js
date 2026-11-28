// Sign-in. POST /auth/login → { token, user }.
import { HttpError } from "../http.js";
import { issueToken } from "../auth.js";
import { verifyPassword, needsReencoding, storedPassword } from "../passwords.js";

// After MAX_FAILED_LOGINS wrong passwords for one email, sign-in for that email pauses until
// LOCK_MINUTES after the first of them. Unknown emails are counted too, so the pause does not
// reveal which emails exist.
const MAX_FAILED_LOGINS = 10;
const LOCK_MINUTES = 15;
const LOCK_MS = LOCK_MINUTES * 60 * 1000;

// login_history rows older than this are deleted on the next sign-in.
const HISTORY_DAYS = 90;
const HISTORY_MS = HISTORY_DAYS * 24 * 60 * 60 * 1000;

// client: { ipAddress, country, userAgent } of the request (routes.js → clientInfo).
export async function login(db, { email, password } = {}, config, client = {}) {
  const emailKey = String(email ?? "").trim().toLowerCase();
  const row = await db.get("SELECT id, name, email, password_hash, is_active FROM users WHERE email = ? COLLATE NOCASE", emailKey);
  const log = (failureReason) => recordLogin(db, { userId: row?.id ?? null, email: emailKey, failureReason, client });

  try {
    await refuseIfPaused(db, emailKey);
  } catch (error) {
    await log("TOO_MANY_ATTEMPTS");
    throw error;
  }

  // Same message for "no such user", "wrong password" and "inactive" so emails cannot be probed.
  // The exact reason is only saved in login_history, which the browser never sees.
  const failureReason = !row ? "UNKNOWN_EMAIL"
    : !row.is_active ? "INACTIVE_USER"
    : !verifyPassword(password, row.password_hash) ? "WRONG_PASSWORD"
    : null;
  if (failureReason) {
    await recordFailedLogin(db, emailKey);
    await log(failureReason);
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }
  await db.run("DELETE FROM login_attempts WHERE email = ?", emailKey);
  await log(null);

  // Rows saved before passwords were base64-encoded: store the encoded password now.
  if (needsReencoding(row.password_hash)) {
    await db.run("UPDATE users SET password_hash = ? WHERE id = ?", storedPassword(password), row.id);
  }
  const roles = (await db.all("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role", row.id)).map((r) => r.role);
  const user = { id: row.id, name: row.name, email: row.email, roles };
  return { token: await issueToken(user, config), user };
}

// One login_history row per sign-in try (failureReason null = success), and old rows removed.
// Text from the request is cut short so a client cannot fill the table with huge values.
async function recordLogin(db, { userId, email, failureReason, client }) {
  const now = Date.now();
  const cut = (value, max) => (value ? String(value).slice(0, max) : null);
  await db.run(`
    INSERT INTO login_history (user_id, email, success, failure_reason, method, ip_address, country, user_agent, created_at)
    VALUES (?, ?, ?, ?, 'password', ?, ?, ?, ?)`,
  userId, cut(email, 254) ?? "", failureReason ? 0 : 1, failureReason,
  cut(client.ipAddress, 45), cut(client.country, 2), cut(client.userAgent, 500), now);
  await db.run("DELETE FROM login_history WHERE created_at < ?", now - HISTORY_MS);
}

async function refuseIfPaused(db, email) {
  const row = await db.get("SELECT failed_count, first_failed_at FROM login_attempts WHERE email = ?", email);
  if (!row || row.failed_count < MAX_FAILED_LOGINS) return;
  const minutesLeft = Math.ceil((row.first_failed_at + LOCK_MS - Date.now()) / 60000);
  if (minutesLeft > 0) {
    throw new HttpError(429, "TOO_MANY_ATTEMPTS",
      `Too many wrong passwords. Try again in ${minutesLeft} minute${minutesLeft === 1 ? "" : "s"}.`);
  }
}

// Counts a wrong password in one statement (so two requests at once cannot lose a count).
// The count starts again at 1 once LOCK_MINUTES have passed since its first wrong password.
async function recordFailedLogin(db, email) {
  await db.run(`
    INSERT INTO login_attempts (email, failed_count, first_failed_at) VALUES (?, 1, ?)
    ON CONFLICT(email) DO UPDATE SET
      failed_count    = CASE WHEN excluded.first_failed_at - first_failed_at >= ? THEN 1 ELSE failed_count + 1 END,
      first_failed_at = CASE WHEN excluded.first_failed_at - first_failed_at >= ? THEN excluded.first_failed_at ELSE first_failed_at END`,
  email, Date.now(), LOCK_MS, LOCK_MS);
}

// GET /users/roles → [{ user_id, name, roles: [...] }]  — active users with at least one role.
// One row per user (roles as a list). The frontend filters it with workflows.js (sendToOptions)
// to fill the "Send to" dropdown; the server checks the chosen person again when saving.
export async function listUsersWithRoles(db) {
  const rows = await db.all(`
    SELECT u.id AS user_id, u.name, r.role
    FROM users u JOIN user_roles r ON r.user_id = u.id
    WHERE u.is_active = 1
    ORDER BY u.name COLLATE NOCASE, r.role`);
  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, { user_id: row.user_id, name: row.name, roles: [] });
    byUser.get(row.user_id).roles.push(row.role);
  }
  return [...byUser.values()];
}
