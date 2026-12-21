import { useEffect, useRef, useState } from "react";
import { downloadWorkbook } from "../utils/excel";
import { campaignsSheet, postsSheet } from "../utils/campaignExport";
import { approvalLabel } from "../utils/workflows";
import { AUDIENCE_COLUMNS, audienceText } from "../utils/audienceText";

/* ------------------------------------------------------------------ *
 *  Column catalogue (fixed + optional)                               *
 * ------------------------------------------------------------------ */
// Shown first in every view: Campaign ID (always) and Influencer Name. Everything else is chosen per view.
const fixedColumnCatalog = [
  { id: "influencer_name",  label: "Influencer / profile", fixed: true },
];
const fixedColumnIds = fixedColumnCatalog.map((c) => c.id);

// ── Single field registry ───────────────────────────────────────────
// THE one place to add/rename a campaign field. Everything else is derived:
//   • baseColumnCatalog → columns a view can show
//   • formulaFieldMap   → fields custom-metric formulas accept (mark `numeric: true`)
const FIELDS = [
  { id: "live_date", label: "Live date" },
  { id: "category_services", label: "Category / service" },
  { id: "gender_distribution", label: "Gender audience" },       // Male % · Female %
  { id: "audience_city_distribution", label: "City audience" },  // top cities
  { id: "audience_age_distribution", label: "Age audience" },    // age groups
  { id: "quoted_cost_breakdown", label: "First quote" },         // First Cost (Quote) per deliverable
  { id: "total_cost", label: "Final cost", numeric: true },      // influencer fee + agency fee + other cost (all posts)
  { id: "poc", label: "POC" },
  { id: "views", label: "Views", numeric: true },
  { id: "total_engagement", label: "Engagement", numeric: true },
  { id: "approval_status", label: "Approval stage · status" },
  { id: "platform", label: "Platforms" },
  { id: "posts_summary", label: "Posts" }, // "Instagram ×2 · YouTube"
  { id: "posts_count", label: "Posts count", numeric: true },
  { id: "posts_live", label: "Posts live", numeric: true },
  { id: "region", label: "Region" },
  { id: "influencer_city", label: "Influencer city" },
  { id: "content_type", label: "Content type" },
  { id: "follower_count", label: "Followers" },
  { id: "coupon_code", label: "Coupon code" },
  { id: "coupons_applied", label: "Coupons applied", numeric: true },
  { id: "coupons_redeemed", label: "Coupons redeemed", numeric: true },
  { id: "cost_per_redeemed_order", label: "Cost / redeemed order", numeric: true }, // total cost ÷ coupons redeemed
  { id: "profile_url", label: "Profile URL" },
  { id: "video_link", label: "Video link" },
  { id: "influencer_fee", label: "Influencer fee", numeric: true },
  { id: "agency_fee", label: "Agency fee", numeric: true },
  { id: "other_cost", label: "Other cost", numeric: true },
  { id: "likes", label: "Likes", numeric: true },
  { id: "comments", label: "Comments", numeric: true },
  { id: "shares", label: "Shares", numeric: true },
  { id: "reposts", label: "Reposts", numeric: true },
  { id: "saves", label: "Saves", numeric: true },
  { id: "male_audience_pct", label: "Male audience %", numeric: true },
  { id: "female_audience_pct", label: "Female audience %", numeric: true },
  { id: "influencer_gender", label: "Influencer gender" },
  { id: "influencer_language", label: "Influencer language" },
  { id: "niche", label: "Niche" },
  { id: "influencer_tier", label: "Influencer tier" },
  { id: "agency_source", label: "Agency source" },
  { id: "ad_rights_days", label: "Ad rights (days)", numeric: true },
  { id: "ad_video_editors", label: "Ad video editors" },
  { id: "ad_video_assigned_date", label: "Ad video assigned date" },
  { id: "ad_video_notes", label: "Ad video notes" },
  { id: "ad_videos_ready", label: "Ad videos ready" },
  { id: "ad_video_links", label: "Ad video links" },
  { id: "ad_videos_live", label: "Ad videos live" },
  { id: "first_ad_live_date", label: "Perf Ad Live date" },
  { id: "coupon_end_date", label: "Coupon end date" },
  { id: "created_at", label: "Created at" },
];

// Derived — do not edit these by hand; add fields in FIELDS above.
const baseColumnCatalog = FIELDS.map(({ id, label }) => ({ id, label }));
const numericFields = FIELDS.filter((f) => f.numeric).map((f) => f.id);

// Views come ONLY from getViews() (the API). No hardcoded fallback list and no
// localStorage copy — so there is a single source of truth and nothing can drift.

/* ------------------------------------------------------------------ *
 *  Formula engine                                                    *
 * ------------------------------------------------------------------ */
const formulaFieldMap = {
  spends: "__spends",                                   // derived cost field
  ...Object.fromEntries(numericFields.map((id) => [id, id])),
};

const campaignSpend = (c) =>
  (Number(c.influencer_fee) || 0) +
  (Number(c.agency_fee) || 0) +
  (Number(c.other_cost) || 0);

const tokenizeFormula = (formula) => {
  const tokens = [];
  let pos = 0;
  const pattern = /\s*([A-Za-z_][A-Za-z0-9_]*|(?:\d+\.?\d*|\.\d+)|[()+\-*/])/y;
  while (pos < formula.length) {
    pattern.lastIndex = pos;
    const m = pattern.exec(formula);
    if (!m) return null;
    tokens.push(m[1]);
    pos = pattern.lastIndex;
  }
  return tokens;
};

const validateFormula = (formula) => {
  const tokens = tokenizeFormula(String(formula || ""));
  if (!tokens || !tokens.length) return false;
  let index = 0;
  function factor() {
    const t = tokens[index];
    if (t === "+" || t === "-") { index++; return factor(); }
    if (t === "(") { index++; if (!expr()) return false; if (tokens[index] !== ")") return false; index++; return true; }
    if (t === undefined) return false;
    if (/^\d/.test(t) || t.startsWith(".")) { index++; return true; }
    if (Object.prototype.hasOwnProperty.call(formulaFieldMap, t)) { index++; return true; }
    return false;
  }
  function term() {
    if (!factor()) return false;
    while (tokens[index] === "*" || tokens[index] === "/") { index++; if (!factor()) return false; }
    return true;
  }
  function expr() {
    if (!term()) return false;
    while (tokens[index] === "+" || tokens[index] === "-") { index++; if (!term()) return false; }
    return true;
  }
  return expr() && index === tokens.length;
};

// Tokens of a valid formula (null when invalid), worked out once per formula text: the table
// calculates the same few formulas for every row and every sort.
const parsedFormulas = new Map();
function parsedFormula(formula) {
  const text = String(formula || "");
  if (!parsedFormulas.has(text)) parsedFormulas.set(text, validateFormula(text) ? tokenizeFormula(text) : null);
  return parsedFormulas.get(text);
}

const calculateFormula = (c, formula) => {
  const tokens = parsedFormula(formula);
  if (!tokens) return null;
  let index = 0;
  function factor() {
    const t = tokens[index++];
    if (t === "+") return factor();
    if (t === "-") return -factor();
    if (t === "(") { const v = expr(); index++; return v; }
    if (/^\d/.test(t) || t.startsWith(".")) return Number(t);
    const field = formulaFieldMap[t];
    return field === "__spends" ? campaignSpend(c) : Number(c[field]) || 0;
  }
  function term() {
    let value = factor();
    if (value === null) return null;
    while (tokens[index] === "*" || tokens[index] === "/") {
      const op = tokens[index++];
      const right = factor();
      if (right === null || (op === "/" && right === 0)) return null;
      value = op === "*" ? value * right : value / right;
    }
    return value;
  }
  function expr() {
    let value = term();
    if (value === null) return null;
    while (tokens[index] === "+" || tokens[index] === "-") {
      const op = tokens[index++];
      const right = term();
      if (right === null) return null;
      value = op === "+" ? value + right : value - right;
    }
    return value;
  }
  const result = expr();
  return Number.isFinite(result) ? result : null;
};

const formatMetric = (value, name) => {
  if (value === null || !Number.isFinite(value)) return "—";
  const num = Number(value);
  // Show up to 2 decimals when there's a fractional part, and no decimals when
  // it's whole or the decimals are all zeros (e.g. 5 -> 5, 5.2 -> 5.2, 5.25 -> 5.25).
  const formatted = num.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return /^(cpv|cpe|cpm)$/i.test(name) ? "₹" + formatted : formatted;
};

/* ------------------------------------------------------------------ *
 *  View value helpers                                                *
 * ------------------------------------------------------------------ */
const isCustomMetricItem = (item) =>
  item && typeof item === "object" && !Array.isArray(item);

const sanitizeViewValue = (value) => {
  const allowed = new Set(baseColumnCatalog.map((c) => c.id));
  const output = [];
  const seen = new Set();
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item === "string") {
      if (fixedColumnIds.includes(item) || !allowed.has(item) || seen.has(item)) continue;
      output.push(item);
      seen.add(item);
      continue;
    }
    if (isCustomMetricItem(item)) {
      const pairs = Object.entries(item);
      if (pairs.length !== 1) continue;
      const [name, formula] = pairs[0];
      const key = String(name || "").trim().toLowerCase();
      if (!key || typeof formula !== "string" || !validateFormula(formula) || seen.has("metric:" + key)) continue;
      output.push({ [String(name).trim()]: formula });
      seen.add("metric:" + key);
    }
  }
  return output;
};

const hasDefaultFlag = (view) =>
  view?.isDefault === true || view?.isDefault === 1 ||
  view?.is_default === true || view?.is_default === 1;

const getViewEntries = (view) => {
  const value = sanitizeViewValue(view?.value || []);
  const entries = [];
  for (const item of value) {
    if (typeof item === "string") {
      const meta = baseColumnCatalog.find((c) => c.id === item);
      if (meta) entries.push({ ...meta, kind: "field" });
    } else if (isCustomMetricItem(item)) {
      const [name, formula] = Object.entries(item)[0] || [];
      if (name && formula) entries.push({ id: "metric:" + name, label: name, kind: "metric", name, formula });
    }
  }
  return entries;
};

// The stage · status FIELDS are the source of truth ("Negotiation · Sent for approval");
// approval_history is only the audit log (both are written together by the approval step).
const currentApproval = (c) => (c?.approval_status ? approvalLabel(c) : "");

/* ------------------------------------------------------------------ *
 *  Public factory – exported so the dashboard script can read it     *
 * ------------------------------------------------------------------ */
// Built again whenever the views or the active view change, so the active view's columns are
// worked out once here instead of on every table cell (getMetricById runs per cell and per sort).
function buildViewApi(views, activeViewId) {
  const activeView = views.find((v) => v.id === activeViewId) || views[0];
  const entries = getViewEntries(activeView);
  const metricsById = new Map(entries.filter((x) => x.kind === "metric").map((x) => [x.id, x]));
  return {
    getViews: () => views,
    getActiveView: () => activeView,
    getActiveViewId: () => activeViewId,
    getViewEntries: () => entries,
    getViewEntriesFor: getViewEntries,
    getMetricById: (id) => metricsById.get(id) || null,
    isNumeric: (id) => numericFields.includes(id) || metricsById.has(id), // right-aligned in the table
    calculateMetric: (c, metric) => formatMetric(calculateFormula(c, metric.formula), metric.name),
    fixedColumnCatalog,
    fixedColumnIds,
    baseColumnCatalog,
    calculateFormula,
    formatMetric,
    currentApproval,
    sanitizeViewValue,
  };
}

/* ------------------------------------------------------------------ *
 *  CSS (scoped to .view-configuration)                               *
 * ------------------------------------------------------------------ */
const styles = String.raw`
.view-configuration{
  --line:#e8e5f2;--accent:#7048e8;--muted:#6e6880;--green:#19765c;--red:#ad514e;
  --shadow:0 4px 18px rgba(37,33,58,.045);
}
/* ---- Toolbar ---- */
.view-configuration .vc-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px;padding:9px 12px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow)}
.view-configuration .vc-toolbar-left{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.view-configuration .vc-toolbar-left label{font-size:11px;font-weight:650;color:#4b5563}
.view-configuration .vc-toolbar select{font:inherit;font-size:12px;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:#fff;color:#2b2640;min-width:180px}
.view-configuration .vc-toolbar select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px rgba(112,72,232,.15)}
.view-configuration .vc-toolbar-actions{display:flex;gap:8px;flex-wrap:wrap}
.view-configuration .vc-toolbar button{border:0;border-radius:7px;padding:8px 12px;font:inherit;font-size:11px;font-weight:650;cursor:pointer;background:#f3f4f6;color:#374151}
.view-configuration .vc-toolbar button:hover{background:#e5e7eb}
.view-configuration .vc-toolbar button.vc-primary{background:var(--accent);color:#fff}
.view-configuration .vc-toolbar button.vc-primary:hover{background:var(--accent);filter:brightness(.95)}

/* ---- Toast ---- */
.view-configuration .vc-toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:60;background:#20283a;color:#fff;border-radius:9px;padding:11px 15px;font-size:11px;box-shadow:var(--shadow);max-width:calc(100vw - 24px);text-align:center}

`;

/* ------------------------------------------------------------------ *
 *  Component                                                         *
 * ------------------------------------------------------------------ */
export default function ViewConfiguration() {
  // The views and active view the dashboard was started with (see init below).
  const published = useRef({ views: null, activeViewId: null });
  const [views, setViews] = useState([]);
  const [activeViewId, setActiveViewId] = useState("default");
  const [initialized, setInitialized] = useState(false);

  // Toast
  const [toast, setToast] = useState("");

  /* ---------- init ---------- */
  useEffect(() => {
    const init = () => {
      const initial = window.__INFLUENCER_DASHBOARD_DATA__?.views;
      const next = Array.isArray(initial) && initial.length
        ? initial.map((v) => ({ ...v, value: JSON.parse(JSON.stringify(v.value || [])) }))
        : [];
      const preferred = next.find(hasDefaultFlag) || next[0];
      const preferredId = preferred?.id || "default";

      // Publish synchronously so the dashboard script has the views
      // the instant it runs (Home mounts it right after data-ready).
      window.__VIEW_CONFIGURATION__ = buildViewApi(next, preferredId);
      // The dashboard draws with these views itself: the broadcast effect below skips them (no second draw).
      published.current = { views: next, activeViewId: preferredId };

      setViews(next);
      setActiveViewId(preferredId);
      setInitialized(true);
    };
    if (window.__INFLUENCER_DASHBOARD_DATA__) init();
    else window.addEventListener("brand-workspace:data-ready", init);
    return () => window.removeEventListener("brand-workspace:data-ready", init);
  }, []);

  /* ---------- keep the public API up to date ---------- */
  useEffect(() => {
    if (!initialized) return;
    window.__VIEW_CONFIGURATION__ = buildViewApi(views, activeViewId);
  }, [views, activeViewId, initialized]);

  /* ---------- broadcast active-view changes ---------- */
  useEffect(() => {
    if (!initialized) return;
    if (views === published.current.views && activeViewId === published.current.activeViewId) return;
    published.current = { views: null, activeViewId: null }; // from now on every change is new
    const view = views.find((v) => v.id === activeViewId) || views[0];
    window.dispatchEvent(new CustomEvent("brand-workspace:view-changed", {
      detail: { viewId: activeViewId, view },
    }));
  }, [activeViewId, views, initialized]);

  /* ---------- toast bridge for dashboard actions ---------- */
  useEffect(() => {
    const onToast = (event) => setToast(event.detail?.message || "");
    window.addEventListener("brand-workspace:toast", onToast);
    return () => window.removeEventListener("brand-workspace:toast", onToast);
  }, []);

  /* ---------- toast auto-hide ---------- */
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const activeView = views.find((v) => v.id === activeViewId) || views[0];

  /* ---------- export ---------- */
  // One Excel file, two tabs (utils/campaignExport.js): Campaigns = the columns the table shows,
  // Posts = every post of those campaigns. Both follow the page filters.
  const [exporting, setExporting] = useState(false);
  const exportExcel = async () => {
    const filtered = window.__INFLUENCER_DASHBOARD_API__?.getFiltered?.() || [];
    if (!activeView || exporting) return;
    const entries = getViewEntries(activeView);
    // The same columns, in the same order, as the table shows (homeDashboard.js renderCampaigns):
    // Campaign ID first, then the fixed columns, then the view's own — each once.
    const ids = [...new Set(["id", ...fixedColumnIds, ...entries.map((x) => x.id)])];
    const labels = [{ id: "id", label: "Campaign ID" }, ...fixedColumnCatalog, ...baseColumnCatalog, ...entries.filter((x) => x.kind === "metric").map((m) => ({ id: m.id, label: m.label }))];
    const isMetric = (id) => entries.some((x) => x.id === id && x.kind === "metric");
    const columns = ids.map((id) => ({
      id,
      header: labels.find((c) => c.id === id)?.label || id,
      numeric: numericFields.includes(id) || isMetric(id),
    }));

    const rawViewValue = (id, c) => {
      if (id === "influencer_name") return c.influencer_name || "";
      if (id === "live_date") return c.live_date || "";
      if (id === "category_services") return [c.category, c.services].filter(Boolean).join(" / ");
      if (id === "approval_status") return currentApproval(c) || "";
      if (AUDIENCE_COLUMNS.includes(id)) return audienceText(id, c);
      const metric = entries.find((x) => x.id === id && x.kind === "metric");
      if (metric) { const v = calculateFormula(c, metric.formula); return v === null ? "" : v; }
      return c[id] ?? "";
    };

    const safe = (activeView.name || "view").replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "") || "view";
    setExporting(true);
    try {
      await downloadWorkbook(`${safe}_campaigns_${new Date().toISOString().slice(0, 10)}.xlsx`, [
        campaignsSheet(filtered, columns, rawViewValue),
        postsSheet(filtered),
      ]);
      const posts = filtered.reduce((n, c) => n + (c.posts?.length ?? 0), 0);
      setToast(`Exported ${filtered.length} campaign${filtered.length === 1 ? "" : "s"} and ${posts} post${posts === 1 ? "" : "s"} from ${activeView.name}.`);
    } catch (error) {
      console.error("Excel export failed", error);
      setToast("The Excel file could not be created. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  /* ---------- render ---------- */
  return (
    <div className="view-configuration">
      <style>{styles}</style>

      {/* ── Toolbar: the "View" component ───────────────────────── */}
      <div className="vc-toolbar">
        <div className="vc-toolbar-left">
          <label htmlFor="vc-view-select">View</label>
          <select
            id="vc-view-select"
            value={activeViewId}
            onChange={(e) => setActiveViewId(e.target.value)}
          >
            {views.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </select>
        </div>
        <div className="vc-toolbar-actions">
          <button type="button" className="vc-primary" onClick={exportExcel} disabled={exporting}>{exporting ? "Exporting…" : "Export Excel"}</button>
        </div>
      </div>

      {/* ── Toast ──────────────────────────────────────────────── */}
      {toast && <div className="vc-toast">{toast}</div>}
    </div>
  );
}