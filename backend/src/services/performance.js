// Influencer Performance page (view only): the coupon report and the Meta Ads report.
// Only the date filters run here (they decide which rows are loaded); every other filter
// (category, region, name, profile URL, funnel, location, ad format) runs in the browser.
//
//   GET /influencer-performance/coupons?years=2025,2026&months=10,11
//   GET /influencer-performance/ads?years=2026&months=11&report_months=2026-09,2026-10
//   GET /influencer-performance/orders?years=2026&months=11
//   year / month filter the campaign's Live Date; report_month filters the ad row's report_date.
//   Lists are comma separated; the single forms year, month and report_month work too.
//   All are optional (left out = all).
import { badRequest } from "../http.js";
import { readList } from "./dateFilter.js";
import { ORDERS_OF_CAMPAIGN, REDEEMED_ORDER } from "./campaigns.js";
import { costPerRedeemedOrder } from "../../../shared/campaignMetrics.js";
import { ADMIN_ROLE } from "../../../shared/workflows.js";

const pad = (n) => String(n).padStart(2, "0");

const readYears = (query) => readList(query, "years", "year", 2000, 2100, "year");
const readMonths = (query) => readList(query, "months", "month", 1, 12, "month");

// → ["2026-10", …]
function readReportMonths(query) {
  const raw = [query.get("report_months"), query.get("report_month")].filter(Boolean).join(",");
  const values = [...new Set(raw.split(",").map((part) => part.trim()).filter(Boolean))];
  if (values.some((value) => !/^20\d{2}-(0[1-9]|1[0-2])$/.test(value))) throw badRequest("Invalid report month (use YYYY-MM).");
  return values;
}

// SQL condition + arguments limiting a YYYY-MM-DD column to any of the years and any of the months.
// Nothing picked = all; months without a year mean those months in every year.
const oneOf = (expression, values) => `${expression} IN (${values.map(() => "?").join(", ")})`;
function dateWhere(column, years, months) {
  const sql = [];
  const args = [];
  if (years.length) {
    sql.push(`(${years.map(() => `(${column} >= ? AND ${column} < ?)`).join(" OR ")})`);
    args.push(...years.flatMap((year) => [`${year}-01-01`, `${year + 1}-01-01`]));
  }
  if (months.length) {
    sql.push(oneOf(`substr(${column}, 6, 2)`, months));
    args.push(...months.map(pad));
  }
  return { sql, args };
}

const plain = (rows) => rows.map((row) => ({ ...row }));
const whereClause = (parts) => (parts.length ? `WHERE ${parts.join(" AND ")}` : "");

// Days from the campaign's Live Date (day 0) to the order's date (time of day ignored).
const DAYS_AFTER_LIVE = "(julianday(substr(o.order_date, 1, 10)) - julianday(c.live_date))";
// Counts the campaign's orders that match a condition. With no orders (the LEFT JOIN gives one
// row of NULLs) every condition is false, so every count is 0.
const countOrders = (condition) => `SUM(CASE WHEN o.id IS NOT NULL AND ${condition} THEN 1 ELSE 0 END)`;

// Section 1 — one row per campaign that has a Live Date and a coupon code.
// One pass: each campaign is joined to its orders once and every count comes from that join.
// orders_0_7 … orders_31_plus split coupons_applied by days after the Live Date (they add up to it).
export async function listCouponReport(db, query) {
  const live = dateWhere("c.live_date", readYears(query), readMonths(query));
  const where = ["c.live_date IS NOT NULL", "c.live_date <> ''", "c.coupon_code IS NOT NULL", "TRIM(c.coupon_code) <> ''", ...live.sql];
  return withCostPerOrder(await db.all(`
    SELECT c.id AS campaign_id, c.influencer_name, c.profile_url, c.live_date, c.video_link, c.coupon_code,
           cat.name AS category, c.region,
           IFNULL(c.influencer_fee, 0) + IFNULL(c.agency_fee, 0) + IFNULL(c.other_cost, 0) AS total_cost,
           COUNT(o.id) AS coupons_applied,
           ${countOrders(REDEEMED_ORDER)} AS coupons_redeemed,
           ${countOrders("UPPER(o.order_status) LIKE '%CANCEL%'")} AS cancelled_orders,
           ${countOrders(`${DAYS_AFTER_LIVE} BETWEEN 0 AND 7`)} AS orders_0_7,
           ${countOrders(`${DAYS_AFTER_LIVE} BETWEEN 8 AND 14`)} AS orders_8_14,
           ${countOrders(`${DAYS_AFTER_LIVE} BETWEEN 15 AND 30`)} AS orders_15_30,
           ${countOrders(`${DAYS_AFTER_LIVE} >= 31`)} AS orders_31_plus
    FROM influencer_campaigns c
    LEFT JOIN orders     o   ON ${ORDERS_OF_CAMPAIGN}
    LEFT JOIN services   s   ON s.id   = c.service_id
    LEFT JOIN categories cat ON cat.id = s.category_id
    ${whereClause(where)}
    GROUP BY c.id
    ORDER BY c.live_date DESC, c.id DESC`, ...live.args));
}

// Adds cost_per_redeemed_order (shared/campaignMetrics.js) to report rows that carry total_cost.
const withCostPerOrder = (rows) => plain(rows).map((row) => ({
  ...row, cost_per_redeemed_order: costPerRedeemedOrder(row.total_cost, row.coupons_redeemed),
}));

// Section 3 — one row per coupon order that belongs to a Section 1 campaign (same coupon code,
// ordered within the campaign's coupon period). Carries the campaign fields the shared filters use.
// category_name = the order's own category, or the campaign's when the order has none.
// order_category = the order's own category only (blank when none), for the City × Category matrix.
// Customer mobile numbers are masked ("98xxxxx210") for everyone but admins: the page is for
// reading results, not for calling customers. Masked here, so the full number never reaches the browser.
export function maskMobile(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 6) return "x".repeat(digits.length);
  return `${digits.slice(0, 2)}${"x".repeat(digits.length - 5)}${digits.slice(-3)}`;
}
const canSeeMobile = (me) => (me?.roles ?? []).includes(ADMIN_ROLE);

export async function listOrdersReport(db, query, me) {
  const live = dateWhere("c.live_date", readYears(query), readMonths(query));
  const where = ["c.live_date IS NOT NULL", "c.live_date <> ''", "c.coupon_code IS NOT NULL", "TRIM(c.coupon_code) <> ''", ...live.sql];
  return plain(await db.all(`
    SELECT o.id, o.customer_name, o.mobile, o.order_id, o.order_date, o.booking_date, TRIM(o.city) AS city,
           COALESCE(NULLIF(TRIM(o.category), ''), cat.name) AS category_name,
           TRIM(o.category) AS order_category,
           o.order_status, o.payment_source, o.additional_comment, o.action_type, o.reason, o.feedback,
           o.coupon_code,
           c.id AS campaign_id, c.influencer_name, c.profile_url, cat.name AS category, c.region
    FROM influencer_campaigns c
    JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
    LEFT JOIN services   s   ON s.id   = c.service_id
    LEFT JOIN categories cat ON cat.id = s.category_id
    ${whereClause(where)}
    ORDER BY o.order_date DESC, o.id DESC`, ...live.args)).map((row) => (canSeeMobile(me) ? row : { ...row, mobile: maskMobile(row.mobile) }));
}

// ── Section 4 — Coupon Insights (lifetime) ──────────────────────────────────────
// The page filters do not apply: every campaign with a Live Date and a coupon code, all time.
// Orders belong to a campaign by the usual rule (ORDERS_OF_CAMPAIGN: same coupon code, ordered
// between the Live Date and the Coupon End Date).
//   GET /influencer-performance/coupon-trend?date_by=booking|order|live
//   GET /influencer-performance/top-campaigns?rank_by=applied|redeemed|cost_per_order
//   GET /influencer-performance/issue-month?metric=applied|redeemed
//   GET /influencer-performance/redeem-month?metric=applied|redeemed&date_by=booking|order
// Defaults: date_by = booking, rank_by / metric = applied.

const CAMPAIGN_WITH_COUPON = ["c.live_date IS NOT NULL", "c.live_date <> ''", "c.coupon_code IS NOT NULL", "TRIM(c.coupon_code) <> ''"];
const CANCELLED_ORDER = "UPPER(o.order_status) LIKE '%CANCEL%'";
// Which orders a metric counts: applied = every linked order, redeemed = completed ones.
const METRIC_ORDER = { applied: "1 = 1", redeemed: REDEEMED_ORDER };
// The date an order is placed in a month by.
const ORDER_DATE_COLUMN = { booking: "o.booking_date", order: "o.order_date", live: "c.live_date" };

function readChoice(value, choices, fallback, label) {
  if (value === null || value === "") return fallback;
  if (!choices.includes(value)) throw badRequest(`Invalid ${label} (use ${choices.join(" or ")}).`);
  return value;
}
const readMetric = (query, name = "metric") => readChoice(query.get(name), ["applied", "redeemed"], "applied", name);

// "2026-01" → 2026 * 12 + 1, so the gap between two months is a plain subtraction (calendar months).
const monthNumber = (column) => `(CAST(substr(${column}, 1, 4) AS INTEGER) * 12 + CAST(substr(${column}, 6, 2) AS INTEGER))`;
const monthKey = (column) => `substr(${column}, 1, 7)`;

// Every YYYY-MM from first to last (both included).
function monthRange(first, last) {
  const months = [];
  let [year, month] = first.split("-").map(Number);
  const [endYear, endMonth] = last.split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    months.push(`${year}-${pad(month)}`);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return months;
}

// One row per month from the first to the last month in `byMonth` (a Map month → row);
// months missing from it get `empty(month)`.
function fillMonths(byMonth, empty) {
  const keys = [...byMonth.keys()].filter((key) => /^\d{4}-\d{2}$/.test(key)).sort();
  if (keys.length === 0) return [];
  return monthRange(keys[0], keys[keys.length - 1]).map((month) => byMonth.get(month) ?? empty(month));
}

// Same Month / 1M / 2M / 3M+ split of the counted orders, by months between `fromMonth` and `toMonth`.
// A negative gap (should not happen) counts as Same Month.
function lagBuckets(fromMonth, toMonth, condition) {
  const lag = `(${monthNumber(toMonth)} - ${monthNumber(fromMonth)})`;
  return `
    ${countOrders(condition)} AS total,
    ${countOrders(`${condition} AND ${lag} <= 0`)} AS same_month,
    ${countOrders(`${condition} AND ${lag} = 1`)} AS m1,
    ${countOrders(`${condition} AND ${lag} = 2`)} AS m2,
    ${countOrders(`${condition} AND ${lag} >= 3`)} AS m3_plus`;
}
const EMPTY_LAGS = { total: 0, same_month: 0, m1: 0, m2: 0, m3_plus: 0 };
const lagsOf = (row) => ({
  total: Number(row?.total ?? 0), same_month: Number(row?.same_month ?? 0),
  m1: Number(row?.m1 ?? 0), m2: Number(row?.m2 ?? 0), m3_plus: Number(row?.m3_plus ?? 0),
});

// Campaigns (with a coupon code) that went live, per live month: Map "2026-01" → count.
async function couponsIssuedByMonth(db) {
  const rows = await db.all(`
    SELECT ${monthKey("c.live_date")} AS month, COUNT(*) AS coupons_issued
    FROM influencer_campaigns c
    ${whereClause(CAMPAIGN_WITH_COUPON)}
    GROUP BY month`);
  return new Map(rows.map((row) => [row.month, Number(row.coupons_issued)]));
}

// 1. Time series: Applied, Redeemed and Cancelled per month of the chosen date.
export async function couponTrend(db, query) {
  const dateBy = readChoice(query.get("date_by"), ["booking", "order", "live"], "booking", "date_by");
  const column = ORDER_DATE_COLUMN[dateBy];
  const rows = await db.all(`
    SELECT ${monthKey(column)} AS month,
           COUNT(o.id) AS coupons_applied,
           ${countOrders(REDEEMED_ORDER)} AS coupons_redeemed,
           ${countOrders(CANCELLED_ORDER)} AS cancelled_orders
    FROM influencer_campaigns c
    JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
    ${whereClause([...CAMPAIGN_WITH_COUPON, `${column} IS NOT NULL`, `${column} <> ''`])}
    GROUP BY month`);
  const byMonth = new Map(rows.map((row) => [row.month, {
    month: row.month,
    coupons_applied: Number(row.coupons_applied),
    coupons_redeemed: Number(row.coupons_redeemed),
    cancelled_orders: Number(row.cancelled_orders),
  }]));
  return {
    date_by: dateBy,
    months: fillMonths(byMonth, (month) => ({ month, coupons_applied: 0, coupons_redeemed: 0, cancelled_orders: 0 })),
  };
}

// 2. Top campaigns: dense rank by the chosen measure, every campaign ranked 1–5 (ties can make more
// than 5 rows).
//   applied / redeemed  — most coupons first; campaigns with 0 of it are left out.
//   cost_per_order      — cheapest redeemed order first (total cost ÷ redeemed, as
//                         shared/campaignMetrics.js); only campaigns with a cost and 1+ redeemed.
// Within a rank: `then`, then Campaign ID.
const RANKINGS = {
  applied:        { value: "coupons_applied",          order: "DESC", keep: "coupons_applied > 0",                     then: "coupons_redeemed DESC" },
  redeemed:       { value: "coupons_redeemed",         order: "DESC", keep: "coupons_redeemed > 0",                    then: "coupons_applied DESC" },
  cost_per_order: { value: "cost_per_redeemed_order",  order: "ASC",  keep: "coupons_redeemed > 0 AND total_cost > 0", then: "coupons_redeemed DESC" },
};
export async function topCampaigns(db, query) {
  const rankBy = readChoice(query.get("rank_by"), Object.keys(RANKINGS), "applied", "rank_by");
  const ranking = RANKINGS[rankBy];
  const rows = await db.all(`
    WITH per_campaign AS (
      SELECT c.id AS campaign_id, c.influencer_name, c.profile_url, c.live_date, c.video_link,
             IFNULL(c.influencer_fee, 0) + IFNULL(c.agency_fee, 0) + IFNULL(c.other_cost, 0) AS total_cost,
             COUNT(o.id) AS coupons_applied,
             ${countOrders(REDEEMED_ORDER)} AS coupons_redeemed,
             ${countOrders(CANCELLED_ORDER)} AS cancelled_orders
      FROM influencer_campaigns c
      JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
      ${whereClause(CAMPAIGN_WITH_COUPON)}
      GROUP BY c.id
    ),
    measured AS (
      SELECT *, CASE WHEN coupons_redeemed > 0 THEN ROUND(total_cost * 1.0 / coupons_redeemed, 2) END AS cost_per_redeemed_order
      FROM per_campaign
    ),
    ranked AS (
      SELECT *, DENSE_RANK() OVER (ORDER BY ${ranking.value} ${ranking.order}) AS campaign_rank
      FROM measured WHERE ${ranking.keep}
    )
    SELECT * FROM ranked WHERE campaign_rank <= 5
    ORDER BY campaign_rank, ${ranking.then}, campaign_id`);
  return { rank_by: rankBy, campaigns: plain(rows) };
}

// 3.1 Issue month: one row per Live month. Coupon Issued = campaigns that went live that month;
// the counted orders are split by months from the Live month to the Order Date month.
export async function issueMonthReport(db, query) {
  const metric = readMetric(query);
  const rows = await db.all(`
    SELECT ${monthKey("c.live_date")} AS month,
           ${lagBuckets("c.live_date", "o.order_date", METRIC_ORDER[metric])}
    FROM influencer_campaigns c
    LEFT JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
    ${whereClause(CAMPAIGN_WITH_COUPON)}
    GROUP BY month`);
  const issued = await couponsIssuedByMonth(db);
  const lags = new Map(rows.map((row) => [row.month, row]));
  const byMonth = new Map([...issued.keys()].map((month) => [month, { month, coupons_issued: issued.get(month), ...lagsOf(lags.get(month)) }]));
  return { metric, months: fillMonths(byMonth, (month) => ({ month, coupons_issued: 0, ...EMPTY_LAGS })) };
}

// 3.2 Redeem month: one row per month of the order's Booking / Order Date. Coupon Issued =
// campaigns that went live in that month; the counted orders are split by the coupon's age
// (months from its Live month to the redeem month).
export async function redeemMonthReport(db, query) {
  const metric = readMetric(query);
  const dateBy = readChoice(query.get("date_by"), ["booking", "order"], "booking", "date_by");
  const column = ORDER_DATE_COLUMN[dateBy];
  const rows = await db.all(`
    SELECT ${monthKey(column)} AS month,
           ${lagBuckets("c.live_date", column, METRIC_ORDER[metric])}
    FROM influencer_campaigns c
    JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
    ${whereClause([...CAMPAIGN_WITH_COUPON, `${column} IS NOT NULL`, `${column} <> ''`])}
    GROUP BY month`);
  const issued = await couponsIssuedByMonth(db);
  const lags = new Map(rows.map((row) => [row.month, row]));
  const months = new Set([...issued.keys(), ...lags.keys()]);
  const byMonth = new Map([...months].map((month) => [month, { month, coupons_issued: issued.get(month) ?? 0, ...lagsOf(lags.get(month)) }]));
  return { metric, date_by: dateBy, months: fillMonths(byMonth, (month) => ({ month, coupons_issued: 0, ...EMPTY_LAGS })) };
}

// Section 2 — one row per ad per report_date, with the campaign details the page shows and filters on.
export async function listAdsReport(db, query) {
  const live = dateWhere("c.live_date", readYears(query), readMonths(query));
  const reportMonths = readReportMonths(query);
  const report = { sql: reportMonths.length ? [oneOf("substr(m.report_date, 1, 7)", reportMonths)] : [], args: reportMonths };
  return plain(await db.all(`
    SELECT m.id, m.platform, m.campaign_id, c.influencer_name, c.profile_url,
           c.live_date AS inf_live_date, c.video_link, m.perf_live_date, v.editor_output_url,
           v.id AS ad_video_id, CASE WHEN v.id IS NULL THEN '' ELSE 'Ad Video ' || v.video_no END AS ad_video, v.note AS ad_video_note, m.ads_name,
           cat.name AS category, c.region,
           m.report_date, m.funnel, m.location, m.ad_format,
           m.spends, m.ctr, m.cpv, m.cpi, m.cpr, m.cpla, m.hook_pct, m.hold_pct, m.vtr25, m.vtr50, m.vtr100
    FROM meta_ads_performance m
    JOIN influencer_campaigns c ON c.id = m.campaign_id
    LEFT JOIN ad_videos  v   ON v.meta_ads_name = m.ads_name COLLATE NOCASE AND m.ads_name <> '' AND v.campaign_id = m.campaign_id
    LEFT JOIN services   s   ON s.id   = c.service_id
    LEFT JOIN categories cat ON cat.id = s.category_id
    ${whereClause([...live.sql, ...report.sql])}
    ORDER BY m.campaign_id, m.report_date, m.id`, ...live.args, ...report.args));
}
