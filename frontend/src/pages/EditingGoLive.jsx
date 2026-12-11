
import { dateParts } from "../utils/dateParts";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getEditingGoLiveCampaigns,
  getCurrentUser,
  addAdVideoActivity,
  updateAdVideoAds,
} from "../utils/api";
import EditorStatusActivityDialog from "../components/EditorStatusActivityDialog";
import Pagination, { usePagination, useVisibleRows } from "../components/Pagination";
import { SortableTh, useTableSort } from "../components/SortableHeader";
import { EDITOR_STATUS, PERF_STATUS, STATUS_DIALOG_CONFIG, adRightsExpiry, daysUntil, isReadyToGoLive, lockedLabel, shownStatus, statusOptions } from "../utils/workflows";
import { downloadCsv } from "../utils/csv";
import { SearchableMultiSelect } from "../components/SearchableFilter";

const MONTHS = [
  ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
  ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
  ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];

const DIALOG_CONFIG = STATUS_DIALOG_CONFIG;

// Status filter options come from the workflow rules; perf also lists its "Waiting for editing" / "Not applicable" labels.
const EDITOR_STATUS_OPTIONS = statusOptions("editor");
const PERF_STATUS_OPTIONS = statusOptions("perf");

// Ad Rights filter: by the Ad Rights Expiry Date (live date + ad rights days), as the table cell shows it.
// The expiry date itself counts as "Expiring" (Expires today); "Expired" starts the day after.
const AD_RIGHTS_OPTIONS = [
  ["expired", "Expired"], ["expiring", "Expiring in 7 days"], ["active", "Active"], ["none", "No expiry date"],
];
function adRightsState(video) {
  const date = adRightsExpiry(video);
  if (!date) return "none";
  const left = daysUntil(date);
  return left < 0 ? "expired" : left < 7 ? "expiring" : "active";
}

const campaignId = (campaign, index) =>
  String(campaign.id ?? index);

const displayDate = (value) => {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

// CSV columns, in the table's order: [header, value]. Perf cells hold what the table shows.
const CSV_COLUMNS = [
  ["Campaign ID", (v) => v.campaign_id],
  ["Influencer Name", (v) => v.influencer_name],
  ["Ad Video", (v) => `Ad Video ${v.video_no}`],
  ["Note", (v) => v.note],
  ["Editor Assigned To", (v) => v.editor_assigned_to || "Unassigned"],
  ["Editor Assigned Date", (v) => v.editor_assigned_date],
  ["Category", (v) => v.category],
  ["Content Type", (v) => v.content_type],
  ["Editor Status", (v) => v.editor_status],
  ["Editor Output", (v) => v.editor_output_url],
  ["Perf Team Status", (v) => lockedLabel(v, "perf") || v.perf_team_status],
  ["Ads Name", (v) => v.ads_name],
  ["Ads Code", (v) => v.ads_code],
  ["Per Live Date", (v) => (lockedLabel(v, "perf") ? "" : v.per_live_date)],
  ["Ad Rights Days", (v) => v.ad_rights_days],
  ["Ad Rights Expiry Date", (v) => adRightsExpiry(v)],
];

const exportCsv = (rows) => downloadCsv(
  `editing-go-live_${new Date().toISOString().slice(0, 10)}.csv`,
  CSV_COLUMNS.map(([label]) => label),
  rows.map((row) => CSV_COLUMNS.map(([, valueOf]) => valueOf(row))),
);

const CURRENT_YEAR = String(new Date().getFullYear());
const yearOf = (campaign) => dateParts(campaign.date).year;
const monthOf = (campaign) => dateParts(campaign.date).month;

// ── Filters in the link ─────────────────────────────────────────────────────
// e.g. /editing-go-live?adRights=expired&perfStatus=Live&year=all — several values comma separated.
// A filter missing from the link keeps its default (year missing = this year; year=all = all years).
// Values the page does not know are dropped, so a mistyped link never breaks the page.
const optionValue = (o) => (Array.isArray(o) ? o[0] : o && typeof o === "object" ? o.value : o);
const MONTH_VALUES = MONTHS.map(optionValue);
const AD_RIGHTS_VALUES = AD_RIGHTS_OPTIONS.map(optionValue);
const EDITOR_STATUS_VALUES = EDITOR_STATUS_OPTIONS.map(optionValue);
const PERF_STATUS_VALUES = PERF_STATUS_OPTIONS.map(optionValue);

function readUrlFilters() {
  const params = new URLSearchParams(window.location.search);
  const list = (key) => [...new Set(String(params.get(key) ?? "").split(",").map((v) => v.trim()).filter(Boolean))];
  // Known values only, matched without caring about capitals ("live" → "Live").
  const known = (key, allowed) => [...new Set(list(key)
    .map((v) => allowed.find((a) => String(a).toLowerCase() === v.toLowerCase()))
    .filter((v) => v !== undefined))];

  const yearRaw = String(params.get("year") ?? "").trim().toLowerCase();
  let years = [CURRENT_YEAR];
  if (yearRaw === "all") years = [];
  else if (yearRaw) {
    const valid = list("year").filter((v) => /^\d{4}$/.test(v));
    if (valid.length) years = valid;
  }

  return {
    category: list("category"),
    editor: list("editor"),
    editorStatus: known("editorStatus", EDITOR_STATUS_VALUES),
    perfStatus: known("perfStatus", PERF_STATUS_VALUES),
    adRights: known("adRights", AD_RIGHTS_VALUES),
    month: [...new Set(known("month", MONTH_VALUES.concat(MONTH_VALUES.map((m) => String(Number(m)))))
      .map((m) => m.padStart(2, "0")))],
    year: years,
    name: String(params.get("name") ?? "").trim(),
  };
}

// Writes the filters into the link (only those not at their default), without adding a Back step.
function writeUrlFilters(filters) {
  const parts = [];
  const add = (key, values) => {
    if (values.length) parts.push(`${key}=${values.map((v) => encodeURIComponent(v)).join(",")}`);
  };
  add("category", filters.category);
  add("editor", filters.editor);
  add("editorStatus", filters.editorStatus);
  add("perfStatus", filters.perfStatus);
  add("adRights", filters.adRights);
  add("month", filters.month);
  if (filters.year.join() !== CURRENT_YEAR) parts.push(`year=${filters.year.length ? filters.year.join(",") : "all"}`);
  if (filters.name.trim()) parts.push(`name=${encodeURIComponent(filters.name.trim())}`);

  const url = window.location.pathname + (parts.length ? `?${parts.join("&")}` : "") + window.location.hash;
  if (url !== window.location.pathname + window.location.search + window.location.hash) {
    window.history.replaceState(window.history.state, "", url);
  }
}

// One row = one ad video (with its campaign's date, category, content type and ad rights).
function ensureHistories(campaign) {
  const editorHistory = Array.isArray(campaign.editor_status_history)
    ? campaign.editor_status_history
    : [{
        user: campaign.created_by || "System import",
        comment: "",
        status: campaign.editor_status || EDITOR_STATUS.PENDING,
        created_at: campaign.editor_assigned_date
          ? `${campaign.editor_assigned_date}T09:00:00+05:30`
          : (campaign.created_at || new Date().toISOString()),
      }];

  // Perf has no history until editor status is Closed — never invent a "Pending" row here.
  const perfHistory = Array.isArray(campaign.perf_team_history)
    ? campaign.perf_team_history
    : [];

  return {
    ...campaign,
    editor_status_history: editorHistory,
    perf_team_history: perfHistory,
  };
}

function statusBadgeClass(status) {
  switch (String(status ?? "").toLowerCase()) {
    case "live":
    case "closed":
    case "approved":
    case "verified":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";

    case "wip":
    case "tracking":
      return "bg-sky-50 text-sky-700 ring-sky-200";

    case "pending":
    case "pending data":
      return "bg-amber-50 text-amber-700 ring-amber-200";

    case "sent for approval":
      return "bg-violet-50 text-violet-700 ring-violet-200";

    case "editor changed":
      return "bg-indigo-50 text-indigo-700 ring-indigo-200";

    case "changes requested":
      return "bg-orange-50 text-orange-700 ring-orange-200";

    case "rejected":
      return "bg-rose-50 text-rose-700 ring-rose-200";

    case "dropped":
      return "bg-slate-100 text-slate-600 ring-slate-200";

    default:
      return "bg-slate-100 text-slate-500 ring-slate-200";
  }
}

// Expiry date, with red "Expired" after it and amber "X days left" in its last 7 days (the expiry date included).
function AdRightsExpiry({ date }) {
  if (!date) return "—";
  const left = daysUntil(date);
  return (
    <>
      {displayDate(date)}
      {left < 7 && (
        <div className={`mt-0.5 text-[9px] font-bold ${left < 0 ? "text-rose-600" : "text-amber-600"}`}>
          {left < 0 ? "Expired" : left === 0 ? "Expires today" : `${left} day${left === 1 ? "" : "s"} left`}
        </div>
      )}
    </>
  );
}

export default function EditingGoLive() {
  const [campaigns, setCampaigns] = useState([]);

  // Starting filters come from the link (defaults for anything it leaves out).
  const [fromUrl] = useState(readUrlFilters);
  const [categoryFilters, setCategoryFilters] = useState(fromUrl.category);
  const [monthFilters, setMonthFilters] = useState(fromUrl.month);
  const [yearFilters, setYearFilters] = useState(fromUrl.year); // default: this year, all months
  const [nameFilter, setNameFilter] = useState(fromUrl.name);

  // NEW: Editor Assigned To filter
  const [editorFilters, setEditorFilters] = useState(fromUrl.editor);
  const [editorStatusFilters, setEditorStatusFilters] = useState(fromUrl.editorStatus);
  const [perfStatusFilters, setPerfStatusFilters] = useState(fromUrl.perfStatus);
  const [adRightsFilters, setAdRightsFilters] = useState(fromUrl.adRights);

  // Keep the link in step with the filters, so it can be copied and shared at any time.
  // 300 ms after the last change, so typing a name does not rewrite the URL on every key
  // (browsers limit how often a page may do that).
  useEffect(() => {
    const timer = setTimeout(() => writeUrlFilters({
      category: categoryFilters, editor: editorFilters, editorStatus: editorStatusFilters,
      perfStatus: perfStatusFilters, adRights: adRightsFilters, month: monthFilters,
      year: yearFilters, name: nameFilter,
    }), 300);
    return () => clearTimeout(timer);
  }, [categoryFilters, editorFilters, editorStatusFilters, perfStatusFilters, adRightsFilters, monthFilters, yearFilters, nameFilter]);


  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  const [statusDialog, setStatusDialog] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);

  // Month / Year are filtered on the server: changing them loads that period again.
  // Every other filter runs in the browser on the loaded rows.
  const latestLoad = useRef(0);
  const loadCampaigns = useCallback(async () => {
    const requestId = ++latestLoad.current;
    setLoading(true);
    setError("");

    try {
      const [rows, me] = await Promise.all([
        getEditingGoLiveCampaigns({ years: yearFilters, months: monthFilters }),
        getCurrentUser(),
      ]);
      if (requestId !== latestLoad.current) return; // an older period answered late

      setCampaigns(rows.map(ensureHistories));
      setCurrentUser(me);
    } catch (loadError) {
      if (requestId !== latestLoad.current) return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Campaign records could not be loaded."
      );
    } finally {
      if (requestId === latestLoad.current) setLoading(false);
    }
  }, [yearFilters, monthFilters]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns]);

  const categoryOptions = useMemo(
    () =>
      [...new Set(campaigns.map((c) => c.category).filter(Boolean))]
        .sort((a, b) => String(a).localeCompare(String(b))),
    [campaigns]
  );

  // Last 5 years (+ any picked): the loaded rows only hold the picked period, so they cannot list the years.
  const yearOptions = useMemo(
    () =>
      [...new Set([...Array.from({ length: 5 }, (_, i) => String(Number(CURRENT_YEAR) - i)), ...yearFilters])]
        .sort((a, b) => b.localeCompare(a)),
    [yearFilters]
  );

  // NEW: Automatically get unique editor names
  const editorOptions = useMemo(
    () =>
      [...new Set(
        campaigns
          .map((c) => c.editor_assigned_to)
          .filter((editor) => editor && String(editor).trim())
      )].sort((a, b) =>
        String(a).localeCompare(String(b))
      ),
    [campaigns]
  );

  const filteredCampaigns = useMemo(() => {
    const term = nameFilter.trim().toLowerCase();

    return campaigns
      .map((campaign, index) => ({
        campaign,
        id: campaignId(campaign, index),
        index,
      }))
      .filter(({ campaign }) => {
        if (categoryFilters.length && !categoryFilters.includes(campaign.category))
          return false;

        if (yearFilters.length && !yearFilters.includes(yearOf(campaign)))
          return false;

        if (monthFilters.length && !monthFilters.includes(monthOf(campaign)))
          return false;

        if (
          term &&
          !String(campaign.influencer_name ?? "")
            .toLowerCase()
            .includes(term)
        )
          return false;

        // NEW: Filter by assigned editor
        if (
          editorFilters.length &&
          !editorFilters.includes(campaign.editor_assigned_to)
        )
          return false;

        if (editorStatusFilters.length && !editorStatusFilters.includes(shownStatus(campaign, "editor")))
          return false;

        // "Pending" lists only what perf can put live now: videos of a dropped campaign are left out.
        if (
          perfStatusFilters.length &&
          !perfStatusFilters.some((status) =>
            status === PERF_STATUS.PENDING ? isReadyToGoLive(campaign) : shownStatus(campaign, "perf") === status)
        )
          return false;

        if (adRightsFilters.length && !adRightsFilters.includes(adRightsState(campaign)))
          return false;

        return true;
      });
  }, [
    campaigns,
    categoryFilters,
    monthFilters,
    yearFilters,
    nameFilter,
    editorFilters,
    editorStatusFilters,
    perfStatusFilters,
    adRightsFilters,
  ]);

  const kpis = useMemo(() => {
    let completed = 0;
    let pending = 0;

    for (const { campaign } of filteredCampaigns) {
      const status = campaign.editor_status;

      if (status === EDITOR_STATUS.CLOSED) completed += 1;

      if (isReadyToGoLive(campaign))
        pending += 1;
    }

    return { completed, pending };
  }, [filteredCampaigns]);

  // 10 rows a page (client side); back to page 1 when the filters change.
  // Click a column name to sort; sorted before paging. Perf columns sort by what the cell shows.
  const { sort, toggle, sortedRows } = useTableSort(filteredCampaigns, ({ campaign }, key) => {
    const perfLocked = lockedLabel(campaign, "perf");
    if (key === "perf_team_status") return perfLocked || campaign.perf_team_status;
    if (key === "per_live_date") return perfLocked ? "" : campaign.per_live_date;
    if (key === "ad_rights_expiry") return adRightsExpiry(campaign);
    if (key === "campaign_id" || key === "video_no" || key === "ad_rights_days") return campaign[key] === "" || campaign[key] == null ? null : Number(campaign[key]);
    return campaign[key];
  });
  const pager = usePagination(sortedRows, (entry) => entry.id);
  const scroll = useVisibleRows([pager.pageRows, loading]); // 5 rows in view, the other 5 scroll

  // NEW: Include editor filter in active filter check
  const hasActiveFilters = Boolean(
    categoryFilters.length ||
    monthFilters.length ||
    yearFilters.join() !== CURRENT_YEAR || // this year is the default, not an extra filter
    nameFilter.trim() ||
    editorFilters.length ||
    editorStatusFilters.length ||
    perfStatusFilters.length ||
    adRightsFilters.length
  );

  const dialogCampaign = useMemo(
    () =>
      statusDialog
        ? campaigns.find(
            (campaign, index) =>
              campaignId(campaign, index) === statusDialog.id
          ) || null
        : null,
    [campaigns, statusDialog]
  );

  function resetFilters() {
    setCategoryFilters([]);
    setMonthFilters([]);
    setYearFilters([CURRENT_YEAR]);
    setNameFilter("");

    // NEW: Reset editor filter
    setEditorFilters([]);
    setEditorStatusFilters([]);
    setPerfStatusFilters([]);
    setAdRightsFilters([]);
  }

  // Perf "Pending" opens every period, so a ready video of an earlier year is not missed.
  // Only when "Pending" is newly ticked: changing the other statuses leaves the period alone.
  function choosePerfStatuses(statuses) {
    setPerfStatusFilters(statuses);
    if (perfStatusFilters.includes(PERF_STATUS.PENDING) || !statuses.includes(PERF_STATUS.PENDING)) return;
    setMonthFilters([]);
    setYearFilters([]);
  }

  // The dialog sends one new step: { status, comment, ...extras }.
  async function addStatusActivity(activity) {
    if (!statusDialog) return;

    const index = campaigns.findIndex(
      (c, i) => campaignId(c, i) === statusDialog.id
    );

    if (index < 0) return;

    const campaign = campaigns[index];

    // Update the table only after the API succeeds. On failure the error is thrown back
    // to the dialog, which shows a red toast and keeps what the user entered.
    const saved = await addAdVideoActivity(campaign.id, statusDialog.type, activity);
    setCampaigns((current) =>
      current.map((c, i) => (i === index ? ensureHistories({ ...c, ...saved }) : c))
    );
  }

  // Ads Name / Ads Code from the perf dialog: saved on their own, the perf status stays the same.
  async function saveAds(ads) {
    if (!statusDialog) return;
    const index = campaigns.findIndex((c, i) => campaignId(c, i) === statusDialog.id);
    if (index < 0) return;
    const saved = await updateAdVideoAds(campaigns[index].id, ads);
    setCampaigns((current) =>
      current.map((c, i) => (i === index ? ensureHistories({ ...c, ...saved }) : c))
    );
  }

  const selectClass =
    "h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1400px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-5 md:pb-8">

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">
            Campaign analytics
          </div>

          <h1 className="mb-1 mt-1 text-[17px] font-bold tracking-[-0.3px] text-ink-800 md:text-[19px]">
            Editing &amp; Go-Live
          </h1>

          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">
            Track editing progress and go-live readiness of every ad video.
          </p>
        </div>

        <span className="rounded-full border border-brand-100 bg-brand-50 px-[11px] py-2 text-[10px] font-bold tracking-wide text-brand-700">
          EDITING &amp; GO-LIVE
        </span>
      </div>

      {error && (
        <div
          className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700"
          role="alert"
        >
          {error}
        </div>
      )}

      {/* Filters */}
      <section className="mb-4 overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div className="text-[13px] font-bold text-slate-700">
            Filters
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500">
              {filteredCampaigns.length} record{filteredCampaigns.length === 1 ? "" : "s"}
            </span>

            {hasActiveFilters && (
              <button
                type="button"
                className="h-[30px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                onClick={resetFilters}
              >
                Reset
              </button>
            )}

            {/* Every filtered row (all pages), in the order the table is sorted. */}
            <button
              type="button"
              className="h-[30px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              disabled={loading || sortedRows.length === 0}
              onClick={() => exportCsv(sortedRows.map(({ campaign }) => campaign))}
            >
              ↓ Export CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 p-4 sm:px-5 lg:grid-cols-4">

          <SearchableMultiSelect label="Category" selected={categoryFilters} onChange={setCategoryFilters} allLabel="All categories"
            options={categoryOptions} triggerClass={selectClass} />

          <SearchableMultiSelect label="Editor Assigned To" selected={editorFilters} onChange={setEditorFilters} allLabel="All Editors"
            options={editorOptions} triggerClass={selectClass} />

          <SearchableMultiSelect label="Editor Status" selected={editorStatusFilters} onChange={setEditorStatusFilters} allLabel="All editor statuses"
            options={EDITOR_STATUS_OPTIONS} triggerClass={selectClass} />

          <SearchableMultiSelect label="Perf Status" selected={perfStatusFilters} onChange={choosePerfStatuses} allLabel="All perf statuses"
            options={PERF_STATUS_OPTIONS} triggerClass={selectClass} />

          <SearchableMultiSelect label="Ad Rights" selected={adRightsFilters} onChange={setAdRightsFilters} allLabel="All ad rights"
            options={AD_RIGHTS_OPTIONS} triggerClass={selectClass} />

          <SearchableMultiSelect label="Month" selected={monthFilters} onChange={setMonthFilters} allLabel="All months"
            options={MONTHS} triggerClass={selectClass} />

          <SearchableMultiSelect label="Year" selected={yearFilters} onChange={setYearFilters} allLabel="All years"
            options={yearOptions} triggerClass={selectClass} />

          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold text-slate-600">
              Influencer Name
            </span>

            <input
              className={selectClass}
              type="search"
              value={nameFilter}
              onChange={(e) => setNameFilter(e.target.value)}
              placeholder="Search influencer…"
              aria-label="Filter by influencer name"
            />
          </label>

        </div>
      </section>

      {/* KPIs */}
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2">

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_4px_18px_rgba(37,33,58,0.035)] sm:p-5">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-slate-500">
              Completed editing
            </span>
          </div>

          <div className="mt-2 text-[24px] font-extrabold leading-none text-slate-800 tabular-nums">
            {loading ? "—" : kpis.completed}
          </div>

          <div className="mt-1.5 text-[10px] text-slate-400">
            Ad videos with editor status “Closed”
          </div>
        </div>

        <div className="rounded-[14px] border border-slate-200 bg-white p-4 shadow-[0_4px_18px_rgba(37,33,58,0.035)] sm:p-5">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-slate-500">
              Pending to go live
            </span>
          </div>

          <div className="mt-2 text-[24px] font-extrabold leading-none text-slate-800 tabular-nums">
            {loading ? "—" : kpis.pending}
          </div>

          <div className="mt-1.5 text-[10px] text-slate-400">
            Editing closed, perf status “Pending”, campaign not dropped
          </div>
        </div>

      </div>

      {/* Campaign Table */}
      <section className="overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)]">

        {loading ? (
          <div className="px-5 py-6 text-center text-[11px] text-slate-500">
            Loading ad videos…
          </div>
        ) : (
          <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto">
            <table className="w-max min-w-full border-collapse whitespace-nowrap text-center text-[11px] [&_thead_th]:whitespace-normal [&_thead_th]:align-middle [&_thead_th]:break-normal [&_thead_th]:min-w-[96px] [&_thead_th]:leading-[1.35]">
              <thead>
                <tr className="bg-[#efebfa] text-[9.5px] font-semibold uppercase tracking-[0.04em] text-[#374151] [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-[#efebfa]">
                  <SortableTh sortKey="campaign_id" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Campaign ID</SortableTh>
                  <SortableTh sortKey="influencer_name" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Influencer Name</SortableTh>
                  <SortableTh sortKey="video_no" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Ad Video</SortableTh>
                  <SortableTh sortKey="note" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Note</SortableTh>
                  <SortableTh sortKey="editor_assigned_to" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Editor Assigned To</SortableTh>
                  <SortableTh sortKey="editor_assigned_date" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Editor Assigned Date</SortableTh>
                  <SortableTh sortKey="category" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Category</SortableTh>
                  <SortableTh sortKey="content_type" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Content Type</SortableTh>
                  <SortableTh sortKey="editor_status" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Editor Status</SortableTh>
                  <SortableTh sortKey="editor_output_url" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Editor Output</SortableTh>
                  <SortableTh sortKey="perf_team_status" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Perf Team Status</SortableTh>
                  <SortableTh sortKey="ads_name" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Ads Name</SortableTh>
                  <SortableTh sortKey="per_live_date" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Per Live Date</SortableTh>
                  <SortableTh sortKey="ad_rights_days" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Ad Rights Days</SortableTh>
                  <SortableTh sortKey="ad_rights_expiry" sort={sort} onToggle={toggle} align="center" className="px-4 py-2">Ad Rights Expiry Date</SortableTh>
                </tr>
              </thead>

              <tbody className="text-center">
                {filteredCampaigns.length === 0 && (
                  <tr className="border-t border-slate-100">
                    <td colSpan={15} className="px-5 py-6 text-center text-[11px] text-slate-500">
                      No ad videos match the selected filters.
                    </td>
                  </tr>
                )}
                {pager.pageRows.map(({ campaign, id }) => {
                  // "Waiting for editing" / "Not applicable" until editor status is Closed; "" once perf is open
                  const perfLocked = lockedLabel(campaign, "perf");
                  return (
                  <tr
                    className="border-t border-slate-100 text-slate-600 transition hover:bg-slate-50"
                    key={id}
                  >
                    <td className="px-4 py-3">
                      {campaign.campaign_id ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-700">
                        {campaign.influencer_name || "Unnamed influencer"}
                      </span>
                    </td>

                    <td className="px-4 py-3">Ad Video {campaign.video_no}</td>
                    <td className="px-4 py-3">
                      <div className="mx-auto line-clamp-2 w-max max-w-[220px] whitespace-normal" title={campaign.note || undefined}>{campaign.note || "—"}</div>
                    </td>

                    <td className="px-4 py-3">
                      {campaign.editor_assigned_to || "Unassigned"}
                    </td>

                    <td className="px-4 py-3">
                      {displayDate(campaign.editor_assigned_date)}
                    </td>
                    

                    <td className="px-4 py-3">
                      {campaign.category || "—"}
                    </td>

                    <td className="px-4 py-3">
                      {campaign.content_type || "—"}
                    </td>

                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setStatusDialog({ type: "editor", id })}
                        className={`inline-block whitespace-nowrap rounded-md px-2 py-1 text-[9px] font-bold ring-1 ring-inset transition hover:ring-2 ${statusBadgeClass(campaign.editor_status)}`}
                        title="Update editor status"
                      >
                        {campaign.editor_status || "—"}
                      </button>
                    </td>

                    <td className="px-4 py-3">
                      {campaign.editor_output_url ? (
                        <a
                          className="font-bold text-brand-600 underline-offset-2 hover:underline"
                          href={campaign.editor_output_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Click here
                        </a>
                      ) : "—"}
                    </td>

                    <td className="px-4 py-3">
                      {perfLocked ? (
                        <span
                          className="inline-block whitespace-nowrap rounded-md bg-slate-50 px-2 py-1 text-[9px] font-semibold text-slate-400 ring-1 ring-inset ring-slate-200"
                          title={perfLocked === "Not applicable"
                            ? "Editing was dropped, so the perf team has nothing to do."
                            : "Perf team can act once editor status is Closed."}
                        >
                          {perfLocked}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setStatusDialog({ type: "perf", id })}
                          className={`inline-block whitespace-nowrap rounded-md px-2 py-1 text-[9px] font-bold ring-1 ring-inset transition hover:ring-2 ${statusBadgeClass(campaign.perf_team_status)}`}
                          title="Update performance team status"
                        >
                          {campaign.perf_team_status || "—"}
                        </button>
                      )}
                    </td>

                    <td className="px-4 py-3">{campaign.ads_name || "—"}</td>

                    <td className="px-4 py-3">
                      {perfLocked ? "—" : displayDate(campaign.per_live_date)}
                    </td>
                    <td className="px-4 py-3">
                      {campaign.ad_rights_days ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <AdRightsExpiry date={adRightsExpiry(campaign)} />
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination pager={pager} label="ad videos" />}
      </section>

      {/* Status Activity Dialog */}
      {statusDialog && dialogCampaign && (
        <EditorStatusActivityDialog
          campaign={dialogCampaign}
          config={DIALOG_CONFIG[statusDialog.type]}
          workflowKey={statusDialog.type}
          user={currentUser}
          onClose={() => setStatusDialog(null)}
          onAdd={addStatusActivity}
          onSaveAds={saveAds}
        />
      )}

    </section>
  );
}
