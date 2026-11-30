// Small helpers used by campaigns.js and adVideos.js.
import { sendToRoles } from "../../../frontend/src/utils/workflows.js";
import { badRequest } from "../http.js";

// SQL pieces for a { column: value } object: "a, b", "?, ?" and "a = ?, b = ?".
export const columnList = (obj) => Object.keys(obj).join(", ");
export const placeholders = (obj) => Object.keys(obj).map(() => "?").join(", ");
export const assignments = (obj) => Object.keys(obj).map((k) => `${k} = ?`).join(", ");

export const label = (key) => key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace("Pct", "%");
export const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

export function addDays(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate ?? ""));
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days)).toISOString().slice(0, 10);
}

export function toDate(key, value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !addDays(v, 0)) throw badRequest(`${label(key)} must be a date (YYYY-MM-DD).`);
  return v;
}

// "Send to" person for stages with `fields: ["sent_to"]` in workflows.js; null for every other stage.
export async function sendToUserId(db, key, to, value) {
  const roles = sendToRoles(key, to);
  if (!roles) return null;
  const userId = Number(value);
  const user = Number.isInteger(userId)
    ? await db.get("SELECT id, name, is_active FROM users WHERE id = ?", userId)
    : null;
  if (!user || !user.is_active) throw badRequest("Choose an active person to send it to.");
  const userRoles = (await db.all("SELECT role FROM user_roles WHERE user_id = ?", user.id)).map((r) => r.role);
  if (!userRoles.some((r) => roles.includes(r))) {
    throw badRequest(`${user.name} cannot review this. Choose someone with the role: ${roles.join(", ")}.`);
  }
  return user.id;
}
