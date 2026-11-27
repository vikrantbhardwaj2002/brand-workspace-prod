// Agencies, categories & services, and Meta Ads.
import { badRequest, conflict, notFound } from "../http.js";
import { nowIso } from "../db/database.js";

const auditCols = (alias) => `
  ${alias}.created_at, cu.name AS created_by, ${alias}.modified_at, mu.name AS modified_by`;
const auditJoins = (alias) => `
  LEFT JOIN users cu ON cu.id = ${alias}.created_by
  LEFT JOIN users mu ON mu.id = ${alias}.modified_by`;
const plain = (row) => (row ? { ...row } : row);
const clean = (v) => String(v ?? "").trim();

/* ── Agencies ─────────────────────────────────────────────────────────────── */

const SELECT_AGENCIES = `SELECT a.id, a.agency_name, a.poc, a.mobile_number, a.is_active, a.remarks, ${auditCols("a")}
  FROM agencies a ${auditJoins("a")}`;

export const listAgencies = async (db) => (await db.all(`${SELECT_AGENCIES} ORDER BY a.created_at DESC, a.id DESC`)).map(plain);

function agencyInput(input) {
  const agency = {
    agency_name: clean(input.agency_name),
    poc: clean(input.poc),
    mobile_number: clean(input.mobile_number),
  };
  if (!agency.agency_name) throw badRequest("Agency Name is required.");
  if (agency.agency_name.length > 100 || agency.poc.length > 100) throw badRequest("Agency Name and POC can be at most 100 characters.");
  if (agency.mobile_number.length > 20) throw badRequest("Mobile Number can be at most 20 characters.");
  return agency;
}

async function assertAgencyNameFree(db, name, id = null) {
  const taken = await db.get("SELECT id FROM agencies WHERE agency_name = ? COLLATE NOCASE AND id IS NOT ?", name, id);
  if (taken) throw conflict(`Agency "${name}" already exists.`);
}

export async function createAgency(db, input, me) {
  const agency = agencyInput(input);
  await assertAgencyNameFree(db, agency.agency_name);
  const now = nowIso();
  const { lastRowId: id } = await db.run(`INSERT INTO agencies (agency_name, poc, mobile_number, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, agency.agency_name, agency.poc, agency.mobile_number, now, me.id, now, me.id);
  return plain(await db.get(`${SELECT_AGENCIES} WHERE a.id = ?`, id));
}

export async function updateAgency(db, id, input, me) {
  if (!(await db.get("SELECT id FROM agencies WHERE id = ?", id))) throw notFound("Agency not found.");
  const agency = agencyInput(input);
  await assertAgencyNameFree(db, agency.agency_name, id);
  await db.run(`UPDATE agencies SET agency_name = ?, poc = ?, mobile_number = ?, modified_at = ?, modified_by = ? WHERE id = ?`,
    agency.agency_name, agency.poc, agency.mobile_number, nowIso(), me.id, id);
  return plain(await db.get(`${SELECT_AGENCIES} WHERE a.id = ?`, id));
}

/* ── Categories & services ────────────────────────────────────────────────── */

// GET /services — dropdown data for Add / Edit Campaign: active services in active categories.
const withActiveFlag = (rows) => rows.map((row) => ({ ...row, is_active: row.is_active === 1 }));

export const listActiveServiceCatalog = async (db) => withActiveFlag(await db.all(`
  SELECT s.id, c.name AS category, s.service_name, s.is_active
  FROM services s JOIN categories c ON c.id = s.category_id
  WHERE s.is_active = 1 AND c.is_active = 1
  ORDER BY s.sort_order, s.id`));

export const listCategories = async (db) => withActiveFlag(await db.all(`
  SELECT c.id, c.name, c.is_active, c.sort_order, c.remarks, ${auditCols("c")},
         (SELECT COUNT(*) FROM services s WHERE s.category_id = c.id) AS service_count
  FROM categories c ${auditJoins("c")}
  ORDER BY c.sort_order, c.id`));

// GET /services/all — every service, including inactive ones.
export const listAllServices = async (db) => withActiveFlag(await db.all(`
  SELECT s.id, s.category_id, s.service_name, s.is_active, s.sort_order, s.remarks, ${auditCols("s")},
         cat.name AS category
  FROM services s JOIN categories cat ON cat.id = s.category_id ${auditJoins("s")}
  ORDER BY s.sort_order, s.id`));

// sort_order = one more than the highest so far, worked out inside the INSERT itself.
export async function createCategory(db, input, me) {
  const name = clean(input.name);
  if (!name) throw badRequest("Category name is required.");
  if (await db.get("SELECT id FROM categories WHERE name = ? COLLATE NOCASE", name)) throw conflict(`Category "${name}" already exists.`);
  const now = nowIso();
  const { lastRowId: id } = await db.run(`INSERT INTO categories (name, is_active, sort_order, remarks, created_at, created_by, modified_at, modified_by)
    VALUES (?, 1, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM categories), ?, ?, ?, ?, ?)`,
    name, clean(input.remarks), now, me.id, now, me.id);
  return (await listCategories(db)).find((c) => c.id === id);
}

export async function createService(db, input, me) {
  const categoryId = Number(input.category_id);
  const category = await db.get("SELECT id, name FROM categories WHERE id = ?", categoryId);
  if (!category) throw badRequest("Select a category.");
  const serviceName = clean(input.service_name);
  if (!serviceName) throw badRequest("Service name is required.");
  if (await db.get("SELECT id FROM services WHERE category_id = ? AND service_name = ? COLLATE NOCASE", categoryId, serviceName)) {
    throw conflict(`"${serviceName}" already exists in ${category.name}.`);
  }
  const now = nowIso();
  const { lastRowId: id } = await db.run(`INSERT INTO services (category_id, service_name, is_active, sort_order, remarks, created_at, created_by, modified_at, modified_by)
    VALUES (?, ?, 1, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM services), ?, ?, ?, ?, ?)`,
    categoryId, serviceName, clean(input.remarks), now, me.id, now, me.id);
  return (await listAllServices(db)).find((s) => s.id === id);
}

/* ── Meta Ads (view only) ─────────────────────────────────────────────────── */

// Influencer name, influencer live date and video link come from the campaign (not stored twice).
export const listMetaAds = async (db) => (await db.all(`
  SELECT m.platform, m.campaign_id, c.influencer_name, c.live_date AS inf_live_date, m.perf_live_date, c.video_link,
         m.spends, m.ctr, m.cpv, m.cpi, m.cpr, m.cpla, m.hook_pct, m.hold_pct, m.vtr25, m.vtr50, m.vtr100
  FROM meta_ads_performance m JOIN influencer_campaigns c ON c.id = m.campaign_id
  ORDER BY m.id`)).map(plain);
