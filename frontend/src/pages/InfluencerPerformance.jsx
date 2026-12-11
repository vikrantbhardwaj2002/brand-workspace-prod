import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  getCouponReport, getAdsReport, getOrdersReport,
  getCouponTrend, getTopCampaigns, getIssueMonthReport, getRedeemMonthReport,
} from "../utils/api";
import { downloadCsv } from "../utils/csv";
import { costPerRedeemedOrder } from "../../../shared/campaignMetrics.js";
import Pagination, { usePagination, useVisibleRows } from "../components/Pagination";
import { SearchableMultiSelect } from "../components/SearchableFilter";
import { SortableTh, useTableSort } from "../components/SortableHeader";

// Influencer Performance (view only)
//   Section 1 — Influencer Coupon Report: campaigns with a Live Date and a coupon code.
//   Section 2 — Meta Ads Performance: one row per ad per report date.
//   Section 3 — Customer Orders: the coupon orders of the Section 1 campaigns (status donut, COD /
//               prepaid counts, order table).
//   Section 4 — Coupon Insights (lifetime, the page filters do not apply): coupon trend chart,
//               top 5 campaigns, coupons by issue month, coupons by redeem month.
// Date filters (Month / Year of the Live Date, Report Month) reload from the server;
// every other filter runs in the browser on the rows already loaded.

const MONTHS = [
  ["1", "January"], ["2", "February"], ["3", "March"], ["4", "April"],
  ["5", "May"], ["6", "June"], ["7", "July"], ["8", "August"],
  ["9", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];

const THIS_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 5 }, (_, i) => String(THIS_YEAR - i));

// Last 24 months, newest first: [["2026-11", "Nov 2026"], …]
const REPORT_MONTHS = Array.from({ length: 24 }, (_, i) => {
  const d = new Date(THIS_YEAR, new Date().getMonth() - i, 1);
  const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return [value, d.toLocaleDateString("en-IN", { month: "short", year: "numeric" })];
});

const COUPON_COLUMNS = [
  { key: "campaign_id", label: "Campaign ID", type: "text" },
  { key: "influencer_name", label: "Influencer Name", type: "link", href: "profile_url" },
  { key: "live_date", label: "Live Date", type: "dateLink", href: "video_link" },
  { key: "total_cost", label: "Total Cost", type: "money" },
  { key: "coupons_applied", label: "Coupon Applied", type: "count" },
  { key: "coupons_redeemed", label: "Coupon Redeemed", type: "count", tip: "Completed coupon orders." },
  { key: "cost_per_redeemed_order", label: "Cost / Redeemed Order", type: "money2", tip: "Total Cost ÷ Coupon Redeemed. Blank until an order is completed. Lower is better." },
  { key: "cancelled_orders", label: "Cancelled Orders", type: "count" },
  // Coupon Applied split by order date, counted in days after the Live Date (Live Date = day 0).
  { key: "orders_0_7", label: "0–7 Days", type: "count" },
  { key: "orders_8_14", label: "8–14 Days", type: "count" },
  { key: "orders_15_30", label: "15–30 Days", type: "count" },
  { key: "orders_31_plus", label: "31+ Days", type: "count" },
];

const AD_COLUMNS = [
  { key: "platform", label: "Platform", type: "platform" },
  { key: "campaign_id", label: "Campaign ID", type: "text" },
  { key: "influencer_name", label: "Influencer Name", type: "link", href: "profile_url" },
  { key: "ad_video", label: "Ad Video", type: "text" },
  { key: "ads_name", label: "Ads Name", type: "text" },
  { key: "inf_live_date", label: "Inf Live Date", type: "dateLink", href: "video_link" },
  { key: "perf_live_date", label: "Perf Live Date", type: "dateLink", href: "editor_output_url" },
  { key: "spends", label: "Spends", type: "money" },
  // `tip` = the plain-language meaning, shown when hovering the column name.
  // CPI / CPR / CPLA and Hook / Hold meanings are assumed (app-install funnel, usual Meta video
  // definitions): confirm them with the performance team.
  { key: "ctr", label: "CTR", type: "pct", tip: "Click-through rate: clicks ÷ impressions." },
  { key: "cpv", label: "CPV", type: "money2", tip: "Cost per view: spend ÷ video views." },
  { key: "cpi", label: "CPI", type: "money2", tip: "Cost per install: spend ÷ app installs." },
  { key: "cpr", label: "CPR", type: "money2", tip: "Cost per registration: spend ÷ sign-ups." },
  { key: "cpla", label: "CPLA", type: "money2", tip: "Cost per lead acquired: spend ÷ leads." },
  { key: "hook_pct", label: "Hook %", type: "pct", tip: "Share of viewers who watched the first 3 seconds." },
  { key: "hold_pct", label: "Hold %", type: "pct", tip: "Share of viewers who kept watching past the hook." },
  { key: "vtr25", label: "VTR 25%", type: "pct", tip: "View-through rate: share of viewers who watched 25% of the video." },
  { key: "vtr50", label: "VTR 50%", type: "pct", tip: "View-through rate: share of viewers who watched half the video." },
  { key: "vtr100", label: "VTR 100%", type: "pct", tip: "View-through rate: share of viewers who watched the whole video." },
];

const ORDER_COLUMNS = [
  { key: "customer_name", label: "Customer Name", type: "text" },
  { key: "mobile", label: "Mobile", type: "text", tip: "Masked (98xxxxx210) for everyone except admins." },
  { key: "order_id", label: "Order ID", type: "text" },
  { key: "order_date", label: "Order Date", type: "date" },
  { key: "booking_date", label: "Booking Date", type: "date" },
  { key: "city", label: "City", type: "text" },
  { key: "category_name", label: "Category Name", type: "text" },
  { key: "order_status", label: "Order Status", type: "text" },
  { key: "payment_source", label: "Payment Source", type: "text" },
  { key: "additional_comment", label: "Additional Comment", type: "text" },
  { key: "action_type", label: "Action Type", type: "text" },
  { key: "reason", label: "Reason", type: "text" },
  { key: "feedback", label: "Feedback", type: "text" },
];

// ── Section 4 — Coupon Insights ──────────────────────────────────────────────
const METRIC_OPTIONS = [["applied", "Coupon Applied"], ["redeemed", "Coupon Redeemed"]];
const METRIC_KEY = { applied: "coupons_applied", redeemed: "coupons_redeemed" };
const METRIC_LABEL = Object.fromEntries(METRIC_OPTIONS);
const TREND_DATE_OPTIONS = [["booking", "Booking Date"], ["order", "Order Date"], ["live", "Live Date"]];
const REDEEM_DATE_OPTIONS = [["booking", "Booking Date"], ["order", "Order Date"]];

const TREND_COLUMNS = [
  { key: "month", label: "Month", type: "month" },
  { key: "coupons_applied", label: "Coupon Applied", type: "count" },
  { key: "coupons_redeemed", label: "Coupon Redeemed", type: "count" },
  { key: "cancelled_orders", label: "Order Cancelled", type: "count" },
];

const TOP_COLUMNS = [
  { key: "campaign_rank", label: "Rank", type: "count" },
  { key: "campaign_id", label: "Campaign ID", type: "text" },
  { key: "influencer_name", label: "Influencer Name", type: "link", href: "profile_url" },
  { key: "live_date", label: "Live Date", type: "dateLink", href: "video_link" },
  { key: "total_cost", label: "Total Cost", type: "money" },
  { key: "coupons_applied", label: "Coupon Applied", type: "count" },
  { key: "coupons_redeemed", label: "Coupon Redeemed", type: "count" },
  { key: "cost_per_redeemed_order", label: "Cost / Redeemed Order", type: "money2", tip: "Total Cost ÷ Coupon Redeemed. Lower is better." },
  { key: "cancelled_orders", label: "Order Cancelled", type: "count" },
];
// Top Campaigns "Rank by" (server: services/performance.js, RANKINGS).
const RANK_OPTIONS = [["cost_per_order", "Cost per Redeemed Order"], ["redeemed", "Coupon Redeemed"], ["applied", "Coupon Applied"]];
const RANK_LABEL = Object.fromEntries(RANK_OPTIONS);
const RANK_NOTES = {
  cost_per_order: "Cheapest redeemed order first. Only campaigns with a cost and at least one redeemed order.",
  redeemed: "Most redeemed coupons first.",
  applied: "Most applied coupons first.",
};

// Issue Month (Later) and Redeem Month (Old) tables share their columns.
const lagColumns = (firstLabel, suffix) => [
  { key: "month", label: firstLabel, type: "month" },
  { key: "coupons_issued", label: "Coupon Issued", type: "count" },
  { key: "total", label: "Total", type: "count" },
  { key: "same_month", label: "Same Month", type: "count" },
  { key: "m1", label: `1M ${suffix}`, type: "count" },
  { key: "m2", label: `2M ${suffix}`, type: "count" },
  { key: "m3_plus", label: `3M+ ${suffix}`, type: "count" },
];
const ISSUE_COLUMNS = lagColumns("Issue Month (Live Month)", "Later");
const REDEEM_COLUMNS = lagColumns("Redeem Month", "Old");

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// "2026-01" → "Jan-2026"
const monthLabel = (value) => {
  const match = /^(\d{4})-(\d{2})/.exec(String(value ?? ""));
  return match ? `${SHORT_MONTHS[Number(match[2]) - 1]}-${match[1]}` : value || "—";
};
const monthsOf = (data) => (Array.isArray(data?.months) ? data.months : []);
const campaignsOf = (data) => (Array.isArray(data?.campaigns) ? data.campaigns : []);

// COD = payment source "paylater" (capital/small letters ignored); anything else, blank included = prepaid.
const paymentKind = (row) => (String(row.payment_source ?? "").trim().toLowerCase() === "paylater" ? "cod" : "prepaid");

// Status groups for the donut: completed (green), in progress (blue), cancelled (red), no status (grey).
// Same rules as the server: redeemed = ORDER COMPLETED / ORDER_COMPLETED / ORDER FEEDBACK DONE; cancelled = contains CANCEL.
const COMPLETED_STATUSES = ["ORDER COMPLETED", "ORDER_COMPLETED", "ORDER FEEDBACK DONE"];
const statusGroup = (status) => {
  if (COMPLETED_STATUSES.includes(status)) return "completed";
  if (status.includes("CANCEL")) return "cancelled";
  if (status === NO_STATUS) return "other";
  return "progress";
};
const GROUP_ORDER = { completed: 0, progress: 1, cancelled: 2, other: 3 };
const GROUP_LABELS = { completed: "Completed", progress: "In progress", cancelled: "Cancelled", other: "No status" };
const GROUP_COLORS = { completed: "#16a34a", progress: "#2563eb", cancelled: "#dc2626", other: "#94a3b8" };
const NO_STATUS = "(No status)";
// Statuses are compared in capitals, so "order completed" and "ORDER COMPLETED" are one status.
const statusOf = (row) => String(row.order_status ?? "").trim().toUpperCase() || NO_STATUS;

// Default: this year, all months. "Clear filters" goes back to this.
const NO_CAMPAIGN_FILTERS = { years: [String(THIS_YEAR)], months: [], categories: [], regions: [], name: "", profileUrl: "" };
const NO_AD_FILTERS = { reportMonths: [], funnels: [], locations: [], adFormats: [] };
const NO_ORDER_FILTERS = { statuses: [], coupons: [], payments: [] };
const NO_PAYMENT = "(No payment source)";
// Payment source as shown in the filter: trimmed, blank → "(No payment source)".
const paymentOf = (row) => String(row.payment_source ?? "").trim() || NO_PAYMENT;

// City × Category matrix. Cities and categories are grouped ignoring capitals and extra spaces
// ("delhi " = "Delhi"); a city is shown in title case, a category as first seen.
const NO_CITY = "No city";
const OTHERS_CATEGORY = "Others";
const squash = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const titleCase = (text) => text.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
const cityOf = (row) => titleCase(squash(row.city)) || NO_CITY;
const categoryKeyOf = (row) => squash(row.order_category).toLowerCase() || OTHERS_CATEGORY.toLowerCase();

// allStatusRows: orders after every filter except Order Status (→ All Orders column).
// rows: orders after every filter (→ category cells and Row Total).
// Rows: cities by All Orders, highest first. Columns: categories A–Z, Others last; they come from
// allStatusRows so they stay put when the Order Status filter changes.
function buildCityCategoryMatrix(allStatusRows, rows) {
  const categoryNames = new Map(); // lower-case key → name shown
  allStatusRows.forEach((row) => {
    const key = categoryKeyOf(row);
    if (!categoryNames.has(key)) categoryNames.set(key, squash(row.order_category) || OTHERS_CATEGORY);
  });
  const othersKey = OTHERS_CATEGORY.toLowerCase();
  const categories = [...categoryNames.keys()]
    .sort((a, b) => (a === othersKey) - (b === othersKey) || categoryNames.get(a).localeCompare(categoryNames.get(b)))
    .map((key) => ({ key, label: categoryNames.get(key) }));

  const cities = new Map(); // city → { city, allOrders, cells: { categoryKey: n }, rowTotal }
  const cityRow = (city) => {
    if (!cities.has(city)) cities.set(city, { city, allOrders: 0, cells: {}, rowTotal: 0 });
    return cities.get(city);
  };
  allStatusRows.forEach((row) => { cityRow(cityOf(row)).allOrders += 1; });
  rows.forEach((row) => {
    const entry = cityRow(cityOf(row));
    const key = categoryKeyOf(row);
    entry.cells[key] = (entry.cells[key] ?? 0) + 1;
    entry.rowTotal += 1;
  });
  const body = [...cities.values()].sort((a, b) => b.allOrders - a.allOrders || a.city.localeCompare(b.city));

  const totals = { allOrders: allStatusRows.length, cells: {}, rowTotal: rows.length };
  categories.forEach(({ key }) => { totals.cells[key] = body.reduce((sum, entry) => sum + (entry.cells[key] ?? 0), 0); });
  return { categories, rows: body, totals };
}

// Column alignment (header and values the same):
//   left   — words, names, dates (read from the start)
//   center — short counts and the Campaign ID (small numbers under wide headers)
//   right  — money and percentages (digits line up for comparing)
const columnAlign = (column) => {
  if (column.type === "count" || column.key === "campaign_id") return "center";
  if (["money", "money2", "pct"].includes(column.type)) return "right";
  return "left";
};
const ALIGN_CLASS = { left: "", center: "text-center tabular-nums", right: "text-right tabular-nums" };

function platformBadgeClass(platform) {
  switch (String(platform ?? "").toLowerCase()) {
    case "android": return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "ios": return "bg-slate-100 text-slate-700 ring-slate-300";
    default: return "bg-slate-100 text-slate-600 ring-slate-200";
  }
}

const displayDate = (value) => {
  if (!value) return "—";
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const asNumber = (value) => (value === null || value === undefined || value === "" ? NaN : Number(value));
const money = (value) => (Number.isFinite(asNumber(value)) ? `₹${asNumber(value).toLocaleString("en-IN")}` : "—");
const money2 = (value) => (Number.isFinite(asNumber(value)) ? `₹${asNumber(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—");
const pct = (value) => (Number.isFinite(asNumber(value)) ? `${asNumber(value).toFixed(2)}%` : "—");
const count = (value) => (Number.isFinite(asNumber(value)) ? asNumber(value).toLocaleString("en-IN") : "0");

function formatCell(row, column) {
  const value = row[column.key];
  switch (column.type) {
    case "date":
    case "dateLink": return displayDate(value);
    case "month": return monthLabel(value);
    case "money": return money(value);
    case "money2": return money2(value);
    case "pct": return pct(value);
    case "count": return count(value);
    default: return value === null || value === undefined || value === "" ? "—" : value;
  }
}

// Only http(s) links are opened; anything else is shown as plain text.
const safeUrl = (value) => (/^https?:\/\//i.test(String(value ?? "").trim()) ? String(value).trim() : "");

// Multi-select filter: nothing ticked = all. Trimmed like the options (optionsOf).
const isPicked = (list, value) => list.length === 0 || list.includes(String(value ?? "").trim());
const contains = (value, term) => String(value ?? "").toLowerCase().includes(term);
const optionsOf = (rows, key) =>
  [...new Set(rows.map((row) => String(row[key] ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));

const exportCsv = (name, columns, rows) => downloadCsv(
  `${name}-${new Date().toISOString().slice(0, 10)}.csv`,
  columns.map((c) => c.label),
  rows.map((row) => columns.map((c) => (c.type === "month" ? monthLabel(row[c.key]) : row[c.key]))),
);

// Loads `fetcher(params)` whenever `params` change; answers to older requests are ignored.
// `pick` turns the answer into the row list (default: the answer itself when it is a list).
const listOf = (data) => (Array.isArray(data) ? data : []);
function useReport(fetcher, params, errorText, pick = listOf) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const key = JSON.stringify(params);

  useEffect(() => {
    const requestId = ++latest.current;
    setLoading(true);
    setError("");
    fetcher(params)
      .then((data) => {
        if (requestId === latest.current) setRows(pick(data));
      })
      .catch((loadError) => {
        if (requestId === latest.current) setError(loadError instanceof Error ? loadError.message : errorText);
      })
      .finally(() => {
        if (requestId === latest.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { rows, loading, error };
}

const selectClass = "h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";
const cardClass = "overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]";
const smallButton = "h-[30px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50";
const exportButton = "h-[30px] rounded-lg border border-brand-600 bg-brand-600 px-3 text-[10px] font-bold text-white transition hover:brightness-95 disabled:opacity-50";

// Dropdown filters with a search box (components/SearchableFilter.jsx).
function SearchFilter({ label, value, onChange, placeholder }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[10px] font-bold text-slate-600">{label}</span>
      <input className={selectClass} type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label} />
    </label>
  );
}

// Dropdown with a checkbox per option and a search box. Nothing ticked = all.
function MultiSelectFilter({ label, allLabel, options, selected, onChange }) {
  return <SearchableMultiSelect label={label} allLabel={allLabel} options={options} selected={selected} onChange={onChange} triggerClass={selectClass} />;
}

// Order status distribution as an SVG donut; hover a slice or legend row for its count.
function StatusDonut({ slices, total }) {
  const radius = 60;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  if (total === 0) return <div className="px-3 py-8 text-center text-[11px] text-slate-500">No orders match the filters.</div>;
  return (
    <div className="flex flex-col items-center gap-4 p-4">
      <svg viewBox="0 0 160 160" className="h-[110px] w-[110px] shrink-0" role="img" aria-label="Order status distribution">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="24" />
        {slices.map((slice) => {
          const length = (slice.count / total) * circumference;
          const circle = (
            <circle key={slice.status} cx="80" cy="80" r={radius} fill="none" stroke={slice.color} strokeWidth="24"
              strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)">
              <title>{`${slice.status}: ${slice.count} (${((slice.count / total) * 100).toFixed(1)}%)${slice.detail ? `\n${slice.detail}` : ""}`}</title>
            </circle>
          );
          offset += length;
          return circle;
        })}
        <text x="80" y="77" textAnchor="middle" className="fill-slate-800" style={{ fontSize: 22, fontWeight: 800 }}>{total}</text>
        <text x="80" y="96" textAnchor="middle" className="fill-slate-500" style={{ fontSize: 10 }}>orders</text>
      </svg>
    </div>
  );
}

// Status legend: one full-width horizontal line (scrolls sideways if it ever runs out of room).
function StatusLegend({ slices, total }) {
  if (total === 0) return null;
  return (
    <ul className="m-0 flex list-none items-center gap-5 overflow-x-auto whitespace-nowrap p-0" aria-label="Order status legend">
      {slices.map((slice) => (
        <li key={slice.status} className="flex shrink-0 items-center gap-1.5 text-[11px] text-slate-600" title={`${slice.status}: ${slice.count} orders${slice.detail ? `\n${slice.detail}` : ""}`}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.color }} aria-hidden="true" />
          <span>{slice.status}</span>
          <span className="font-bold tabular-nums text-slate-800">{slice.count}</span>
          <span className="tabular-nums text-slate-400">({((slice.count / total) * 100).toFixed(0)}%)</span>
        </li>
      ))}
    </ul>
  );
}

// City (rows) × order Category (columns), value = order count.
// All Orders ignores the Order Status filter; category cells, Row Total and the Total row follow it.
function CityCategoryMatrix({ matrix }) {
  const { categories, rows: cityRows, totals } = matrix;
  // Click a column name to sort the cities (unsorted = All Orders, highest first). Total stays last.
  const { sort, toggle, sortedRows: rows } = useTableSort(cityRows, (entry, key) =>
    key.startsWith("cat:") ? entry.cells[key.slice(4)] ?? 0 : entry[key]);
  const cell = (value) => <span className={value ? "" : "text-slate-300"}>{(value ?? 0).toLocaleString("en-IN")}</span>;
  const th = "px-3.5 py-3 text-center";
  const td = "px-3.5 py-2 text-center tabular-nums";
  const firstCol = "sticky left-0 px-3.5 text-left";
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full border-collapse whitespace-nowrap text-[11px] [&_td]:align-middle [&_th]:align-middle">
        <thead>
          <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-[0.045em] text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:bg-slate-50 [&>th]:shadow-[0_1px_0_#e2e8f0]">
            <SortableTh sortKey="city" sort={sort} onToggle={toggle} className={`${firstCol} z-[2] py-3`}>City</SortableTh>
            <SortableTh sortKey="allOrders" sort={sort} onToggle={toggle} align="center" className={`${th} bg-brand-50/70 text-brand-700`} title="All orders of the city, whatever their status (the Order Status filter does not apply)">All Orders</SortableTh>
            {categories.map((category) => (
              <SortableTh key={category.key} sortKey={`cat:${category.key}`} sort={sort} onToggle={toggle} align="center" className={th}>{category.label}</SortableTh>
            ))}
            <SortableTh sortKey="rowTotal" sort={sort} onToggle={toggle} align="center" className={`${th} text-slate-700`} title="Sum of the category columns (follows the Order Status filter)">Row Total</SortableTh>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="border-t border-slate-100">
              <td colSpan={categories.length + 3} className="px-5 py-6 text-center text-[11px] text-slate-500">No orders match the filters.</td>
            </tr>
          )}
          {rows.map((entry) => (
            <tr key={entry.city} className="border-t border-slate-100 text-slate-600 even:bg-slate-50/50 hover:bg-brand-50/40">
              <td className={`${firstCol} z-[1] bg-white py-2 font-semibold text-slate-700`}>{entry.city}</td>
              <td className={`${td} bg-brand-50/40 font-bold text-brand-700`}>{cell(entry.allOrders)}</td>
              {categories.map((category) => <td key={category.key} className={td}>{cell(entry.cells[category.key])}</td>)}
              <td className={`${td} font-bold text-slate-800`}>{cell(entry.rowTotal)}</td>
            </tr>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800 [&>td]:sticky [&>td]:bottom-0 [&>td]:bg-slate-50">
              <td className={`${firstCol} z-[2] py-2`}>Total</td>
              <td className={`${td} text-brand-700`}>{cell(totals.allOrders)}</td>
              {categories.map((category) => <td key={category.key} className={td}>{cell(totals.cells[category.key])}</td>)}
              <td className={td}>{cell(totals.rowTotal)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function Kpi({ label, value, hint, tone }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2">
      <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-slate-500">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className={`text-[20px] font-extrabold tabular-nums ${tone}`}>{typeof value === "number" ? value.toLocaleString("en-IN") : value}</span>
        <span className="truncate text-[10px] text-slate-400">{hint}</span>
      </div>
    </div>
  );
}

// Totals of the coupon report rows shown (after every filter): "was it worth it?" in one line.
// Cost per Redeemed Order = all their cost ÷ all their redeemed coupons (shared/campaignMetrics.js).
function CouponTotals({ rows }) {
  const totalCost = rows.reduce((sum, row) => sum + (Number(row.total_cost) || 0), 0);
  const redeemed = rows.reduce((sum, row) => sum + (Number(row.coupons_redeemed) || 0), 0);
  const perOrder = costPerRedeemedOrder(totalCost, redeemed);
  return (
    <div className="grid grid-cols-2 gap-3 border-b border-slate-100 px-4 py-3 sm:grid-cols-4 sm:px-5">
      <Kpi label="Campaigns" value={rows.length} hint="in the report" tone="text-slate-800" />
      <Kpi label="Total Cost" value={money(totalCost)} hint="fees + other cost" tone="text-slate-800" />
      <Kpi label="Coupon Redeemed" value={redeemed} hint="completed orders" tone="text-emerald-600" />
      <Kpi label="Cost / Redeemed Order" value={money2(perOrder)} hint="lower is better" tone="text-brand-700" />
    </div>
  );
}

const NUMERIC_TYPES = ["money", "money2", "pct", "count"];

// Blank values always go last, whichever way the column is sorted.
function compareRows(a, b, column, direction) {
  const left = a[column.key];
  const right = b[column.key];
  const leftBlank = left === null || left === undefined || left === "";
  const rightBlank = right === null || right === undefined || right === "";
  if (leftBlank || rightBlank) return leftBlank === rightBlank ? 0 : leftBlank ? 1 : -1;
  const result = NUMERIC_TYPES.includes(column.type) || column.key === "campaign_id"
    ? Number(left) - Number(right)
    : String(left).localeCompare(String(right), "en", { sensitivity: "base", numeric: true });
  return direction === "asc" ? result : -result;
}

const NO_SORT = { key: "", direction: "asc" };
// Rows in the order a table shows them (no sorted column = the server's order).
function sortRows(rows, columns, sort) {
  const column = columns.find((c) => c.key === sort.key);
  if (!column) return rows;
  return [...rows].sort((a, b) => compareRows(a, b, column, sort.direction));
}

// `sort` / `onSortChange` are optional: pass them when something outside the table (an export)
// needs the rows in the order shown; otherwise the table keeps its own sorting.
function ReportTable({ columns, rows, loading, error, loadingText, minWidth, sort: outerSort, onSortChange, emptyText = "No rows match the filters." }) {
  // Click a column name: sort ascending, click again: descending, a third time: back to the server's order.
  const [ownSort, setOwnSort] = useState(NO_SORT);
  const sort = outerSort ?? ownSort;
  const setSort = onSortChange ?? setOwnSort;
  const sortedRows = useMemo(() => sortRows(rows, columns, sort), [rows, columns, sort]);

  // 10 rows a page; back to page 1 when filters or sorting change.
  const pager = usePagination(sortedRows, (row, index) => row.id ?? row.campaign_id ?? index);
  const scroll = useVisibleRows([pager.pageRows]); // 5 rows in view, the other 5 scroll

  function toggleSort(key) {
    setSort((current) => {
      if (current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return { key: "", direction: "asc" };
    });
  }

  if (error) return <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700" role="alert">{error}</div>;
  if (loading) return <div className="px-5 py-6 text-center text-[11px] text-slate-500">{loadingText}</div>;
  return (
    <>
    <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto">
      <table className={`w-full ${minWidth} border-collapse whitespace-nowrap text-left text-[11px] [&_th]:align-middle [&_td]:align-middle`}>
        <thead>
          <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-[0.045em] text-slate-500 [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-50 [&>th]:shadow-[0_1px_0_#e2e8f0]">
            {columns.map((column) => {
              const active = sort.key === column.key;
              const align = columnAlign(column);
              return (
                <th key={column.key} className={`px-3.5 py-3 ${ALIGN_CLASS[align]}`}
                  aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                  {/* The arrow shows only on the sorted column. On right-aligned columns it sits
                      before the name, so the name's right edge lines up with the values below. */}
                  {/* A column with a `tip` explains itself on hover (dotted underline). */}
                  <button type="button" onClick={() => toggleSort(column.key)} title={column.tip ? `${column.tip}\nClick to sort.` : `Sort by ${column.label}`}
                    className={`inline-flex items-center gap-1 uppercase tracking-[0.045em] hover:text-brand-700 ${align === "right" ? "flex-row-reverse" : ""} ${active ? "text-brand-700" : ""}`}
                    style={{ padding: 0, border: 0, background: "none", font: "inherit", cursor: "pointer" }}>
                    <span className={column.tip ? "underline decoration-dotted decoration-slate-400 underline-offset-2" : ""}>{column.label}</span>
                    {active && <span aria-hidden="true">{sort.direction === "asc" ? "▲" : "▼"}</span>}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="border-t border-slate-100">
              <td colSpan={columns.length} className="px-5 py-6 text-center text-[11px] text-slate-500">{emptyText}</td>
            </tr>
          )}
          {pager.pageRows.map((row, index) => (
            <tr className="border-t border-slate-100 text-slate-600 transition even:bg-slate-50/50 hover:bg-brand-50/40" key={row.id ?? `${row.campaign_id}-${index}`}>
              {columns.map((column) => {
                if (column.type === "platform") {
                  return (
                    <td key={column.key} className="px-3.5 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-md px-2 py-1 text-[9px] font-bold ring-1 ring-inset ${platformBadgeClass(row.platform)}`}>{row.platform || "—"}</span>
                    </td>
                  );
                }
                const text = formatCell(row, column);
                if (column.href) {
                  const url = safeUrl(row[column.href]);
                  const strong = column.type === "link" ? "font-bold" : "font-semibold";
                  return (
                    <td key={column.key} className="px-3.5 py-3">
                      {url && text !== "—" ? (
                        <a className={`${strong} text-brand-600 underline-offset-2 hover:underline`} href={url} target="_blank" rel="noopener noreferrer">{text}</a>
                      ) : (
                        <span className={column.type === "link" ? "font-bold text-slate-700" : ""}>{text}</span>
                      )}
                    </td>
                  );
                }
                const emphasis = column.key === "spends" || column.key === "total_cost" ? "font-semibold text-slate-800" : "";
                return (
                  <td key={column.key} className={`px-3.5 py-3 ${ALIGN_CLASS[columnAlign(column)]} ${emphasis}`}>{text}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    <Pagination pager={pager} />
    </>
  );
}

// Small dropdown without a search box, for the fixed choices in Coupon Insights.
function ChoiceSelect({ label, value, onChange, options }) {
  return (
    <label className="flex items-center gap-2">
      <span className="text-[10px] font-bold text-slate-600">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}
        className="h-[30px] rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10">
        {options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}
      </select>
    </label>
  );
}

// Y-axis top: a round number at or above `max`, split into 4 whole-number steps.
function niceMax(max) {
  if (!(max > 0)) return 4;
  const raw = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((s) => s * magnitude >= raw) * magnitude);
  return step * 4;
}

// Line chart with a dot per month. Y = the chosen metric; hover (or touch) a month for its
// Applied / Redeemed / Cancelled numbers. Drawn at the card's real width so text never stretches.
function TrendChart({ months, metric }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.floor(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, [months.length === 0]); // the empty message and the chart are different elements

  useEffect(() => { setHover(null); }, [months, metric]);

  if (months.length === 0) return <div ref={wrapRef} className="px-5 py-10 text-center text-[11px] text-slate-500">No coupon orders yet.</div>;

  const height = 270;
  const pad = { top: 18, right: 18, bottom: 36, left: 46 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const key = METRIC_KEY[metric];
  const yMax = niceMax(Math.max(...months.map((m) => m[key])));
  const ticks = [0, 1, 2, 3, 4].map((i) => (yMax * i) / 4);
  const n = months.length;
  const x = (i) => (n === 1 ? pad.left + plotWidth / 2 : pad.left + (i * plotWidth) / (n - 1));
  const y = (value) => pad.top + plotHeight - (value / yMax) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil((n * 62) / plotWidth));
  const path = months.map((m, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(m[key]).toFixed(1)}`).join(" ");

  function pointAt(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const index = n === 1 ? 0 : Math.round(((px - pad.left) / plotWidth) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, index)));
  }

  const active = hover === null ? null : months[hover];
  const tipOnLeft = hover !== null && x(hover) > width - 190;

  return (
    <div ref={wrapRef} className="relative w-full">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block touch-pan-y select-none"
        role="img" aria-label={`${METRIC_LABEL[metric]} per month`}
        onPointerMove={pointAt} onPointerDown={pointAt} onPointerLeave={() => setHover(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="#e2e8f0" strokeDasharray={tick === 0 ? "" : "3 4"} />
            <text x={pad.left - 8} y={y(tick) + 3.5} textAnchor="end" className="fill-slate-400" style={{ fontSize: 10 }}>{tick.toLocaleString("en-IN")}</text>
          </g>
        ))}
        {/* Month labels: the last month always, then every `labelEvery`-th month going back. */}
        {months.map((m, i) => (n - 1 - i) % labelEvery === 0 ? (
          <text key={m.month} x={x(i)} y={height - pad.bottom + 18} textAnchor="middle" className="fill-slate-500" style={{ fontSize: 10 }}>{monthLabel(m.month)}</text>
        ) : null)}
        {active && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotHeight} stroke="#cbd5e1" />}
        <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="text-brand-600" />
        {months.map((m, i) => (
          <circle key={m.month} cx={x(i)} cy={y(m[key])} r={hover === i ? 5.5 : 3.5} fill="#fff" stroke="currentColor" strokeWidth="2" className="text-brand-600" />
        ))}
      </svg>
      {active && (
        <div className="pointer-events-none absolute z-10 min-w-[170px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] shadow-[0_6px_20px_rgba(37,33,58,0.12)]"
          style={{ left: x(hover), top: Math.max(4, y(active[key]) - 40), transform: tipOnLeft ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}>
          <div className="mb-1 font-bold text-slate-800">{monthLabel(active.month)}</div>
          {TREND_COLUMNS.slice(1).map((column) => (
            <div key={column.key} className="flex justify-between gap-4 text-slate-600">
              <span className={METRIC_KEY[metric] === column.key ? "font-bold text-brand-700" : ""}>{column.label}</span>
              <span className="font-bold tabular-nums text-slate-800">{count(active[column.key])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Header row of a Coupon Insights card: title + note on the left, controls on the right.
function InsightHeader({ title, note, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-2">
      <div>
        <div className="text-[11px] font-bold text-slate-700">{title}</div>
        {note && <div className="mt-0.5 text-[10px] text-slate-400">{note}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
    </div>
  );
}

// Section 4 — Coupon Insights. Lifetime; the page filters do not apply. One Applied / Redeemed
// dropdown for the whole section.
function CouponInsights() {
  const [metric, setMetric] = useState("applied");
  const [trendDateBy, setTrendDateBy] = useState("booking");
  const [redeemDateBy, setRedeemDateBy] = useState("booking");
  const [issueSort, setIssueSort] = useState(NO_SORT);
  const [redeemSort, setRedeemSort] = useState(NO_SORT);

  // The trend answer carries every metric, so switching Applied / Redeemed only redraws the chart.
  const trend = useReport(getCouponTrend, { date_by: trendDateBy }, "The coupon trend could not be loaded.", monthsOf);
  const [rankBy, setRankBy] = useState(RANK_OPTIONS[0][0]); // Top 5 has its own "Rank by"
  const top = useReport(getTopCampaigns, { rank_by: rankBy }, "The top campaigns could not be loaded.", campaignsOf);
  const issue = useReport(getIssueMonthReport, { metric }, "Coupons by issue month could not be loaded.", monthsOf);
  const redeem = useReport(getRedeemMonthReport, { metric, date_by: redeemDateBy }, "Coupons by redeem month could not be loaded.", monthsOf);
  const metricText = METRIC_LABEL[metric];

  return (
    <section className={`mt-6 ${cardClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
        <div>
          <div className="text-[13px] font-bold text-slate-700">Coupon Insights</div>
          <div className="mt-0.5 text-[10px] text-slate-400">Lifetime. The filters at the top of the page do not apply. Campaigns with a Live Date and a coupon code; orders counted from Live Date to Coupon End Date.</div>
        </div>
        <ChoiceSelect label="Metric" value={metric} onChange={setMetric} options={METRIC_OPTIONS} />
      </div>

      <div className="flex flex-col gap-4 p-4 sm:px-5">
        {/* 1. Coupon trend */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
          <InsightHeader title={`${metricText} per Month`} note="Hover a month for Applied, Redeemed and Cancelled.">
            <ChoiceSelect label="Month by" value={trendDateBy} onChange={setTrendDateBy} options={TREND_DATE_OPTIONS} />
            <button type="button" className={exportButton} disabled={trend.loading || trend.rows.length === 0}
              onClick={() => exportCsv(`coupon-trend-${trendDateBy}`, TREND_COLUMNS, trend.rows)}>↓ Export CSV</button>
          </InsightHeader>
          {trend.error
            ? <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700" role="alert">{trend.error}</div>
            : trend.loading
              ? <div className="px-5 py-10 text-center text-[11px] text-slate-500">Loading coupon trend…</div>
              : <div className="px-2 pt-2"><TrendChart months={trend.rows} metric={metric} /></div>}
        </div>

        {/* 2. Top 5 campaigns */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
          <InsightHeader title={`Top 5 Campaigns by ${RANK_LABEL[rankBy]}`}
            note={`${RANK_NOTES[rankBy]} Dense rank: campaigns with the same value share a rank, so ties can show more than 5 rows.`}>
            <ChoiceSelect label="Rank by" value={rankBy} onChange={setRankBy} options={RANK_OPTIONS} />
          </InsightHeader>
          <ReportTable columns={TOP_COLUMNS} rows={top.rows} loading={top.loading} error={top.error}
            loadingText="Loading top campaigns…" minWidth="min-w-[1000px]" emptyText="No campaign qualifies for this ranking yet." />
        </div>

        {/* 3.1 Issue month */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
          <InsightHeader title={`${metricText} by Issue Month`}
            note="Rows = Live month. Coupon Issued = campaigns that went live that month. Later = months from the Live month to the Order Date.">
            <button type="button" className={exportButton} disabled={issue.loading || issue.rows.length === 0}
              onClick={() => exportCsv(`issue-month-${metric}`, ISSUE_COLUMNS, sortRows(issue.rows, ISSUE_COLUMNS, issueSort))}>↓ Export CSV</button>
          </InsightHeader>
          <ReportTable columns={ISSUE_COLUMNS} rows={issue.rows} loading={issue.loading} error={issue.error}
            sort={issueSort} onSortChange={setIssueSort}
            loadingText="Loading coupons by issue month…" minWidth="min-w-[820px]" emptyText="No campaigns with a coupon yet." />
        </div>

        {/* 3.2 Redeem month */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
          <InsightHeader title={`${metricText} by Redeem Month`}
            note="Rows = month of the order's date. Coupon Issued = campaigns that went live that month. Old = months from the coupon's Live month.">
            <ChoiceSelect label="Redeem month by" value={redeemDateBy} onChange={setRedeemDateBy} options={REDEEM_DATE_OPTIONS} />
            <button type="button" className={exportButton} disabled={redeem.loading || redeem.rows.length === 0}
              onClick={() => exportCsv(`redeem-month-${metric}-${redeemDateBy}`, REDEEM_COLUMNS, sortRows(redeem.rows, REDEEM_COLUMNS, redeemSort))}>↓ Export CSV</button>
          </InsightHeader>
          <ReportTable columns={REDEEM_COLUMNS} rows={redeem.rows} loading={redeem.loading} error={redeem.error}
            sort={redeemSort} onSortChange={setRedeemSort}
            loadingText="Loading coupons by redeem month…" minWidth="min-w-[820px]" emptyText="No coupon orders yet." />
        </div>
      </div>
    </section>
  );
}

export default function InfluencerPerformance() {
  const [filters, setFilters] = useState(NO_CAMPAIGN_FILTERS);
  const [adFilters, setAdFilters] = useState(NO_AD_FILTERS);
  const setFilter = (key) => (value) => setFilters((current) => ({ ...current, [key]: value }));
  const setAdFilter = (key) => (value) => setAdFilters((current) => ({ ...current, [key]: value }));
  const [orderFilters, setOrderFilters] = useState(NO_ORDER_FILTERS);
  const setOrderFilter = (key) => (value) => setOrderFilters((current) => ({ ...current, [key]: value }));

  // Server side: only the date filters.
  const coupons = useReport(getCouponReport, { years: filters.years, months: filters.months }, "The coupon report could not be loaded.");
  const orders = useReport(getOrdersReport, { years: filters.years, months: filters.months }, "Customer orders could not be loaded.");
  const ads = useReport(getAdsReport, { years: filters.years, months: filters.months, report_months: adFilters.reportMonths }, "Meta Ads performance could not be loaded.");

  // Client side: campaign filters (both sections), ad filters (section 2).
  // The two search boxes are deferred: typing stays instant and the tables (thousands of orders)
  // catch up right after, instead of being recalculated on every key.
  const nameSearch = useDeferredValue(filters.name);
  const profileSearch = useDeferredValue(filters.profileUrl);
  const matchesCampaign = useMemo(() => {
    const name = nameSearch.trim().toLowerCase();
    const profile = profileSearch.trim().toLowerCase();
    return (row) =>
      isPicked(filters.categories, row.category) &&
      isPicked(filters.regions, row.region) &&
      (!name || contains(row.influencer_name, name)) &&
      (!profile || contains(row.profile_url, profile));
  }, [filters.categories, filters.regions, nameSearch, profileSearch]);

  const couponRows = useMemo(() => coupons.rows.filter(matchesCampaign), [coupons.rows, matchesCampaign]);
  const adRows = useMemo(
    () => ads.rows.filter((row) =>
      matchesCampaign(row) &&
      isPicked(adFilters.funnels, row.funnel) &&
      isPicked(adFilters.locations, row.location) &&
      isPicked(adFilters.adFormats, row.ad_format)),
    [ads.rows, adFilters, matchesCampaign]
  );

  const campaignOrders = useMemo(() => orders.rows.filter(matchesCampaign), [orders.rows, matchesCampaign]);
  // Every order filter except Order Status (the matrix's All Orders column uses these).
  const allStatusOrderRows = useMemo(
    () => campaignOrders.filter((row) =>
      (orderFilters.coupons.length === 0 || orderFilters.coupons.includes(String(row.coupon_code ?? "").trim().toUpperCase())) &&
      (orderFilters.payments.length === 0 || orderFilters.payments.includes(paymentOf(row)))),
    [campaignOrders, orderFilters.coupons, orderFilters.payments]
  );
  const orderRows = useMemo(
    () => allStatusOrderRows.filter((row) => orderFilters.statuses.length === 0 || orderFilters.statuses.includes(statusOf(row))),
    [allStatusOrderRows, orderFilters.statuses]
  );
  const cityCategoryMatrix = useMemo(() => buildCityCategoryMatrix(allStatusOrderRows, orderRows), [allStatusOrderRows, orderRows]);
  const statusOptions = useMemo(() => [...new Set(campaignOrders.map(statusOf))].sort((a, b) => a.localeCompare(b)), [campaignOrders]);
  const couponOptions = useMemo(
    () => [...new Set(campaignOrders.map((row) => String(row.coupon_code ?? "").trim().toUpperCase()).filter(Boolean))].sort(),
    [campaignOrders]
  );
  const paymentOptions = useMemo(() => [...new Set(campaignOrders.map(paymentOf))].sort((a, b) => a.localeCompare(b)), [campaignOrders]);
  // Donut and legend show three groups (Completed / In progress / Cancelled) instead of 12 statuses;
  // hovering a group lists the statuses inside it. The Order Status filter still works per status.
  const statusSlices = useMemo(() => {
    const groups = new Map();
    orderRows.forEach((row) => {
      const status = statusOf(row);
      const key = statusGroup(status);
      const group = groups.get(key) ?? { count: 0, statuses: new Map() };
      group.count += 1;
      group.statuses.set(status, (group.statuses.get(status) ?? 0) + 1);
      groups.set(key, group);
    });
    return [...groups.entries()]
      .sort((a, b) => GROUP_ORDER[a[0]] - GROUP_ORDER[b[0]])
      .map(([key, group]) => ({
        status: GROUP_LABELS[key],
        count: group.count,
        color: GROUP_COLORS[key],
        detail: [...group.statuses.entries()].sort((a, b) => b[1] - a[1]).map(([status, n]) => `${status}: ${n}`).join("\n"),
      }));
  }, [orderRows]);
  const paymentCounts = useMemo(() => {
    const totals = { cod: 0, prepaid: 0 };
    orderRows.forEach((row) => { totals[paymentKind(row)] += 1; });
    return totals;
  }, [orderRows]);
  const hasOrderFilters = orderFilters.statuses.length > 0 || orderFilters.coupons.length > 0 || orderFilters.payments.length > 0;

  const allRows = useMemo(() => [...coupons.rows, ...ads.rows, ...orders.rows], [coupons.rows, ads.rows, orders.rows]);
  const categoryOptions = useMemo(() => optionsOf(allRows, "category"), [allRows]);
  const regionOptions = useMemo(() => optionsOf(allRows, "region"), [allRows]);
  const funnelOptions = useMemo(() => optionsOf(ads.rows, "funnel"), [ads.rows]);
  const locationOptions = useMemo(() => optionsOf(ads.rows, "location"), [ads.rows]);
  const adFormatOptions = useMemo(() => optionsOf(ads.rows, "ad_format"), [ads.rows]);

  const hasCampaignFilters = Object.entries(filters).some(([key, v]) => String(v).trim() !== String(NO_CAMPAIGN_FILTERS[key]));
  const hasAdFilters = Object.values(adFilters).some((list) => list.length > 0);
  const recordCount = (n) => `${n} record${n === 1 ? "" : "s"}`;

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1400px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-5 md:pb-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Campaign analytics</div>
          <h1 className="mb-1 mt-1 text-[17px] font-bold tracking-[-0.3px] text-ink-800 md:text-[19px]">Influencer Performance</h1>
          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">Coupon results and Meta Ads results per influencer campaign.</p>
        </div>
        <span className="rounded-full border border-brand-100 bg-brand-50 px-[11px] py-2 text-[10px] font-bold tracking-wide text-brand-700">VIEW ONLY</span>
      </div>

      {/* Campaign filters — both sections */}
      <section className={`mb-5 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div className="text-[13px] font-bold text-slate-700">Filters</div>
          {hasCampaignFilters && <button type="button" className={smallButton} onClick={() => setFilters(NO_CAMPAIGN_FILTERS)}>Clear filters</button>}
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:px-5 lg:grid-cols-6">
          <MultiSelectFilter label="Category" selected={filters.categories} onChange={setFilter("categories")} allLabel="All categories" options={categoryOptions} />
          <MultiSelectFilter label="Month" selected={filters.months} onChange={setFilter("months")} allLabel="All months" options={MONTHS} />
          <MultiSelectFilter label="Year" selected={filters.years} onChange={setFilter("years")} allLabel="All years" options={YEARS} />
          <SearchFilter label="Influencer Name" value={filters.name} onChange={setFilter("name")} placeholder="Search influencer…" />
          <SearchFilter label="Profile URL" value={filters.profileUrl} onChange={setFilter("profileUrl")} placeholder="Search profile URL…" />
          <MultiSelectFilter label="Region" selected={filters.regions} onChange={setFilter("regions")} allLabel="All regions" options={regionOptions} />
        </div>
        <div className="px-4 pb-3 text-[10px] text-slate-400 sm:px-5">Month and year filter on the campaign's Live Date. These filters apply to both sections.</div>
      </section>

      {/* Section 1 — Influencer Coupon Report */}
      <section className={`mb-6 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div>
            <div className="text-[13px] font-bold text-slate-700">Influencer Coupon Report</div>
            <div className="mt-0.5 text-[10px] text-slate-400">Campaigns with a Live Date and a coupon code. Orders counted from Live Date to Coupon End Date.</div>
            <div className="mt-0.5 text-[10px] text-slate-400">Coupons belong to the whole campaign, not to one post: a campaign's posts share one coupon code, so its orders cannot be split by post.</div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500">{recordCount(couponRows.length)}</span>
            <button type="button" className={exportButton} disabled={coupons.loading || couponRows.length === 0}
              onClick={() => exportCsv("influencer-coupon-report", COUPON_COLUMNS, couponRows)}>↓ Export CSV</button>
          </div>
        </div>
        {!coupons.loading && !coupons.error && <CouponTotals rows={couponRows} />}
        <ReportTable columns={COUPON_COLUMNS} rows={couponRows} loading={coupons.loading} error={coupons.error}
          loadingText="Loading coupon report…" minWidth="min-w-[1280px]" />
      </section>

      {/* Ad filters — section 2 only */}
      <section className={`mb-4 ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div className="text-[13px] font-bold text-slate-700">Ad filters</div>
          {hasAdFilters && <button type="button" className={smallButton} onClick={() => setAdFilters(NO_AD_FILTERS)}>Clear ad filters</button>}
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:px-5">
          <MultiSelectFilter label="Funnel" selected={adFilters.funnels} onChange={setAdFilter("funnels")} allLabel="All funnels" options={funnelOptions} />
          <MultiSelectFilter label="Location" selected={adFilters.locations} onChange={setAdFilter("locations")} allLabel="All locations" options={locationOptions} />
          <MultiSelectFilter label="Ad Format" selected={adFilters.adFormats} onChange={setAdFilter("adFormats")} allLabel="All formats" options={adFormatOptions} />
          <MultiSelectFilter label="Report Month" selected={adFilters.reportMonths} onChange={setAdFilter("reportMonths")} allLabel="All report months" options={REPORT_MONTHS} />
        </div>
        <div className="px-4 pb-3 text-[10px] text-slate-400 sm:px-5">These filters apply to Meta Ads Performance only.</div>
      </section>

      {/* Section 2 — Meta Ads Performance */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div>
            <div className="text-[13px] font-bold text-slate-700">Meta Ads Performance</div>
            <div className="mt-0.5 text-[10px] text-slate-400">One row per ad per report date.</div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500">{recordCount(adRows.length)}</span>
            <button type="button" className={exportButton} disabled={ads.loading || adRows.length === 0}
              onClick={() => exportCsv("meta-ads-performance", AD_COLUMNS, adRows)}>↓ Export CSV</button>
          </div>
        </div>
        <ReportTable columns={AD_COLUMNS} rows={adRows} loading={ads.loading} error={ads.error}
          loadingText="Loading Meta Ads performance…" minWidth="min-w-[1650px]" />
      </section>

      {/* Section 3 — Customer Orders: one card. Filters on top; on the left a small status donut with the
          COD / prepaid summary under it; the orders table on the right. */}
      <section className="mt-6 rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div>
            <div className="text-[13px] font-bold text-slate-700">Customer Orders</div>
            <div className="mt-0.5 text-[10px] text-slate-400">Orders of the campaigns in the coupon report (coupon period only). The filters at the top apply too.</div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500">{recordCount(orderRows.length)}</span>
            <button type="button" className={exportButton} disabled={orders.loading || orderRows.length === 0}
              onClick={() => exportCsv("customer-orders", ORDER_COLUMNS, orderRows)}>↓ Export CSV</button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 px-4 pt-4 sm:px-5">
          <div className="w-full sm:w-[230px]">
            <MultiSelectFilter label="Order Status" allLabel="All statuses" options={statusOptions}
              selected={orderFilters.statuses} onChange={setOrderFilter("statuses")} />
          </div>
          <div className="w-full sm:w-[230px]">
            <MultiSelectFilter label="Coupon Code" allLabel="All coupon codes" options={couponOptions}
              selected={orderFilters.coupons} onChange={setOrderFilter("coupons")} />
          </div>
          <div className="w-full sm:w-[230px]">
            <MultiSelectFilter label="Payment Source" allLabel="All payment sources" options={paymentOptions}
              selected={orderFilters.payments} onChange={setOrderFilter("payments")} />
          </div>
          {hasOrderFilters && <button type="button" className={smallButton} onClick={() => setOrderFilters(NO_ORDER_FILTERS)}>Clear filters</button>}
        </div>

        {!orders.error && !orders.loading && orderRows.length > 0 && (
          <div className="mx-4 mt-4 rounded-lg border border-slate-100 bg-slate-50/60 px-3.5 py-2 sm:mx-5">
            <StatusLegend slices={statusSlices} total={orderRows.length} />
          </div>
        )}

        {orders.error ? (
          <div className="m-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700 sm:mx-5" role="alert">{orders.error}</div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-4 sm:px-5 lg:grid-cols-[230px_minmax(0,1fr)]">
            {/* Left: order status distribution, then the customer order summary under it */}
            <div className="flex flex-col gap-3 self-start">
              <div className="rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-bold text-slate-700">Order Status</div>
                {orders.loading
                  ? <div className="px-3 py-8 text-center text-[11px] text-slate-500">Loading…</div>
                  : <StatusDonut slices={statusSlices} total={orderRows.length} />}
              </div>
              <div className="rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-bold text-slate-700">Customer Order Summary</div>
                <div className="flex flex-col gap-2 p-3">
                  <Kpi label="COD Orders" value={orders.loading ? 0 : paymentCounts.cod} hint="paylater" tone="text-amber-600" />
                  <Kpi label="Prepaid Orders" value={orders.loading ? 0 : paymentCounts.prepaid} hint="not paylater" tone="text-emerald-600" />
                </div>
              </div>
            </div>

            {/* Right: orders */}
            <div className="min-w-0 self-start overflow-hidden rounded-xl border border-slate-200">
              <div className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-bold text-slate-700">Orders</div>
              <ReportTable columns={ORDER_COLUMNS} rows={orderRows} loading={orders.loading} error=""
                loadingText="Loading orders…" minWidth="min-w-[1600px]" />
            </div>

            {/* Full width: orders by City × Category */}
            <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 lg:col-span-2">
              <div className="border-b border-slate-100 px-3.5 py-2">
                <div className="text-[11px] font-bold text-slate-700">Orders by City &amp; Category</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  All Orders counts every status; the category columns, Row Total and Total row follow the Order Status filter.
                </div>
              </div>
              {orders.loading
                ? <div className="px-5 py-6 text-center text-[11px] text-slate-500">Loading…</div>
                : <CityCategoryMatrix matrix={cityCategoryMatrix} />}
            </div>
          </div>
        )}
      </section>

      {/* Section 4 — Coupon Insights (lifetime; the filters above do not apply) */}
      <CouponInsights />
    </section>
  );
}
