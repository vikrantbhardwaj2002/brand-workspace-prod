import { dateParts } from "../utils/dateParts";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getEditingGoLiveCampaigns,
  getCurrentUser,
  addAdVideoActivity,
  updateAdVideoAds,
} from "../utils/api";
import EditorStatusActivityDialog, { displayDate, statusBadgeClass } from "../components/EditorStatusActivityDialog";
import Pagination, { usePagination, useFillWindowHeight, useRememberedPageSize } from "../components/Pagination";
import { SortableTh, useTableSort } from "../components/SortableHeader";
import { useFrozenColumns } from "../components/useFrozenColumns";
import ExpandableText from "../components/ExpandableText";
import { VIDEO_STATUS, AD_VIDEO_TYPE_LABELS, isDirectAdVideo, EDITING_DONE_STATUSES, STATUS_DIALOG_CONFIG, adRightsExpiry, daysUntil, isReadyToGoLive, statusOptions } from "../utils/workflows";
import { downloadCsv } from "../utils/csv";
import { SearchableMultiSelect } from "../components/SearchableFilter";

const FROZEN_COLUMN_COUNT = 3;
const FROZEN_FIRST_THREE_COLUMNS = [
  "[&_tr>*:nth-child(-n+3)]:sticky",
  "[&_tr>*:nth-child(-n+3)]:px-2",
  "[&_thead_th:nth-child(-n+3)]:min-w-0",
  "[&_tr>*:nth-child(1)]:left-[var(--frozen-left-1)]",
  "[&_tr>*:nth-child(2)]:left-[var(--frozen-left-2)]",
  "[&_tr>*:nth-child(3)]:left-[var(--frozen-left-3)]",
  "[&_tr>*:nth-child(3)]:shadow-[inset_-1px_0_0_#e2deee]",
  "[&_thead_th:nth-child(-n+3)]:z-[15]",
  "[&_tbody_td:nth-child(-n+3)]:z-[5]",
  "[&_thead_th:nth-child(-n+3)]:bg-[#efebfa]",
  "[&_tbody_td:nth-child(-n+3)]:bg-[#fcfbff]",
  "[&_tbody_tr:hover>td:nth-child(-n+3)]:bg-[#f3effd]",
  "max-[760px]:[&_tr>*:nth-child(-n+3)]:static",
].join(" ");

const MONTHS = [
  ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
  ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
  ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];

// Ad Video Status filter options come from the workflow rules (WORKFLOWS.video), in workflow order.
const VIDEO_STATUS_OPTIONS = statusOptions("video");

const AD_VIDEO_TYPE_OPTIONS = Object.entries(AD_VIDEO_TYPE_LABELS).map(([value, label]) => ({ value, label }));
const AD_VIDEO_TYPE_VALUES = Object.keys(AD_VIDEO_TYPE_LABELS);
const editorShownFor = (video) => (isDirectAdVideo(video) ? "—" : video.editor_assigned_to || "Unassigned");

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

const formatRupees = (value) =>
  value === "" || value == null || !Number.isFinite(Number(value)) ? "—" : `₹${Math.round(Number(value)).toLocaleString("en-IN")}`;

// CSV columns, in the table's order: [header, value].
const CSV_COLUMNS = [
  ["Campaign ID", (v) => v.campaign_id],
  ["Influencer Name", (v) => v.influencer_name],
  ["Ad Video", (v) => `Ad Video ${v.video_no}`],
  ["Type", (v) => AD_VIDEO_TYPE_LABELS[v.video_type]],
  ["Note", (v) => v.note],
  ["Editor Assigned To", editorShownFor],
  ["Editor Assigned Date", (v) => v.editor_assigned_date],
  ["Category", (v) => v.category],
  ["Content Type", (v) => v.content_type],
  ["Campaign Cost", (v) => v.campaign_cost],
  ["Ad Video Status", (v) => v.video_status],
  ["Editor Output", (v) => v.editor_output_url],
  ["Meta Ads Code", (v) => v.meta_ads_code],
  ["Meta Ads Name", (v) => v.meta_ads_name],
  ["Perf Live Date", (v) => v.per_live_date],
  ["Ad Rights Days", (v) => v.ad_rights_days],
  ["Ad Rights Expiry Date", (v) => adRightsExpiry(v)],
];

const exportCsv = (rows) => downloadCsv(
  `editing-go-live_${new Date().toISOString().slice(0, 10)}.csv`,
  CSV_COLUMNS.map(([label]) => label),
  rows.map((row) => CSV_COLUMNS.map(([, valueOf]) => valueOf(row))),
);

// Filter controls in Home's style (CampaignFilters).
const SELECT_CLASS = "h-[34px] w-full rounded-lg border border-[#dfe4ed] bg-white px-2.5 text-[11px] text-[#25213a] outline-none transition placeholder:text-[#a0a8b7] hover:border-[#cbd5e1] hover:bg-[#f8fafc] focus:border-[#8da2f2] focus:ring-[3px] focus:ring-[rgba(73,105,216,0.09)]";

const CURRENT_YEAR = String(new Date().getFullYear());
const yearOf = (campaign) => dateParts(campaign.date).year;
const monthOf = (campaign) => dateParts(campaign.date).month;

// ── Filters in the link ─────────────────────────────────────────────────────
// e.g. /editing-go-live?adRights=expired&status=Live&year=all — several values comma separated.
// A filter missing from the link keeps its default (year missing = this year; year=all = all years).
// ?video=57 shows that one ad video (its id, not its "Ad Video 2" number), from every year unless the
// link names a year. Used by links that point at one video, e.g. the "Request to Live" email.
// Values the page does not know are dropped, so a mistyped link never breaks the page.
const optionValue = (o) => (Array.isArray(o) ? o[0] : o && typeof o === "object" ? o.value : o);
const MONTH_VALUES = MONTHS.map(optionValue);
const AD_RIGHTS_VALUES = AD_RIGHTS_OPTIONS.map(optionValue);
const VIDEO_STATUS_VALUES = VIDEO_STATUS_OPTIONS.map(optionValue);

function readUrlFilters() {
  const params = new URLSearchParams(window.location.search);
  const list = (key) => [...new Set(String(params.get(key) ?? "").split(",").map((v) => v.trim()).filter(Boolean))];
  // Known values only, matched without caring about capitals ("live" → "Live").
  const known = (key, allowed) => [...new Set(list(key)
    .map((v) => allowed.find((a) => String(a).toLowerCase() === v.toLowerCase()))
    .filter((v) => v !== undefined))];

  // "57", also "57/" or " 57 " as typed or copied; anything else is ignored.
  const videoRaw = String(params.get("video") ?? "").trim().replace(/\/+$/, "");
  const video = /^\d+$/.test(videoRaw) ? String(Number(videoRaw)) : "";

  const yearRaw = String(params.get("year") ?? "").trim().toLowerCase();
  let years = video ? [] : [CURRENT_YEAR]; // one video: look in every year, wherever it is
  if (yearRaw === "all") years = [];
  else if (yearRaw) {
    const valid = list("year").filter((v) => /^\d{4}$/.test(v));
    if (valid.length) years = valid;
  }

  return {
    category: list("category"),
    editor: list("editor"),
    status: known("status", VIDEO_STATUS_VALUES),
    type: known("type", AD_VIDEO_TYPE_VALUES),
    adRights: known("adRights", AD_RIGHTS_VALUES),
    month: [...new Set(known("month", MONTH_VALUES.concat(MONTH_VALUES.map((m) => String(Number(m)))))
      .map((m) => m.padStart(2, "0")))],
    year: years,
    name: String(params.get("name") ?? "").trim(),
    video,
  };
}

// Writes the filters into the link (only those not at their default), without adding a Back step.
function writeUrlFilters(filters) {
  const parts = [];
  const add = (key, values) => {
    if (values.length) parts.push(`${key}=${values.map((v) => encodeURIComponent(v)).join(",")}`);
  };
  if (filters.video) parts.push(`video=${encodeURIComponent(filters.video)}`);
  add("category", filters.category);
  add("editor", filters.editor);
  add("status", filters.status);
  add("type", filters.type);
  add("adRights", filters.adRights);
  add("month", filters.month);
  // With ?video= every year is the default, so year=all is left out of the link.
  const defaultYear = filters.video ? "" : CURRENT_YEAR;
  if (filters.year.join() !== defaultYear) parts.push(`year=${filters.year.length ? filters.year.join(",") : "all"}`);
  if (filters.name.trim()) parts.push(`name=${encodeURIComponent(filters.name.trim())}`);

  const url = window.location.pathname + (parts.length ? `?${parts.join("&")}` : "") + window.location.hash;
  if (url !== window.location.pathname + window.location.search + window.location.hash) {
    window.history.replaceState(window.history.state, "", url);
  }
}

// One row = one ad video (with its campaign's date, category, content type and ad rights).
function ensureHistories(campaign) {
  return {
    ...campaign,
    video_status_history: Array.isArray(campaign.video_status_history) ? campaign.video_status_history : [],
  };
}

// Expiry date, with red "Expired" after it and amber "X days left" in its last 7 days (the expiry date included).
function AdRightsExpiry({ date }) {
  if (!date) return "—";
  const left = daysUntil(date);
  return (
    <>
      {displayDate(date)}
      {left < 7 && (
        <div className={`mt-0.5 text-[9px] font-bold ${left < 0 ? "text-rose-700" : "text-amber-700"}`}>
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
  const [videoFilter, setVideoFilter] = useState(fromUrl.video); // ?video=<ad video id>: that one row
  const [editorFilters, setEditorFilters] = useState(fromUrl.editor);
  const [statusFilters, setStatusFilters] = useState(fromUrl.status);
  const [adVideoTypeFilters, setAdVideoTypeFilters] = useState(fromUrl.type);
  const [adRightsFilters, setAdRightsFilters] = useState(fromUrl.adRights);

  // Keep the link in step with the filters, so it can be copied and shared at any time.
  // 300 ms after the last change, so typing a name does not rewrite the URL on every key
  // (browsers limit how often a page may do that).
  useEffect(() => {
    const timer = setTimeout(() => writeUrlFilters({
      category: categoryFilters, editor: editorFilters, status: statusFilters, type: adVideoTypeFilters,
      adRights: adRightsFilters, month: monthFilters,
      year: yearFilters, name: nameFilter, video: videoFilter,
    }), 300);
    return () => clearTimeout(timer);
  }, [categoryFilters, editorFilters, statusFilters, adVideoTypeFilters, adRightsFilters, monthFilters, yearFilters, nameFilter, videoFilter]);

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
        if (videoFilter && String(campaign.id) !== videoFilter) return false;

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

        if (
          editorFilters.length &&
          !editorFilters.includes(campaign.editor_assigned_to)
        )
          return false;

        // "Sent for performance" lists only what perf can put live now: videos of a dropped campaign are left out.
        if (
          statusFilters.length &&
          !statusFilters.some((status) =>
            status === VIDEO_STATUS.SENT_FOR_PERFORMANCE ? isReadyToGoLive(campaign) : campaign.video_status === status)
        )
          return false;

        if (adVideoTypeFilters.length && !adVideoTypeFilters.includes(campaign.video_type))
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
    videoFilter,
    editorFilters,
    statusFilters,
    adVideoTypeFilters,
    adRightsFilters,
  ]);

  const kpis = useMemo(() => {
    let completed = 0;
    let pending = 0;

    for (const { campaign } of filteredCampaigns) {
      if (EDITING_DONE_STATUSES.includes(campaign.video_status)) completed += 1;

      if (isReadyToGoLive(campaign))
        pending += 1;
    }

    return { completed, pending };
  }, [filteredCampaigns]);

  // Click a column name to sort; sorted before paging.
  const { sort, toggle, sortedRows } = useTableSort(filteredCampaigns, ({ campaign }, key) => {
    if (key === "ad_rights_expiry") return adRightsExpiry(campaign);
    if (key === "campaign_id" || key === "video_no" || key === "ad_rights_days" || key === "campaign_cost") return campaign[key] === "" || campaign[key] == null ? null : Number(campaign[key]);
    return campaign[key];
  });
  const [pageSize, setPageSize] = useRememberedPageSize("editing-go-live");
  const pager = usePagination(sortedRows, (entry) => entry.id, pageSize);
  const scroll = useFillWindowHeight([pager.pageRows, loading]);
  useFrozenColumns(scroll.ref, FROZEN_COLUMN_COUNT, [pager.pageRows, loading]);

  // How many filters differ from the default (this year, everything else empty), as Home counts them.
  const activeFilterCount = [
    categoryFilters.length,
    monthFilters.length,
    yearFilters.join() !== CURRENT_YEAR, // this year is the default, not an extra filter
    nameFilter.trim(),
    videoFilter,
    editorFilters.length,
    statusFilters.length,
    adVideoTypeFilters.length,
    adRightsFilters.length,
  ].filter(Boolean).length;
  const hasActiveFilters = activeFilterCount > 0;

  // The header pill, as on Home: which period is loaded.
  const periodLabel = `${monthFilters.length ? `${monthFilters.length} MONTH${monthFilters.length > 1 ? "S" : ""}` : "ALL MONTHS"} · ${yearFilters.length ? yearFilters.join(", ") : "ALL YEARS"}`;

  // The ad video a ?video= link points at, among the loaded rows (null: not found, or not visible to this user).
  const linkedVideo = useMemo(
    () => (videoFilter ? campaigns.find((c) => String(c.id) === videoFilter) || null : null),
    [campaigns, videoFilter]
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
    setVideoFilter("");
    setEditorFilters([]);
    setStatusFilters([]);
    setAdVideoTypeFilters([]);
    setAdRightsFilters([]);
  }

  // "Sent for performance" opens every period, so a video waiting for the perf team in an earlier year is not
  // missed. Only when it is newly ticked: changing the other statuses leaves the period alone.
  function chooseStatuses(statuses) {
    setStatusFilters(statuses);
    const ready = VIDEO_STATUS.SENT_FOR_PERFORMANCE;
    if (statusFilters.includes(ready) || !statuses.includes(ready)) return;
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

  // Ads Name / Perf Live Date from the dialog's Ads details: saved on their own, the status stays the same.
  async function saveAds(ads) {
    if (!statusDialog) return;
    const index = campaigns.findIndex((c, i) => campaignId(c, i) === statusDialog.id);
    if (index < 0) return;
    const saved = await updateAdVideoAds(campaigns[index].id, ads);
    setCampaigns((current) =>
      current.map((c, i) => (i === index ? ensureHistories({ ...c, ...saved }) : c))
    );
  }

  const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const filterSelect = (label, selected, onChange, allLabel, options) => (
    <SearchableMultiSelect label={label} selected={selected} onChange={onChange} allLabel={allLabel} options={options} triggerClass={SELECT_CLASS} />
  );

  return (
    <section className="min-w-0 w-full bg-slate-50 text-ink-800">
      <header className="border-b border-[#e8e5f2] bg-white px-[2.5%] py-3.5">
        <div className="mx-auto flex max-w-[1540px] flex-wrap items-center justify-between gap-4">
          <h1 className="m-0 text-[19px] font-[750] leading-[1.25] tracking-[-0.35px] text-[#25213a]">Editing &amp; Go-Live</h1>
          <span className="rounded-[30px] border border-[#e5e7eb] bg-[#f3f4f6] px-[11px] py-[7px] text-[11px] text-[#4b5563]">{periodLabel}</span>
        </div>
      </header>

      <div className="mx-auto max-w-[1540px] px-[2.5%] pb-8 pt-4">
        {error && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700" role="alert">
            <span>{error}</span>
            <button type="button" onClick={loadCampaigns} className="h-7 rounded-[7px] border border-rose-200 bg-white px-2.5 text-[10px] font-bold text-rose-700 hover:bg-rose-100">
              Try again
            </button>
          </div>
        )}

        {/* Toolbar, as Home's: every filtered row (all pages), in the order the table is sorted. */}
        <div className="mb-2.5 flex items-center justify-end gap-3 rounded-xl border border-[#e8e5f2] bg-white px-3 py-[9px]">
          <button
            type="button"
            className="rounded-[7px] bg-brand-600 px-3 py-2 text-[11px] font-[650] text-white hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={loading || Boolean(error) || sortedRows.length === 0}
            onClick={() => exportCsv(sortedRows.map(({ campaign }) => campaign))}
          >
            Export CSV
          </button>
        </div>

        <section className="mb-5 rounded-[13px] border border-[#e8e5f2] bg-white p-[17px] max-[760px]:p-3.5" aria-label="Filters">
          <div className="mb-[13px] flex items-center justify-between text-[12px] font-bold text-[#25213a]">
            <span>Filters</span>
            <span className="text-[11px] font-semibold text-[#6b7280]">{loading ? "Loading…" : count(filteredCampaigns.length, "ad video")}</span>
          </div>

          <div className="grid grid-cols-2 gap-[11px] min-[760px]:grid-cols-3 min-[1150px]:grid-cols-4">
            {filterSelect("Category", categoryFilters, setCategoryFilters, "All categories", categoryOptions)}
            {filterSelect("Editor Assigned To", editorFilters, setEditorFilters, "All Editors", editorOptions)}
            {filterSelect("Ad Video Status", statusFilters, chooseStatuses, "All statuses", VIDEO_STATUS_OPTIONS)}
            {filterSelect("Type", adVideoTypeFilters, setAdVideoTypeFilters, "All types", AD_VIDEO_TYPE_OPTIONS)}
            {filterSelect("Ad Rights", adRightsFilters, setAdRightsFilters, "All ad rights", AD_RIGHTS_OPTIONS)}
            {filterSelect("Month", monthFilters, setMonthFilters, "All months", MONTHS)}
            {filterSelect("Year", yearFilters, setYearFilters, "All years", yearOptions)}
            <label className="flex flex-col gap-1.5">
              <span className="text-[10px] font-bold text-slate-600">Influencer Name</span>
              <input
                className={SELECT_CLASS}
                type="search"
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
                placeholder="Search influencer…"
                aria-label="Filter by influencer name"
              />
            </label>
          </div>

          <div className="mt-3.5 flex items-center justify-between gap-3">
            <span className="text-[11px] font-semibold text-[#6b7280]">
              {hasActiveFilters ? `${count(activeFilterCount, "filter group")} applied` : "Default filter · this year"}
            </span>
            <button type="button" onClick={resetFilters} className="rounded-[7px] bg-[#f3f4f6] px-[13px] py-[9px] text-[11px] font-[650] text-[#374151] hover:bg-[#e5e7eb]">
              Reset filters
            </button>
          </div>
        </section>

        {/* Opened from a link to one ad video (?video=): say so, and offer the whole list. */}
        {videoFilter && !loading && (
          <div
            className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${linkedVideo ? "border-brand-200 bg-brand-50 text-brand-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}
            role="status"
          >
            <span>
              {linkedVideo
                ? <>Showing 1 ad video from a link: <strong>Campaign {linkedVideo.campaign_id ?? "—"} · {linkedVideo.influencer_name || "—"} · Ad Video {linkedVideo.video_no ?? "—"}</strong></>
                : "This ad video was not found, or you do not have access to it."}
            </span>
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-md border border-current/20 bg-white px-2.5 py-1 text-[10px] font-semibold transition hover:bg-white/70"
            >
              Show all
            </button>
          </div>
        )}

        {/* After a failed load the old rows would look current: show only the error. */}
        {!error && (
          <section className="mb-[18px] overflow-hidden rounded-[10px] border border-[#e5e7eb] bg-white" aria-labelledby="egl-table-title">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#e5e7eb] px-[18px] pb-[13px] pt-4">
              <h2 id="egl-table-title" className="m-0 text-[13px] font-bold text-[#1f2937]">Ad video details</h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6b7280]">
                {loading ? "Loading…" : (
                  <>
                    <span title="Ad videos “Sent for performance” or “Live”">{kpis.completed} completed editing</span>
                    <span title="“Sent for performance”, campaign not dropped">{kpis.pending} pending to go live</span>
                    <span>Showing {count(sortedRows.length, "ad video")}</span>
                  </>
                )}
              </div>
            </div>

            {loading ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-[13px] text-[#6e6880]" role="status">
                <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-[#e8e5f2] border-t-brand-600 [animation-duration:.8s]" aria-hidden="true" />
                Loading ad videos…
              </div>
            ) : filteredCampaigns.length === 0 ? (
              <div className="p-[35px] text-center text-[12px] text-[#6b7280]" role="status">
                {hasActiveFilters ? "No ad videos match the selected filters." : "No ad videos for this period."}
              </div>
            ) : (
              <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto">
                <table className={`w-max min-w-full border-separate border-spacing-0 whitespace-nowrap text-center text-[10.5px] text-[#4b5563] tabular-nums [&_td]:border-b-2 [&_td]:border-[#e2deee] [&_td]:bg-white [&_td]:px-[18px] [&_td]:py-[9px] [&_tbody_tr:hover>td]:bg-[#f7f5fe] [&_tr>*:nth-child(-n+2)]:text-left [&_thead_th]:whitespace-normal [&_thead_th]:align-middle [&_thead_th]:break-normal [&_thead_th]:min-w-[72px] [&_thead_th]:leading-[1.5] ${FROZEN_FIRST_THREE_COLUMNS}`}>
                  <thead>
                    <tr className="text-[11px] font-semibold text-[#1f2937] [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-y [&>th]:border-[#e5e7eb] [&>th]:bg-[#f7f5fd] [&>th]:px-[18px] [&>th]:py-2">
                      <SortableTh sortKey="campaign_id" sort={sort} onToggle={toggle} align="left">Campaign ID</SortableTh>
                      <SortableTh sortKey="influencer_name" sort={sort} onToggle={toggle} align="left">Influencer Name</SortableTh>
                      <SortableTh sortKey="video_no" sort={sort} onToggle={toggle} align="center">Ad Video</SortableTh>
                      <SortableTh sortKey="video_type" sort={sort} onToggle={toggle} align="center">Type</SortableTh>
                      <SortableTh sortKey="note" sort={sort} onToggle={toggle} align="center">Note</SortableTh>
                      <SortableTh sortKey="editor_assigned_to" sort={sort} onToggle={toggle} align="center">Editor Assigned To</SortableTh>
                      <SortableTh sortKey="editor_assigned_date" sort={sort} onToggle={toggle} align="center">Editor Assigned Date</SortableTh>
                      <SortableTh sortKey="category" sort={sort} onToggle={toggle} align="center">Category</SortableTh>
                      <SortableTh sortKey="content_type" sort={sort} onToggle={toggle} align="center">Content Type</SortableTh>
                      <SortableTh sortKey="campaign_cost" sort={sort} onToggle={toggle} align="center" title="The whole campaign's cost, shown on each of its ad videos.">Campaign Cost</SortableTh>
                      <SortableTh sortKey="video_status" sort={sort} onToggle={toggle} align="center">Ad Video Status</SortableTh>
                      <SortableTh sortKey="editor_output_url" sort={sort} onToggle={toggle} align="center">Editor Output</SortableTh>
                      <SortableTh sortKey="meta_ads_code" sort={sort} onToggle={toggle} align="center">Meta Ads Code</SortableTh>
                      <SortableTh sortKey="meta_ads_name" sort={sort} onToggle={toggle} align="center">Meta Ads Name</SortableTh>
                      <SortableTh sortKey="per_live_date" sort={sort} onToggle={toggle} align="center">Perf Live Date</SortableTh>
                      <SortableTh sortKey="ad_rights_days" sort={sort} onToggle={toggle} align="center">Ad Rights Days</SortableTh>
                      <SortableTh sortKey="ad_rights_expiry" sort={sort} onToggle={toggle} align="center">Ad Rights Expiry Date</SortableTh>
                    </tr>
                  </thead>
                  <tbody>
                    {pager.pageRows.map(({ campaign, id }) => (
                      <tr key={id}>
                        <td>{campaign.campaign_id ?? "—"}</td>
                        <td>
                          <span className="block max-w-[120px] truncate text-[11px] font-bold text-[#1f2937]" title={campaign.influencer_name || undefined}>
                            {campaign.influencer_name || "Unnamed influencer"}
                          </span>
                        </td>
                        <td>Ad Video {campaign.video_no}</td>
                        <td>{AD_VIDEO_TYPE_LABELS[campaign.video_type] || "—"}</td>
                        <td><ExpandableText text={campaign.note} className="mx-auto w-max max-w-[220px] text-center" /></td>
                        <td>{editorShownFor(campaign)}</td>
                        <td>{displayDate(campaign.editor_assigned_date)}</td>
                        <td>{campaign.category || "—"}</td>
                        <td>{campaign.content_type || "—"}</td>
                        <td>{formatRupees(campaign.campaign_cost)}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setStatusDialog({ type: "video", id })}
                            className={`inline-block whitespace-nowrap rounded-[5px] px-[7px] py-1 text-[9px] font-[650] ring-1 ring-inset underline-offset-2 hover:underline ${statusBadgeClass(campaign.video_status)}`}
                            title="Update the Ad Video Status"
                          >
                            {campaign.video_status || "—"}
                          </button>
                        </td>
                        <td>
                          {campaign.editor_output_url ? (
                            <a
                              className="font-[650] text-[#374151] underline-offset-2 hover:underline"
                              href={campaign.editor_output_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open editor output for ${campaign.influencer_name || "influencer"}, Ad Video ${campaign.video_no} (opens in a new tab)`}
                            >
                              Open ↗
                            </a>
                          ) : "—"}
                        </td>
                        <td>{campaign.meta_ads_code || "—"}</td>
                        <td>{campaign.meta_ads_name || "—"}</td>
                        <td>{displayDate(campaign.per_live_date)}</td>
                        <td>{campaign.ad_rights_days ?? "—"}</td>
                        <td><AdRightsExpiry date={adRightsExpiry(campaign)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!loading && filteredCampaigns.length > 0 && (
              <Pagination className="border-t-0! py-[11px]" pager={pager} label="ad videos" pageSizeControl={{ value: pageSize, onChange: setPageSize }} />
            )}
          </section>
        )}
      </div>

      {statusDialog && dialogCampaign && (
        <EditorStatusActivityDialog
          campaign={dialogCampaign}
          config={STATUS_DIALOG_CONFIG[statusDialog.type]}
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
