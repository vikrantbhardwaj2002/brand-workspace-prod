// Influencer Performance page (view only): the coupon report and the Meta Ads report.
// Only the date filters run here (they decide which rows are loaded); every other filter
// (category, region, name, profile URL, funnel, location, ad format) runs in the browser.
//
//   GET /influencer-performance/coupons?year=2026&month=11
//   GET /influencer-performance/ads?year=2026&month=11&report_month=2026-10
//   GET /influencer-performance/orders?year=2026&month=11
//   year / month filter the campaign's Live Date; report_month filters the ad row's report_date.
//   All are optional (left out = all).
import { badRequest } from "../http.js";
import { ORDERS_OF_CAMPAIGN, REDEEMED_ORDER } from "./campaigns.js";

const pad = (n) => String(n).padStart(2, "0");

function readYear(value) {
  if (value === null || value === "") return null;
  const year = Number(value);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw badRequest("Invalid year.");
  return year;
}

function readMonth(value) {
  if (value === null || value === "") return null;
  const month = Number(value);
  if (!Number.isInteger(month) || month < 1 || month > 12) throw badRequest("Invalid month.");
  return month;
}

function readReportMonth(value) {
  if (value === null || value === "") return { year: null, month: null };
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) throw badRequest("Invalid report month (use YYYY-MM).");
  return { year: readYear(match[1]), month: readMonth(match[2]) };
}

// SQL condition + arguments limiting a YYYY-MM-DD column to a year and/or month.
// Year (with or without month) uses a date range; a month alone means that month in every year.
function dateWhere(column, year, month) {
  if (year !== null && month !== null) {
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad(month + 1)}-01`;
    return { sql: [`${column} >= ?`, `${column} < ?`], args: [`${year}-${pad(month)}-01`, next] };
  }
  if (year !== null) return { sql: [`${column} >= ?`, `${column} < ?`], args: [`${year}-01-01`, `${year + 1}-01-01`] };
  if (month !== null) return { sql: [`substr(${column}, 6, 2) = ?`], args: [pad(month)] };
  return { sql: [], args: [] };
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
  const live = dateWhere("c.live_date", readYear(query.get("year")), readMonth(query.get("month")));
  const where = ["c.live_date IS NOT NULL", "c.live_date <> ''", "c.coupon_code IS NOT NULL", "TRIM(c.coupon_code) <> ''", ...live.sql];
  return plain(await db.all(`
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

// Section 3 — one row per coupon order that belongs to a Section 1 campaign (same coupon code,
// ordered within the campaign's coupon period). Carries the campaign fields the shared filters use.
// category_name = the order's own category, or the campaign's when the order has none.
// order_category = the order's own category only (blank when none), for the City × Category matrix.
export async function listOrdersReport(db, query) {
  const live = dateWhere("c.live_date", readYear(query.get("year")), readMonth(query.get("month")));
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
    ORDER BY o.order_date DESC, o.id DESC`, ...live.args));
}

// ── Section 4 — Coupon Insights (lifetime) ──────────────────────────────────────
// The page filters do not apply: every campaign with a Live Date and a coupon code, all time.
// Orders belong to a campaign by the usual rule (ORDERS_OF_CAMPAIGN: same coupon code, ordered
// between the Live Date and the Coupon End Date).
//   GET /influencer-performance/coupon-trend?date_by=booking|order|live
//   GET /influencer-performance/top-campaigns?rank_by=applied|redeemed
//   GET /influencer-performance/issue-month?metric=applied|redeemed
//   GET /influencer-performance/redeem-month?metric=applied|redeemed&date_by=booking|order
// Defaults: date_by = booking, rank_by / metric = applied.

const CAMPAIGN_WITH_COUPON = ["c.live_date IS NOT NULL", "c.live_date <> ''", "c.coupon_code IS NOT NULL", "TRIM(c.coupon_code) <> ''"];
const CANCELLED_ORDER = "UPPER(o.order_status) LIKE '%CANCEL%'";
// Which orders a metric counts: applied = every linked order, redeemed = completed ones.
const METRIC_ORDER = { applied: "1 = 1", redeemed: REDEEMED_ORDER };
const OTHER_METRIC = { applied: "redeemed", redeemed: "applied" };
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

// 2. Top campaigns: dense rank by the chosen metric, every campaign ranked 1–5 (ties can make more
// than 5 rows). Campaigns with 0 of the metric are left out. Within a rank: the other metric
// (highest first), then Campaign ID.
export async function topCampaigns(db, query) {
  const rankBy = readMetric(query, "rank_by");
  const metric = `coupons_${rankBy}`;
  const other = `coupons_${OTHER_METRIC[rankBy]}`;
  const rows = await db.all(`
    WITH per_campaign AS (
      SELECT c.id AS campaign_id, c.influencer_name, c.profile_url, c.live_date, c.video_link,
             COUNT(o.id) AS coupons_applied,
             ${countOrders(REDEEMED_ORDER)} AS coupons_redeemed,
             ${countOrders(CANCELLED_ORDER)} AS cancelled_orders
      FROM influencer_campaigns c
      JOIN orders o ON ${ORDERS_OF_CAMPAIGN}
      ${whereClause(CAMPAIGN_WITH_COUPON)}
      GROUP BY c.id
    ),
    ranked AS (
      SELECT *, DENSE_RANK() OVER (ORDER BY ${metric} DESC) AS campaign_rank
      FROM per_campaign WHERE ${metric} > 0
    )
    SELECT * FROM ranked WHERE campaign_rank <= 5
    ORDER BY campaign_rank, ${other} DESC, campaign_id`);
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
  const live = dateWhere("c.live_date", readYear(query.get("year")), readMonth(query.get("month")));
  const reportMonth = readReportMonth(query.get("report_month"));
  const report = dateWhere("m.report_date", reportMonth.year, reportMonth.month);
  return plain(await db.all(`
    SELECT m.id, m.platform, m.campaign_id, c.influencer_name, c.profile_url,
           c.live_date AS inf_live_date, c.video_link, m.perf_live_date, v.editor_output_url,
           v.id AS ad_video_id, CASE WHEN v.id IS NULL THEN '' ELSE 'Ad Video ' || v.video_no END AS ad_video, v.note AS ad_video_note, m.ads_name,
           cat.name AS category, c.region,
           m.report_date, m.funnel, m.location, m.ad_format,
           m.spends, m.ctr, m.cpv, m.cpi, m.cpr, m.cpla, m.hook_pct, m.hold_pct, m.vtr25, m.vtr50, m.vtr100
    FROM meta_ads_performance m
    JOIN influencer_campaigns c ON c.id = m.campaign_id
    LEFT JOIN ad_videos  v   ON v.ads_name = m.ads_name COLLATE NOCASE AND m.ads_name <> '' AND v.campaign_id = m.campaign_id
    LEFT JOIN services   s   ON s.id   = c.service_id
    LEFT JOIN categories cat ON cat.id = s.category_id
    ${whereClause([...live.sql, ...report.sql])}
    ORDER BY m.campaign_id, m.report_date, m.id`, ...live.args, ...report.args));
}
