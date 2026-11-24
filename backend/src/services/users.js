// Sign-in. POST /auth/login → { token, user }.
import { HttpError } from "../http.js";
import { issueToken, verifyPassword, isOldHashedPassword, storedPassword } from "../auth.js";

export function login(db, { email, password } = {}) {
  const row = db.prepare("SELECT id, name, email, password_hash, is_active FROM users WHERE email = ? COLLATE NOCASE")
    .get(String(email ?? "").trim());
  // Same message for "no such user", "wrong password" and "inactive" so emails cannot be probed.
  if (!row || !row.is_active || !verifyPassword(password, row.password_hash)) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
  }
  // Rows created before passwords were kept in plain text: store the plain password now.
  if (isOldHashedPassword(row.password_hash)) {
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(storedPassword(password), row.id);
  }
  const roles = db.prepare("SELECT role FROM user_roles WHERE user_id = ? ORDER BY role").all(row.id).map((r) => r.role);
  const user = { id: row.id, name: row.name, email: row.email, roles };
  return { token: issueToken(user), user };
}

// GET /users/roles → [{ user_id, name, roles: [...] }]  — active users with at least one role.
// One row per user (roles as a list). The frontend filters it with workflows.js (sendToOptions)
// to fill the "Send to" dropdown; the server checks the chosen person again when saving.
export function listUsersWithRoles(db) {
  const rows = db.prepare(`
    SELECT u.id AS user_id, u.name, r.role
    FROM users u JOIN user_roles r ON r.user_id = u.id
    WHERE u.is_active = 1
    ORDER BY u.name COLLATE NOCASE, r.role`).all();
  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, { user_id: row.user_id, name: row.name, roles: [] });
    byUser.get(row.user_id).roles.push(row.role);
  }
  return [...byUser.values()];
}
