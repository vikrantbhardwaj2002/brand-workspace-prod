// The UI works with names (category, service, agency, POC, editor); the database stores IDs.
// These helpers turn names into IDs and reject anything that does not exist.
import { badRequest } from "../http.js";

const clean = (value) => String(value ?? "").trim();

// "Unassigned" / blank → NULL. Otherwise the user must exist (names are matched case-insensitively).
export async function userIdByName(db, name, fieldLabel) {
  const value = clean(name);
  if (!value || value.toLowerCase() === "unassigned") return null;
  const rows = await db.all("SELECT id FROM users WHERE lower(name) = lower(?) AND is_active = 1", value);
  if (rows.length === 1) return rows[0].id;
  if (rows.length > 1) throw badRequest(`More than one user is called "${value}" (${fieldLabel}). Use a unique name.`);
  throw badRequest(`Unknown user "${value}" for ${fieldLabel}.`);
}

// "Direct" / blank → NULL (no agency). Otherwise the agency must exist.
export async function agencyIdByName(db, name) {
  const value = clean(name);
  if (!value || value.toLowerCase() === "direct") return null;
  const row = await db.get("SELECT id FROM agencies WHERE agency_name = ? COLLATE NOCASE", value);
  if (!row) throw badRequest(`Unknown agency "${value}". Add it on the Agency Details page first.`);
  return row.id;
}

// The campaign stores only service_id; the category comes from the service.
export async function serviceIdByNames(db, categoryName, serviceName) {
  const category = clean(categoryName);
  const service = clean(serviceName);
  if (!category && !service) return null;
  if (!category) throw badRequest("Select a category for the service.");
  if (!service) throw badRequest(`Select a service for the category "${category}".`);
  const row = await db.get(`
    SELECT s.id FROM services s JOIN categories c ON c.id = s.category_id
    WHERE c.name = ? COLLATE NOCASE AND s.service_name = ? COLLATE NOCASE`, category, service);
  if (!row) throw badRequest(`Unknown service "${service}" in category "${category}".`);
  return row.id;
}
