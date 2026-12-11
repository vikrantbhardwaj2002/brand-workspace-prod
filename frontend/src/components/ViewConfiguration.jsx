import { useEffect, useRef, useState } from "react";
import { downloadWorkbook } from "../utils/excel";
import { campaignsSheet, postsSheet } from "../utils/campaignExport";

/* ------------------------------------------------------------------ *
 *  Column catalogue (fixed + optional)                               *
 * ------------------------------------------------------------------ */
const fixedColumnCatalog = [
  { id: "influencer_name",  label: "Influencer / profile", fixed: true },
  { id: "live_date",        label: "Live date",            fixed: true },
  { id: "category_services",label: "Category / service",   fixed: true },
];
const fixedColumnIds = fixedColumnCatalog.map((c) => c.id);

// ── Single field registry ───────────────────────────────────────────
// THE one place to add/rename a campaign field. Everything else is derived:
//   • baseColumnCatalog → columns a view can show
//   • formulaFieldMap   → fields custom-metric formulas accept (mark `numeric: true`)
//   • formulaFields     → the "Available fields" chips in the formula builder
const FIELDS = [
  { id: "poc", label: "POC" },
  { id: "views", label: "Views", numeric: true },
  { id: "total_engagement", label: "Engagement", numeric: true },
  { id: "approval_status", label: "Approval status" },
  { id: "platform", label: "Platforms" },
  { id: "posts_summary", label: "Posts" }, // "Instagram ×2 · YouTube"
  { id: "posts_count", label: "Posts count", numeric: true },
  { id: "posts_live", label: "Posts live", numeric: true },
  { id: "region", label: "Region" },
  { id: "city", label: "City" },
  { id: "content_type", label: "Content type" },
  { id: "follower_count", label: "Follower count" },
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
  { id: "gender", label: "Gender" },
  { id: "language", label: "Language" },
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
];

// Derived — do not edit these by hand; add fields in FIELDS above.
const baseColumnCatalog = FIELDS.map(({ id, label }) => ({ id, label }));
const numericFields = FIELDS.filter((f) => f.numeric).map((f) => f.id);
const formulaFields = ["spends", ...numericFields];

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

const metricEntries = (value) => {
  const entries = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (!isCustomMetricItem(item)) continue;
    const pairs = Object.entries(item);
    if (pairs.length !== 1) continue;
    const [name, formula] = pairs[0];
    if (typeof name === "string" && name.trim() && typeof formula === "string" && validateFormula(formula)) {
      entries.push({ id: "metric:" + name, label: name, formula, name });
    }
  }
  return entries;
};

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

// The status FIELD is the source of truth;
// approval_history is only the audit log (both are written together by addActivity).
const currentApproval = (c) => c?.approval_status || "";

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

/* ---- Modal shell ---- */
.view-configuration .vc-backdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(20,27,43,.48)}
.view-configuration .vc-dialog{width:min(680px,100%);max-height:92dvh;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:#fff;border:1px solid var(--line);border-radius:15px;box-shadow:0 24px 80px rgba(12,22,45,.25);color:#2b2640}
.view-configuration .vc-dialog *{box-sizing:border-box}
.view-configuration .vc-dialog-form{display:flex;flex:1;flex-direction:column;min-height:0;overflow:hidden}
.view-configuration .vc-dialog-head{flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 21px;border-bottom:1px solid var(--line)}
.view-configuration .vc-dialog-head h2{margin:0;font-size:16px;font-weight:750;color:#25213a;line-height:1.35}
.view-configuration .vc-dialog-head p{margin:5px 0 0;font-size:11px;color:var(--muted);line-height:1.5}
.view-configuration .vc-icon-btn{flex:0 0 auto;width:32px;height:32px;padding:0;display:flex;align-items:center;justify-content:center;font-size:20px;line-height:1;border-radius:8px;background:#f3f4f6;color:#4b5563;border:0;cursor:pointer}
.view-configuration .vc-icon-btn:hover{background:#e5e7eb}
.view-configuration .vc-dialog-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:18px 21px}
.view-configuration .vc-dialog-foot{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:14px 21px;border-top:1px solid var(--line);background:#fafbfc}
.view-configuration .vc-dialog-foot-note{font-size:10px;color:var(--muted)}
.view-configuration .vc-dialog-actions{display:flex;gap:10px;align-items:center}
.view-configuration .vc-form-section{margin:0 0 18px}
.view-configuration .vc-form-section>h3{margin:0 0 10px;font-size:12px;font-weight:700;color:#25213a}
.view-configuration .vc-field{display:flex;flex-direction:column;gap:6px}
.view-configuration .vc-field label{font-size:11px;font-weight:650;color:#4b5563}
.view-configuration .vc-field input,.view-configuration .vc-field select,.view-configuration .vc-field textarea{width:100%;padding:9px 11px;font:inherit;font-size:12px;color:#2b2640;background:#fff;border:1px solid var(--line);border-radius:8px}
.view-configuration .vc-field input:focus,.view-configuration .vc-field select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px rgba(112,72,232,.15)}

/* ---- Buttons ---- */
.view-configuration .vc-btn{border:0;border-radius:7px;padding:9px 13px;font:inherit;font-size:11px;font-weight:650;cursor:pointer}
.view-configuration .vc-btn:disabled{opacity:.45;cursor:not-allowed}
.view-configuration .vc-primary-btn{background:var(--accent);color:#fff}
.view-configuration .vc-primary-btn:hover{filter:brightness(.95)}
.view-configuration .vc-secondary-btn{background:#f3f4f6;color:#374151}
.view-configuration .vc-secondary-btn:hover{background:#e5e7eb}
.view-configuration .vc-quiet-btn{background:#fff;color:#4b5563;border:1px solid #d1d5db}
.view-configuration .vc-quiet-btn:hover{background:#f9fafb}

/* ---- Column dialog ---- */
.view-configuration .vc-column-tip{font-size:10px;color:var(--muted);margin:0 0 12px;line-height:1.5}
.view-configuration .vc-fixed-strip{display:flex;gap:8px;flex-wrap:wrap}
.view-configuration .vc-fixed-strip span{padding:8px 10px;border:1px solid #e3e0ee;background:#f7f5fc;color:#5f3dc4;border-radius:8px;font-size:10px;font-weight:700}
.view-configuration .vc-column-list{display:flex;flex-direction:column;gap:7px;margin-top:6px}
.view-configuration .vc-column-item{display:grid;grid-template-columns:24px minmax(0,1fr) auto;align-items:center;gap:9px;padding:9px 10px;border:1px solid var(--line);border-radius:9px;background:#fff}
.view-configuration .vc-column-item.dragging{opacity:.45;border-color:#8da2f2;background:#f5f7ff}
.view-configuration .vc-drag-handle{color:#9aa4b5;font-size:15px;cursor:grab;user-select:none;text-align:center}
.view-configuration .vc-column-check{display:flex;align-items:center;gap:9px;margin:0;font-size:11px;color:#3c465a}
.view-configuration .vc-column-check input{width:15px;height:15px;margin:0;accent-color:var(--accent)}
.view-configuration .vc-move-controls{display:flex;gap:4px}
.view-configuration .vc-move-controls button{min-width:28px;padding:5px 7px;background:#f0f2f7;color:#5d687b;border:0;border-radius:6px;cursor:pointer;font-size:11px}
.view-configuration .vc-move-controls button:disabled{opacity:.35;cursor:not-allowed}

/* ---- Custom metric builder ---- */
.view-configuration .vc-muted-inline{font-size:10px;color:var(--muted);font-weight:500}
.view-configuration .vc-metric-help{font-size:10px;color:var(--muted);line-height:1.5;margin:7px 0 13px}
.view-configuration .vc-custom-metric-editor{border:1px solid #e8e5f2;background:#fcfbff;border-radius:10px;padding:13px}
.view-configuration .vc-custom-metric-fields{display:grid;grid-template-columns:minmax(150px,.8fr) minmax(240px,1.8fr);gap:11px;align-items:end}
.view-configuration .vc-custom-metric-fields input{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.view-configuration .vc-custom-metric-fields #vc-metric-name{font-family:inherit}
.view-configuration .vc-available-fields{font-size:10px;line-height:1.8;color:#6e6880;margin-top:10px}
.view-configuration .vc-available-fields strong{color:#5b5470}
.view-configuration .vc-available-fields code{display:inline-block;background:#f1eefa;color:#5f3dc4;padding:2px 5px;border-radius:4px;margin:1px 2px;font-size:10px}
.view-configuration .vc-formula-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
.view-configuration .vc-formula-validation{font-size:10px;color:var(--muted);line-height:1.45}
.view-configuration .vc-formula-validation.valid{color:var(--green);font-weight:700}
.view-configuration .vc-formula-validation.invalid{color:var(--red);font-weight:700}
.view-configuration .vc-formula-preview{margin-top:10px;padding:9px 11px;border:1px dashed #e3e0ee;border-radius:8px;background:#faf9fe;color:#5b5470;font:11px ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
.view-configuration .vc-metric-add-row{display:flex;justify-content:flex-end;margin-top:10px}
.view-configuration .vc-pending-metric-list{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
.view-configuration .vc-metric-chip{display:inline-flex;align-items:center;gap:8px;padding:6px 9px;border:1px solid #e3e0ee;border-radius:8px;background:#f7f5fc;color:#5f3dc4;font-size:10px}
.view-configuration .vc-metric-chip button{padding:0 2px;background:transparent;color:#8a849c;font-size:14px;line-height:1;border:0;cursor:pointer}
.view-configuration .vc-metric-empty{font-size:10px;color:#8a849c}

/* ---- Toast ---- */
.view-configuration .vc-toast{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:60;background:#20283a;color:#fff;border-radius:9px;padding:11px 15px;font-size:11px;box-shadow:var(--shadow);max-width:calc(100vw - 24px);text-align:center}

@media(max-width:760px){
  .view-configuration .vc-custom-metric-fields{grid-template-columns:1fr}
  .view-configuration .vc-metric-add-row button{width:100%}
}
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

  // Edit view dialog
  const [editOpen, setEditOpen] = useState(false);
  const [columnDraft, setColumnDraft] = useState([]);
  const dragColumnRef = useRef(null);

  // New view dialog
  const [newOpen, setNewOpen] = useState(false);
  const [newViewName, setNewViewName] = useState("");
  const [pendingMetrics, setPendingMetrics] = useState([]);
  const [metricName, setMetricName] = useState("");
  const [metricFormula, setMetricFormula] = useState("");
  const [validatedMetric, setValidatedMetric] = useState(null);
  const [metricValidation, setMetricValidation] = useState({ message: "Enter a name and formula, then validate.", state: "neutral" });
  const [metricPreview, setMetricPreview] = useState("Preview will appear after validation.");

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
      // The dashboard draws with these views itself, and they are already saved: the persist and
      // broadcast effects below skip them (no second draw, no save of what was just loaded).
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

  /* ---------- persist on change ---------- */
  useEffect(() => {
    if (!initialized || views === published.current.views) return;
    // Single source of truth: persist only through the API (getViews/saveViews).
    window.__INFLUENCER_DASHBOARD_API__?.saveViews?.(views);
  }, [views, initialized]);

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

  /* ---------- body scroll lock ---------- */
  useEffect(() => {
    document.body.style.overflow = editOpen || newOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [editOpen, newOpen]);

  /* ---------- handlers exposed to other components ---------- */
  const activeView = views.find((v) => v.id === activeViewId) || views[0];

  const openEditView = () => {
    if (!activeView) return;
    const entries = getViewEntries(activeView);
    const order = entries.map((x) => x.id);
    const extraMetrics = entries.filter((x) => x.kind === "metric").map((m) => ({ id: m.id, label: m.label }));
    const catalog = [...baseColumnCatalog, ...extraMetrics];
    const rest = catalog.map((c) => c.id).filter((id) => !order.includes(id));
    setColumnDraft([...order, ...rest].map((id) => ({ id, visible: order.includes(id) })));
    setEditOpen(true);
  };

  const closeEditView = () => { setEditOpen(false); setColumnDraft([]); };

  const openNewView = () => {
    setNewViewName("");
    setMetricName("");
    setMetricFormula("");
    setPendingMetrics([]);
    setValidatedMetric(null);
    setMetricValidation({ message: "Enter a name and formula, then validate.", state: "neutral" });
    setMetricPreview("Preview will appear after validation.");
    setNewOpen(true);
  };

  const closeNewView = () => { setNewOpen(false); setPendingMetrics([]); setValidatedMetric(null); };

  /* ---------- stable refs for external "open" events ---------- */
  const openEditRef = useRef(openEditView);
  const openNewRef = useRef(openNewView);
  openEditRef.current = openEditView;
  openNewRef.current = openNewView;

  useEffect(() => {
    const onEdit = () => openEditRef.current?.();
    const onNew = () => openNewRef.current?.();
    window.addEventListener("brand-workspace:open-edit-view", onEdit);
    window.addEventListener("brand-workspace:open-new-view", onNew);
    return () => {
      window.removeEventListener("brand-workspace:open-edit-view", onEdit);
      window.removeEventListener("brand-workspace:open-new-view", onNew);
    };
  }, []);

  /* ---------- Escape key ---------- */
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (newOpen) return closeNewView();
      if (editOpen) return closeEditView();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [newOpen, editOpen]);

  /* ---------- edit-view helpers ---------- */
  const moveColumn = (id, direction) => {
    setColumnDraft((prev) => {
      const idx = prev.findIndex((x) => x.id === id);
      if (idx < 0) return prev;
      const target = direction === "up" ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleDrop = (dropId) => {
    const fromId = dragColumnRef.current;
    dragColumnRef.current = null;
    if (!fromId) return;
    setColumnDraft((prev) => {
      const from = prev.findIndex((x) => x.id === fromId);
      const to = prev.findIndex((x) => x.id === dropId);
      if (from < 0 || to < 0 || from === to) return prev;
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const saveColumns = () => {
    if (!activeView) return;
    const defaultValue = (views.find(hasDefaultFlag) || views[0])?.value || [];
    const availableMetrics = metricEntries([...(activeView.value || []), ...defaultValue]);
    const catalogMap = new Map([
      ...baseColumnCatalog.map((c) => [c.id, c]),
      ...availableMetrics.map((m) => [m.id, m]),
    ]);
    const value = [];
    for (const item of columnDraft) {
      if (!item.visible || !catalogMap.has(item.id)) continue;
      if (item.id.startsWith("metric:")) {
        const metric = catalogMap.get(item.id);
        value.push({ [metric.name]: metric.formula });
      } else {
        value.push(item.id);
      }
    }
    setViews((prev) => prev.map((v) => (v.id === activeView.id ? { ...v, value: sanitizeViewValue(value) } : v)));
    closeEditView();
    setToast("View configuration saved.");
  };

  const resetColumns = () => {
    const defaultValue = (views.find(hasDefaultFlag) || views[0])?.value || [];
    const defaultOptional = defaultValue.map((i) => (typeof i === "string" ? i : { ...i }));
    const catalog = [...baseColumnCatalog, ...metricEntries(defaultOptional).map((m) => ({ id: m.id, label: m.label }))];
    const ids = defaultOptional.map((i) => (typeof i === "string" ? i : "metric:" + Object.keys(i)[0]));
    const rest = catalog.map((c) => c.id).filter((id) => !ids.includes(id));
    setColumnDraft([...ids, ...rest].map((id) => ({ id, visible: ids.includes(id) })));
  };

  /* ---------- custom metric helpers ---------- */
  const invalidateMetric = () => {
    setValidatedMetric(null);
    setMetricValidation({ message: "Formula changed. Validate it again to enable saving.", state: "neutral" });
    setMetricPreview("Preview will appear after validation.");
  };

  const validateMetric = () => {
    const name = metricName.trim();
    const formula = metricFormula.trim();
    setValidatedMetric(null);
    setMetricPreview("");
    if (!name) { setMetricValidation({ message: "Enter a metric name.", state: "invalid" }); return; }
    if (!/^[A-Za-z][A-Za-z0-9 _-]{0,29}$/.test(name)) {
      setMetricValidation({ message: "Use a name starting with a letter; letters, numbers, spaces, _ and - are allowed.", state: "invalid" });
      return;
    }
    if (!formula) { setMetricValidation({ message: "Enter a formula.", state: "invalid" }); return; }
    const existingNames = getViewEntries(activeView)
      .filter((x) => x.kind === "metric")
      .map((x) => x.name.toLowerCase());
    const allNames = [...existingNames, ...pendingMetrics.map((m) => m.name.toLowerCase())];
    if (allNames.includes(name.toLowerCase())) {
      setMetricValidation({ message: "A metric with this name already exists in this view.", state: "invalid" });
      return;
    }
    if (!validateFormula(formula)) {
      setMetricValidation({ message: "Invalid formula. Use only approved fields, numbers, +, -, *, / and parentheses ().", state: "invalid" });
      return;
    }
    const campaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns || [];
    let preview = null;
    for (const campaign of campaigns) {
      const result = calculateFormula(campaign, formula);
      if (result !== null && Number.isFinite(result)) { preview = result; break; }
    }
    setValidatedMetric({ name, formula });
    setMetricValidation({ message: "Formula is valid. You can now add this metric to the view.", state: "valid" });
    setMetricPreview(
      preview === null
        ? "Formula is valid · no non-zero result available"
        : "Formula preview: " + formatMetric(preview, name) + " (preview)"
    );
  };

  const addMetric = () => {
    if (!validatedMetric) { setToast("Validate the formula successfully before adding the metric."); return; }
    if (metricName.trim() !== validatedMetric.name || metricFormula.trim() !== validatedMetric.formula) {
      invalidateMetric();
      setToast("The metric changed. Validate it again before adding.");
      return;
    }
    if (!validateFormula(validatedMetric.formula)) {
      invalidateMetric();
      setMetricValidation({ message: "Invalid formula. Please correct it and validate again.", state: "invalid" });
      return;
    }
    setPendingMetrics((prev) => [...prev, { key: validatedMetric.name, name: validatedMetric.name, formula: validatedMetric.formula }]);
    setMetricName("");
    setMetricFormula("");
    setValidatedMetric(null);
    setMetricValidation({ message: "Metric added to this view. You can create another metric.", state: "valid" });
    setMetricPreview("Preview will appear after validation.");
  };

  const createView = (e) => {
    e.preventDefault();
    const name = newViewName.trim();
    if (!name) return;
    if (views.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
      setToast("A view with that name already exists.");
      return;
    }
    const baseValue = sanitizeViewValue(activeView?.value || []);
    const value = [...baseValue, ...pendingMetrics.map((m) => ({ [m.name]: m.formula }))];
    const view = { id: "custom-" + Date.now(), name, isDefault: false, value: sanitizeViewValue(value) };
    setViews((prev) => [...prev, view]);
    setActiveViewId(view.id);
    closeNewView();
    setToast("New view created. Its fixed columns are included automatically.");
  };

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
  // Formula-builder chips = exactly the fields formulas accept (derived from FIELDS).
  const availableFields = formulaFields;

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
          <button type="button" onClick={openEditView}>Edit view</button>
          <button type="button" onClick={openNewView}>New view</button>
          <button type="button" className="vc-primary" onClick={exportExcel} disabled={exporting}>{exporting ? "Exporting…" : "Export Excel"}</button>
        </div>
      </div>

      {/* ── Edit view dialog ────────────────────────────────────── */}
      {editOpen && (
        <div className="vc-backdrop" role="presentation">
          <section
            aria-labelledby="vc-edit-title"
            aria-modal="true"
            className="vc-dialog"
            role="dialog"
            onClick={(e) => { if (e.target === e.currentTarget) closeEditView(); }}
          >
            <div className="vc-dialog-head">
              <div>
                <h2 id="vc-edit-title">Edit view columns</h2>
                <p>Configure columns for {activeView?.name || "this view"}.</p>
              </div>
              <button type="button" className="vc-icon-btn" aria-label="Close dialog" onClick={closeEditView}>×</button>
            </div>

            <div className="vc-dialog-body">
              <p className="vc-column-tip">Fixed columns · shown in every view.</p>
              <div className="vc-fixed-strip">
                <span>01 · Influencer / Profile</span>
                <span>02 · Live Date</span>
                <span>03 · Category / Service</span>
              </div>
              <p className="vc-column-tip" style={{ marginTop: 14 }}>Reorder additional columns below.</p>

              <div className="vc-column-list">
                {columnDraft.map((item, index) => {
                  const meta =
                    baseColumnCatalog.find((c) => c.id === item.id) ||
                    getViewEntries(activeView).find((x) => x.id === item.id);
                  const label = meta?.label || item.id.replace(/^metric:/, "");
                  return (
                    <div
                      key={item.id}
                      className="vc-column-item"
                      draggable
                      onDragStart={(e) => {
                        dragColumnRef.current = item.id;
                        e.currentTarget.classList.add("dragging");
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={(e) => { e.currentTarget.classList.remove("dragging"); dragColumnRef.current = null; }}
                      onDragOver={(e) => { if (dragColumnRef.current) e.preventDefault(); }}
                      onDrop={(e) => { e.preventDefault(); handleDrop(item.id); }}
                    >
                      <span className="vc-drag-handle" aria-hidden="true" title="Drag to reorder">⠿</span>
                      <label className="vc-column-check">
                        <input
                          type="checkbox"
                          checked={item.visible}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setColumnDraft((prev) => prev.map((x) => (x.id === item.id ? { ...x, visible: checked } : x)));
                          }}
                        />
                        <span>{label}</span>
                      </label>
                      <div className="vc-move-controls">
                        <button type="button" disabled={index === 0} onClick={() => moveColumn(item.id, "up")} aria-label={`Move ${label} up`}>↑</button>
                        <button type="button" disabled={index === columnDraft.length - 1} onClick={() => moveColumn(item.id, "down")} aria-label={`Move ${label} down`}>↓</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="vc-dialog-foot">
              <button type="button" className="vc-btn vc-quiet-btn" onClick={resetColumns}>Reset to default</button>
              <div className="vc-dialog-actions">
                <button type="button" className="vc-btn vc-secondary-btn" onClick={closeEditView}>Cancel</button>
                <button type="button" className="vc-btn vc-primary-btn" onClick={saveColumns}>Save view</button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ── New view dialog ─────────────────────────────────────── */}
      {newOpen && (
        <div className="vc-backdrop" role="presentation">
          <section
            aria-labelledby="vc-new-title"
            aria-modal="true"
            className="vc-dialog"
            role="dialog"
            style={{ width: "min(680px, 100%)", height: "min(82dvh, 760px)", maxHeight: "90dvh" }}
            onClick={(e) => { if (e.target === e.currentTarget) closeNewView(); }}
          >
            <div className="vc-dialog-head">
              <div>
                <h2 id="vc-new-title">Create a new view</h2>
                <p>Configure columns and custom metrics for this view.</p>
              </div>
              <button type="button" className="vc-icon-btn" aria-label="Close dialog" onClick={closeNewView}>×</button>
            </div>

            <form className="vc-dialog-form" onSubmit={createView}>
              <div className="vc-dialog-body">
                <div className="vc-field">
                  <label htmlFor="vc-new-view-name">View name</label>
                  <input
                    id="vc-new-view-name"
                    maxLength={36}
                    placeholder="e.g. Campaign efficiency"
                    required
                    value={newViewName}
                    onChange={(e) => setNewViewName(e.target.value)}
                  />
                </div>

                <section className="vc-form-section" style={{ marginTop: 18 }}>
                  <h3>Custom metrics <span className="vc-muted-inline">(optional)</span></h3>
                  <p className="vc-metric-help">Create calculated metrics from campaign data.</p>

                  <div className="vc-custom-metric-editor">
                    <div className="vc-custom-metric-fields">
                      <div className="vc-field">
                        <label htmlFor="vc-metric-name">Metric name</label>
                        <input
                          autoComplete="off"
                          id="vc-metric-name"
                          maxLength={30}
                          placeholder="e.g. CPV"
                          value={metricName}
                          onChange={(e) => { setMetricName(e.target.value); invalidateMetric(); }}
                        />
                      </div>
                      <div className="vc-field">
                        <label htmlFor="vc-metric-formula">Formula</label>
                        <input
                          autoComplete="off"
                          id="vc-metric-formula"
                          placeholder="e.g. (spends / views) * 1000"
                          spellCheck="false"
                          type="text"
                          value={metricFormula}
                          onChange={(e) => { setMetricFormula(e.target.value); invalidateMetric(); }}
                        />
                      </div>
                    </div>

                    <div className="vc-available-fields">
                      <strong>Available fields:</strong>{" "}
                      {availableFields.map((f) => <code key={f}>{f}</code>)}
                    </div>

                    <div className="vc-formula-row">
                      <button type="button" className="vc-btn vc-quiet-btn" onClick={validateMetric}>✓ Validate Formula</button>
                      <span
                        aria-live="polite"
                        className={
                          "vc-formula-validation" +
                          (metricValidation.state === "valid" ? " valid" : metricValidation.state === "invalid" ? " invalid" : "")
                        }
                        role="status"
                      >
                        {metricValidation.message}
                      </span>
                    </div>

                    <div className="vc-formula-preview">{metricPreview}</div>

                    <div className="vc-metric-add-row">
                      <button type="button" className="vc-btn vc-primary-btn" disabled={!validatedMetric} onClick={addMetric}>+ Add metric</button>
                    </div>
                  </div>

                  <div className="vc-pending-metric-list">
                    {pendingMetrics.length === 0 ? (
                      <span className="vc-metric-empty">No custom metrics added.</span>
                    ) : (
                      pendingMetrics.map((m) => (
                        <span key={m.key} className="vc-metric-chip">
                          {m.name} <span style={{ color: "#8a849c" }}>{m.formula}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${m.name}`}
                            onClick={() => setPendingMetrics((prev) => prev.filter((x) => x.key !== m.key))}
                          >×</button>
                        </span>
                      ))
                    )}
                  </div>
                </section>
              </div>

              <div className="vc-dialog-foot">
                <span className="vc-dialog-foot-note">
                  Custom metrics are saved as objects in this view's JSON array.
                </span>
                <div className="vc-dialog-actions">
                  <button type="button" className="vc-btn vc-secondary-btn" onClick={closeNewView}>Cancel</button>
                  <button type="submit" className="vc-btn vc-primary-btn">Create view</button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* ── Toast ──────────────────────────────────────────────── */}
      {toast && <div className="vc-toast">{toast}</div>}
    </div>
  );
}