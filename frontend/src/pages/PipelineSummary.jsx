import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getPipelineSummary,
  getPipelineCampaign,
  addCampaignActivity,
  addAdVideoActivity,
  updateAdVideoAds,
} from "../utils/api";
import { useAuth } from "../context/AuthContext";
import Pagination, { usePagination, useVisibleRows } from "../components/Pagination";
import { SortableTh, useTableSort } from "../components/SortableHeader";
import { downloadCsv } from "../utils/csv";
import { dateParts } from "../utils/dateParts";
import {
  STATUS_GROUPS,
  STATUS_DIALOG_CONFIG,
  statusGroup,
  isApproved,
  isLive,
  isAdsLive,
  inApprovalPipeline,
  adVideoCounts,
  APPROVAL_STATUS,
  EDITOR_STATUS,
  PERF_STATUS,
} from "../utils/workflows";
import ApprovalDialog from "../components/ApprovalDialog";
import EditorStatusActivityDialog from "../components/EditorStatusActivityDialog";
import { SearchableMultiSelect } from "../components/SearchableFilter";

/*
 * Pipeline Summary — where every campaign stands in approval, editor and perf, and who acts next.
 * Data: GET /pipeline-summary (one slim row per campaign). Filtering and totals happen here, so
 * changing a filter never calls the API. Which statuses each count includes comes from
 * workflows.js (STATUS_GROUPS and the is… helpers), never from this file.
 */

const MONTHS = [
  ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
  ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
  ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];
const CURRENT_YEAR = String(new Date().getFullYear());
const DEFAULT_STUCK_DAYS = 3;

const APPROVAL_GROUPS = STATUS_GROUPS.approval;
const EDITOR_GROUPS = STATUS_GROUPS.editor;
const approvalGroupOf = (r) => statusGroup(r, "approval");
const editorGroupOf = (r) => statusGroup(r, "editor");

// A campaign's ad videos as rows of their own: the campaign's fields plus that video's editor / perf fields.
// They have no `ad_videos`, so the shared helpers read the video's own statuses.
const videoRows = (r) => (r.ad_videos ?? []).map(({ id, ...video }) => {
  const { ad_videos: _videos, ...campaign } = r;
  return { ...campaign, ...video, id: `${r.id}-AV${video.video_no}`, campaign_id: r.id, video_id: id };
});
const hasEditor = (r) => (r.ad_videos ? r.ad_videos.some((v) => v.editor_assigned_to) : Boolean(r.editor_assigned_to));
const editorLabel = (r) => {
  if (!r.ad_videos) return r.editor_status;
  if (!r.ad_videos.length) return "";
  const { total, ready } = adVideoCounts(r.ad_videos);
  return total ? `${ready} of ${total} ready` : EDITOR_STATUS.DROPPED;
};
const perfLabel = (r) => {
  if (!r.ad_videos) return r.perf_team_status;
  if (!r.ad_videos.length) return "";
  const { total, live } = adVideoCounts(r.ad_videos);
  return total ? `${live} of ${total} live` : EDITOR_STATUS.DROPPED;
};

// Blank values get their own bucket so every table's Total row still equals Profiles submitted.
const categoryOf = (r) => r.category || "Uncategorised";
const pocOf = (r) => r.poc || "No POC";

const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;
const pct = (part, whole) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

// Whole calendar days from a date ("2026-11-20" or an ISO timestamp) to today, in local time.
function daysSince(value) {
  if (!value) return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00`) : new Date(text);
  if (Number.isNaN(date.getTime())) return null;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - start) / 86400000));
}

const dateLabel = (value) => {
  if (!value) return "—";
  const text = String(value);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00`) : new Date(text);
  return Number.isNaN(d.getTime())
    ? text
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function badgeClass(status) {
  switch (String(status ?? "").toLowerCase()) {
    case "approved":
    case "closed":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "live":
      return "bg-green-100 text-green-800 ring-green-300";
    case "wip":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "pending":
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

function Badge({ status }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${badgeClass(status)}`}>
      {status || "—"}
    </span>
  );
}

/* ── Totals ─────────────────────────────────────────────────────────────── */

function summarize(rows) {
  const s = {
    submitted: rows.length,
    approval: Object.fromEntries(APPROVAL_GROUPS.map((g) => [g.key, 0])),
    editor: Object.fromEntries(EDITOR_GROUPS.map((g) => [g.key, 0])),
    approved: 0, live: 0, adsLive: 0, editorAssigned: 0, pipeline: 0, droppedAfterApproval: 0,
    totalAmount: 0, approvedAmount: 0, liveAmount: 0,
  };
  for (const r of rows) {
    const amount = Number(r.amount) || 0;
    const ag = approvalGroupOf(r);
    if (ag) s.approval[ag] += 1;
    if (r.editor_assigned_to) {
      const eg = editorGroupOf(r);
      if (eg) s.editor[eg] += 1;
    }
    s.totalAmount += amount;
    if (isApproved(r)) {
      s.approved += 1;
      s.approvedAmount += amount;
      if (hasEditor(r)) s.editorAssigned += 1;
    }
    if (isLive(r)) { s.live += 1; s.liveAmount += amount; }
    if (isAdsLive(r)) s.adsLive += 1;
    if (inApprovalPipeline(r)) s.pipeline += 1;
    if (r.dropped_after_approval) s.droppedAfterApproval += 1;
  }
  return s;
}

/* ── Needs Action: one item per waiting point (a campaign can wait at several) ── */

const ROLE_LABEL = { perf_team: "Perf team", influencer_lead: "Influencer lead" };

function needsActionItems(rows) {
  const items = [];
  const add = (r, item) => {
    items.push({ ...item, key: `${r.id}-${item.stage}`, row: r, days: daysSince(item.since) });
  };
  for (const r of rows) {
    const a = r.approval_status;
    // Rejected or Dropped campaigns are finished: nobody needs to act on them.
    if (a === APPROVAL_STATUS.REJECTED || a === APPROVAL_STATUS.DROPPED) continue;

    if (a === APPROVAL_STATUS.PENDING || a === APPROVAL_STATUS.CHANGES_REQUESTED) {
      add(r, { stage: `Approval · ${a}`, actor: pocOf(r), since: r.approval_since, sentBack: r.approval_sent_back, dialog: "approval" });
    } else if (a === APPROVAL_STATUS.SENT_FOR_APPROVAL) {
      add(r, r.approval_sent_to
        ? { stage: "Approval · Sent for approval", actor: r.approval_sent_to, since: r.approval_since, sentBack: r.approval_sent_back, dialog: "approval" }
        : { stage: "Approval · Sent for approval", actor: ROLE_LABEL.influencer_lead, actorRole: "influencer_lead", since: r.approval_since, sentBack: r.approval_sent_back, dialog: "approval" });
    } else if (a === APPROVAL_STATUS.APPROVED) {
      add(r, { stage: "Approved · not live", actor: pocOf(r), since: r.approved_date || r.approval_since, sentBack: r.approval_sent_back, dialog: "approval" });
    }

    // Each ad video waits on its own person. A campaign without ad videos needs nothing here.
    for (const v of videoRows(r)) {
      const name = `Ad Video ${v.video_no}`;
      const addVideo = (item) => add(v, { ...item, label: name });
      const e = v.editor_status;
      if (e !== EDITOR_STATUS.CLOSED && e !== EDITOR_STATUS.DROPPED && !v.editor_assigned_to) {
        addVideo({ stage: "No editor assigned", actor: ROLE_LABEL.influencer_lead, actorRole: "influencer_lead", since: v.editor_since, sentBack: 0, dialog: "editor" });
      } else if (e === EDITOR_STATUS.PENDING || e === EDITOR_STATUS.WIP || e === EDITOR_STATUS.CHANGES_REQUESTED || e === EDITOR_STATUS.EDITOR_CHANGED) {
        addVideo({ stage: `Editor · ${e}`, actor: v.editor_assigned_to, since: v.editor_since, sentBack: v.editor_sent_back, dialog: "editor" });
      } else if (e === EDITOR_STATUS.SENT_FOR_APPROVAL) {
        addVideo(v.editor_approval_sent_to
          ? { stage: "Editor · Sent for approval", actor: v.editor_approval_sent_to, since: v.editor_since, sentBack: v.editor_sent_back, dialog: "editor" }
          : { stage: "Editor · Sent for approval", actor: ROLE_LABEL.influencer_lead, actorRole: "influencer_lead", since: v.editor_since, sentBack: v.editor_sent_back, dialog: "editor" });
      }

      // Perf exists only after editor status is Closed. It does not wait for the influencer's post to be live.
      const p = v.perf_team_status;
      if (p === PERF_STATUS.REJECTED && e === EDITOR_STATUS.CLOSED) {
        addVideo({ stage: "Perf · Rejected", actor: ROLE_LABEL.perf_team, actorRole: "perf_team", since: v.perf_since, sentBack: v.perf_sent_back, dialog: "perf" });
      } else if (e === EDITOR_STATUS.CLOSED && p === PERF_STATUS.PENDING) {
        addVideo({ stage: "Ready for ads", actor: ROLE_LABEL.perf_team, actorRole: "perf_team", since: v.perf_since, sentBack: v.perf_sent_back, dialog: "perf" });
      }
    }
  }
  return items;
}

// Colour of a Needs Action stage pill: the same colour code as the stage bars.
function toneOf(item) {
  const r = item.row;
  if (item.dialog === "approval") return STAGE_COLOR[approvalGroupOf(r)] ?? STAGE_COLOR.dropped;
  if (item.dialog === "editor") return r.editor_assigned_to ? EDITOR_COLOR[editorGroupOf(r)] ?? STAGE_COLOR.dropped : STAGE_COLOR.dropped;
  return r.perf_team_status === PERF_STATUS.REJECTED ? STAGE_COLOR.rejected : STAGE_COLOR.live;
}

/* ── Small UI pieces ────────────────────────────────────────────────────── */

const ghostButton =
  "rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-semibold text-slate-600 transition hover:border-brand-300 hover:text-brand-700 disabled:opacity-50";

const compactSelect =
  "h-[28px] rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-600 outline-none transition focus:border-brand-500";

// Month / Year: ticked values with a search box (components/SearchableFilter.jsx). Nothing ticked = all.
function MultiSelect({ label, allLabel, options, selected, onChange }) {
  return (
    <SearchableMultiSelect label={label} allLabel={allLabel} options={options} selected={selected} onChange={onChange}
      className="min-w-[150px]" highlightActive
      triggerClass="h-[30px] w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[10px] text-slate-600 outline-none focus:border-brand-500" />
  );
}

function Panel({ title, subtitle, actions, children, className = "mb-7" }) {
  return (
    <section className={`overflow-hidden rounded-[14px] border border-slate-200/80 bg-white shadow-[0_4px_18px_rgba(37,33,58,0.035)] ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-4 sm:px-5">
        <div>
          <h2 className="m-0 text-[12px] font-bold text-ink-800">{title}</h2>
          {subtitle && <p className="m-0 mt-1 text-[10px] text-slate-500">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/*
 * A sortable summary table. columns: [{ key, label, tip, value(summary) → number, format?, filter? }]
 * groups: [{ label, rows }]. A column with `filter` makes its numbers clickable (shows those profiles).
 */
function SummaryTable({ firstLabel, groups, columns, onDrill, minWidth = 960 }) {
  const computed = useMemo(() => groups.map((g) => ({ ...g, summary: summarize(g.rows) })), [groups]);
  const allRows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const total = useMemo(() => summarize(allRows), [allRows]);
  // Click a column name to sort (opens by Submitted, highest first). The Total row stays last.
  const { sort, toggle, sortedRows: sorted } = useTableSort(computed, (g, key) => {
    if (key === "__label") return g.label;
    const col = columns.find((c) => c.key === key);
    return col ? col.value(g.summary) : null;
  }, { key: "submitted", direction: "desc" });
  const show = (col, s) => (col.format ? col.format(col.value(s), s) : col.value(s));

  const cell = (col, rows, s, label) => {
    const text = show(col, s);
    if (!col.filter) return text;
    const matching = rows.filter(col.filter);
    if (!matching.length) return <span className="text-slate-300">–</span>;
    return (
      <button type="button" className="rounded px-1.5 font-semibold text-brand-700 transition hover:bg-brand-50" onClick={() => onDrill(`${label} · ${col.label}`, matching)}>
        {text}
      </button>
    );
  };

  return (
    <>
      <div className="overflow-x-auto px-4 sm:px-5">
        <table className="w-full border-collapse text-center text-[11px]" style={{ minWidth }}>
          <thead>
            <tr className="bg-brand-50/80 text-[10px] font-semibold text-slate-600 [&>th:first-child]:rounded-l-lg [&>th:last-child]:rounded-r-lg">
              <SortableTh sortKey="__label" sort={sort} onToggle={toggle} align="center" className="whitespace-nowrap px-3 py-2 text-center">
                {firstLabel}
              </SortableTh>
              {columns.map((c) => (
                <SortableTh key={c.key} sortKey={c.key} sort={sort} onToggle={toggle} align="center" title={c.tip}
                  className="px-3 py-2 text-center leading-tight">
                  {c.label}
                </SortableTh>
              ))}
            </tr>
          </thead>
          <tbody>
            {!groups.length && (
              <tr>
                <td colSpan={columns.length + 1} className="px-5 pb-8 pt-4 text-center text-[11px] text-slate-500">No profiles for this filter.</td>
              </tr>
            )}
            {sorted.map((g) => (
              <tr key={g.label} className="transition even:bg-slate-50/80 hover:bg-brand-50/50">
                <td className="whitespace-nowrap px-3 py-2 font-semibold text-ink-800">{g.label}</td>
                {columns.map((c) => (
                  <td key={c.key} className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700">{cell(c, g.rows, g.summary, g.label)}</td>
                ))}
              </tr>
            ))}
            {groups.length > 0 && (
              <tr className="border-t border-slate-200 font-bold">
                <td className="px-3 py-2.5 text-ink-800">Total</td>
                {columns.map((c) => (
                  <td key={c.key} className="whitespace-nowrap px-3 py-2.5 tabular-nums text-ink-800">{cell(c, allRows, total, "Total")}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="h-5" />
    </>
  );
}

// CSV of a breakdown (same rows and columns as its table view, plus the Total row).
function exportBreakdown(csvName, firstLabel, groups, columns) {
  const show = (col, s) => (col.format ? col.format(col.value(s), s) : col.value(s));
  const lines = groups
    .map((g) => ({ label: g.label, summary: summarize(g.rows) }))
    .sort((a, b) => b.summary.submitted - a.summary.submitted)
    .map((g) => [g.label, ...columns.map((c) => show(c, g.summary))]);
  const total = summarize(groups.flatMap((g) => g.rows));
  downloadCsv(csvName, [firstLabel, ...columns.map((c) => c.label)], [...lines, ["Total", ...columns.map((c) => show(c, total))]]);
}

/*
 * Chart view of a breakdown: one row per group with ONE stacked bar for the approval stages
 * (bar length = profiles submitted, so groups compare at a glance), then a few key numbers.
 * Exact counts per stage are in the hover tooltip, a click on a segment, and the Table view.
 */
// Colour code per approval stage: light tints, the same hue family as the status badges.
// The count printed inside each segment (dark text of the same hue) keeps them readable.
const STAGE_COLOR = {
  with_poc:     { bg: "bg-amber-400",   text: "text-amber-950",   soft: "bg-amber-50 text-amber-800 ring-amber-200" },
  sent:         { bg: "bg-violet-400",  text: "text-violet-950",  soft: "bg-violet-50 text-violet-800 ring-violet-200" },
  waiting_live: { bg: "bg-sky-400",     text: "text-sky-950",     soft: "bg-sky-50 text-sky-800 ring-sky-200" },
  live:         { bg: "bg-emerald-400", text: "text-emerald-950", soft: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  rejected:     { bg: "bg-rose-400",    text: "text-rose-950",    soft: "bg-rose-50 text-rose-800 ring-rose-200" },
  dropped:      { bg: "bg-slate-400",   text: "text-slate-900",   soft: "bg-slate-100 text-slate-700 ring-slate-200" },
};
// Editor stages reuse the same hues: To do amber, In progress sky, Sent for approval violet, Completed green.
const EDITOR_COLOR = {
  pending:   STAGE_COLOR.with_poc,
  wip:       STAGE_COLOR.waiting_live,
  with_lead: STAGE_COLOR.sent,
  closed:    STAGE_COLOR.live,
  dropped:   STAGE_COLOR.dropped,
};

// What a stacked bar is split by: approval stages (Category, Team progress) or editor stages (Editors).
const APPROVAL_BARS = {
  groups: APPROVAL_GROUPS, colors: STAGE_COLOR, groupOf: approvalGroupOf,
  count: (s, key) => s.approval[key], totalHeader: "Profiles submitted", header: "By approval stage",
};
const EDITOR_BARS = {
  groups: EDITOR_GROUPS, colors: EDITOR_COLOR, groupOf: editorGroupOf,
  count: (s, key) => s.editor[key], totalHeader: "Assigned", header: "By editing stage",
};


function StageLegend({ bars }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-4 text-[10px] text-slate-500 sm:px-5">
      {bars.groups.map((g) => (
        <span key={g.key} className="inline-flex items-center gap-1.5" title={g.tip}>
          <span className={`inline-block h-3 w-3 rounded-[3px] ${bars.colors[g.key].bg}`} aria-hidden="true" />
          {g.label}
        </span>
      ))}
    </div>
  );
}

function StageBars({ bars, firstLabel, groups, columns, onDrill }) {
  const grouped = useMemo(
    () => groups.map((g) => ({ ...g, summary: summarize(g.rows) })).sort((a, b) => b.summary.submitted - a.summary.submitted),
    [groups]
  );
  const allRows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const total = useMemo(() => summarize(allRows), [allRows]);
  // Click a column name to sort (the bar column sorts by its total). The Total row stays last.
  const { sort, toggle, sortedRows: computed } = useTableSort(grouped, (g, key) => {
    if (key === "__label") return g.label;
    if (key === "__total") return g.summary.submitted;
    const col = columns.find((c) => c.key === key);
    return col ? col.value(g.summary) : null;
  });
  const max = Math.max(1, ...computed.map((g) => g.summary.submitted));
  const show = (col, s) => (col.format ? col.format(col.value(s), s) : col.value(s));

  const row = (label, rows, s, isTotal) => (
    <tr key={label} className={isTotal ? "border-t border-slate-200 font-bold" : "transition even:bg-slate-50/80 hover:bg-brand-50/50"}>
      <td className={`whitespace-nowrap px-3 py-2 text-left ${isTotal ? "text-ink-800" : "font-semibold text-ink-800"}`}>{label}</td>
      <td className="whitespace-nowrap px-3 py-2 text-center text-[11px] font-bold tabular-nums text-ink-800">{s.submitted}</td>
      <td className="w-[44%] min-w-[260px] px-3 py-2">
        <div className="flex items-center">
          <div className="flex h-5 gap-[2px]" style={{ width: `${isTotal ? 100 : (s.submitted / max) * 100}%` }}>
            {bars.groups.map((g) => {
              const n = bars.count(s, g.key);
              if (!n) return null;
              return (
                <button
                  key={g.key}
                  type="button"
                  title={`${g.label}: ${n} (${pct(n, s.submitted)})`}
                  aria-label={`${label}, ${g.label}: ${n}`}
                  onClick={() => onDrill(`${label} · ${g.label}`, rows.filter((r) => bars.groupOf(r) === g.key))}
                  className={`flex h-full min-w-[20px] items-center justify-center rounded-[4px] text-[10px] font-bold tabular-nums transition hover:opacity-85 ${bars.colors[g.key].bg} ${bars.colors[g.key].text}`}
                  style={{ flexGrow: n, flexBasis: 0 }}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      </td>
      {columns.map((c) => (
        <td key={c.key} className="whitespace-nowrap px-3 py-2 text-center tabular-nums text-slate-700">{show(c, s)}</td>
      ))}
    </tr>
  );

  return (
    <div className="overflow-x-auto px-4 pb-5 sm:px-5">
      <table className="w-full min-w-[720px] border-collapse text-[11px]">
        <thead>
          <tr className="bg-brand-50/80 text-[10px] font-semibold text-slate-600 [&>th:first-child]:rounded-l-lg [&>th:last-child]:rounded-r-lg">
            <SortableTh sortKey="__label" sort={sort} onToggle={toggle} className="px-3 py-2 text-left">{firstLabel}</SortableTh>
            <SortableTh sortKey="__total" sort={sort} onToggle={toggle} align="center" className="px-3 py-2 text-center">{bars.totalHeader}</SortableTh>
            <SortableTh sortKey="__total" sort={sort} onToggle={toggle} className="px-3 py-2 text-left" title="The bar splits the total by stage; its length compares rows.">{bars.header}</SortableTh>
            {columns.map((c) => (
              <SortableTh key={c.key} sortKey={c.key} sort={sort} onToggle={toggle} align="center" title={c.tip} className="px-3 py-2 text-center leading-tight">{c.label}</SortableTh>
            ))}
          </tr>
        </thead>
        <tbody>
          {!groups.length && (
            <tr>
              <td colSpan={columns.length + 3} className="px-5 pb-8 pt-4 text-center text-[11px] text-slate-500">No profiles for this filter.</td>
            </tr>
          )}
          {computed.map((g) => row(g.label, g.rows, g.summary, false))}
          {groups.length > 0 && row("Total", allRows, total, true)}
        </tbody>
      </table>
    </div>
  );
}

// A breakdown panel with a Chart / Table switch (chart is the default when the panel has one).
function BreakdownPanel({ title, subtitle, className, firstLabel, groups, tableColumns, chartColumns, bars = APPROVAL_BARS, onDrill, csvName, minWidth }) {
  const [view, setView] = useState(chartColumns ? "chart" : "table");
  return (
    <Panel
      className={className}
      title={title}
      subtitle={subtitle}
      actions={
        <>
          {chartColumns && (
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="tablist" aria-label={`${title} view`}>
              {["chart", "table"].map((v) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => setView(v)}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-semibold capitalize transition ${view === v ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="rounded-md px-2 py-1 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-brand-700" onClick={() => exportBreakdown(csvName, firstLabel, groups, tableColumns)}>
            Export CSV
          </button>
        </>
      }
    >
      {view === "chart" && chartColumns ? (
        <>
          <StageLegend bars={bars} />
          <StageBars bars={bars} firstLabel={firstLabel} groups={groups} columns={chartColumns} onDrill={onDrill} />
        </>
      ) : (
        <SummaryTable firstLabel={firstLabel} groups={groups} columns={tableColumns} onDrill={onDrill} minWidth={minWidth} />
      )}
    </Panel>
  );
}

function ProfilesDialog({ title, rows, onClose }) {
  // Click a column name to sort; sorted before paging.
  const { sort, toggle, sortedRows } = useTableSort(rows, (r, key) => {
    if (key === "category") return categoryOf(r);
    if (key === "poc") return pocOf(r);
    // Date is "2026-11-24" or "Jan-2026": sort both by year, month, then day.
    if (key === "date") {
      const { year, month } = dateParts(r.date);
      return year ? `${year}-${month}-${String(r.date).slice(8, 10) || "00"}` : r.date;
    }
    if (key === "amount") return r.amount === "" || r.amount == null ? null : Number(r.amount);
    if (key === "editor_status") return editorLabel(r);
    if (key === "perf_team_status") return perfLabel(r);
    return r[key];
  });
  const pager = usePagination(sortedRows, (r) => r.id);
  const scroll = useVisibleRows([pager.pageRows]); // 5 rows in view, the other 5 scroll
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="flex max-h-[88dvh] w-[min(900px,100%)] flex-col overflow-hidden rounded-[15px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(12,22,45,0.25)]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-extrabold text-ink-800">{title}</h2>
            <div className="mt-1 text-[11px] text-slate-500">{rows.length} {rows[0]?.video_no ? "ad video" : "profile"}{rows.length === 1 ? "" : "s"}</div>
          </div>
          <button type="button" className={ghostButton} onClick={onClose}>Close</button>
        </div>
        <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto px-5 py-3">
          <table className="w-full min-w-[760px] border-collapse text-center text-[11px]">
            <thead>
              <tr className="bg-brand-50/80 text-[10px] font-semibold text-slate-600 [&>th:first-child]:rounded-l-lg [&>th:last-child]:rounded-r-lg [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-[#f5f3ff]">
                <SortableTh sortKey="influencer_name" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Profile</SortableTh>
                <SortableTh sortKey="date" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Date</SortableTh>
                <SortableTh sortKey="category" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Category</SortableTh>
                <SortableTh sortKey="poc" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">POC</SortableTh>
                <SortableTh sortKey="approval_status" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Approval</SortableTh>
                <SortableTh sortKey="editor_status" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Editor</SortableTh>
                <SortableTh sortKey="perf_team_status" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Perf</SortableTh>
                <SortableTh sortKey="amount" sort={sort} onToggle={toggle} align="center" className="px-2 py-1.5">Total cost</SortableTh>
              </tr>
            </thead>
            <tbody>
              {pager.pageRows.map((r) => (
                <tr key={r.id} className="even:bg-slate-50/80 hover:bg-brand-50/50">
                  <td className="px-2 py-1.5 font-semibold text-ink-800">{r.influencer_name}{r.video_no ? ` · Ad Video ${r.video_no}` : ""}</td>
                  <td className="px-2 py-1.5 text-slate-600">{r.date || "—"}</td>
                  <td className="px-2 py-1.5 text-slate-600">{categoryOf(r)}</td>
                  <td className="px-2 py-1.5 text-slate-600">{pocOf(r)}</td>
                  <td className="px-2 py-1.5"><Badge status={r.approval_status} /></td>
                  <td className="px-2 py-1.5"><Badge status={editorLabel(r)} /></td>
                  <td className="px-2 py-1.5"><Badge status={perfLabel(r)} /></td>
                  <td className="px-2 py-1.5 text-slate-700">{money(r.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination pager={pager} label={rows[0]?.video_no ? "ad videos" : "profiles"} />
      </div>
    </div>
  );
}

/* ── Column sets, in pipeline order: count → stages → outcomes → cost ──── */

const approvalColumn = (key) => {
  const g = APPROVAL_GROUPS.find((x) => x.key === key);
  return { key: g.key, label: g.label, tip: g.tip, value: (s) => s.approval[g.key], filter: (r) => approvalGroupOf(r) === g.key };
};

const submittedColumn = {
  key: "submitted", label: "Profiles submitted", tip: "Every campaign in the period, any approval status.",
  value: (s) => s.submitted, filter: () => true,
};
const livePctColumn = {
  key: "livePct", label: "Live rate", tip: "Live ÷ (Approved + Live).",
  value: (s) => (s.approved ? s.live / s.approved : null),
  format: (_, s) => pct(s.live, s.approved),
};
const approvedCostColumn = {
  key: "approvedAmount", label: "Approved profile total cost", tip: "Influencer fee + agency fee + other cost, for Approved + Live profiles.",
  value: (s) => s.approvedAmount, format: money,
};
const liveCostColumn = {
  key: "liveAmount", label: "Live profile total cost", tip: "Influencer fee + agency fee + other cost, for Live profiles.",
  value: (s) => s.liveAmount, format: money,
};

const CATEGORY_COLUMNS = [
  submittedColumn,
  approvalColumn("with_poc"),
  approvalColumn("sent"),
  approvalColumn("waiting_live"),
  approvalColumn("live"),
  livePctColumn,
  approvalColumn("rejected"),
  approvalColumn("dropped"),
  approvedCostColumn,
  liveCostColumn,
];

const POC_COLUMNS = [
  submittedColumn,
  approvalColumn("with_poc"),
  approvalColumn("sent"),
  approvalColumn("waiting_live"),
  approvalColumn("live"),
  {
    key: "editorAssigned", label: "Editor assigned", tip: "Of the Approved + Live profiles, how many have an editor on at least one ad video.",
    value: (s) => s.editorAssigned, filter: (r) => isApproved(r) && hasEditor(r),
  },
  {
    key: "adsLive", label: "Ads live", tip: "Profiles with at least one ad video whose perf status is Live.",
    value: (s) => s.adsLive, filter: (r) => isAdsLive(r),
  },
  approvalColumn("rejected"),
  approvalColumn("dropped"),
  approvedCostColumn,
  liveCostColumn,
];

const adsLiveColumn = {
  key: "adsLive", label: "Ads live", tip: "Profiles with at least one ad video whose perf status is Live.",
  value: (s) => s.adsLive, filter: (r) => isAdsLive(r),
};
const CATEGORY_CHART_COLUMNS = [approvalColumn("live"), livePctColumn, approvedCostColumn, liveCostColumn];
const POC_CHART_COLUMNS = [approvalColumn("live"), livePctColumn, adsLiveColumn, approvedCostColumn, liveCostColumn];

const EDITOR_COLUMNS = [
  { key: "submitted", label: "Assigned", tip: "Ad videos assigned to this editor.", value: (s) => s.submitted, filter: () => true },
  ...EDITOR_GROUPS.map((g) => ({
    key: g.key, label: g.label, tip: g.tip,
    value: (s) => s.editor[g.key], filter: (r) => editorGroupOf(r) === g.key,
  })),
];

const EDITOR_CHART_COLUMNS = [
  {
    key: "doneRate", label: "Completion rate", tip: "Completed ÷ Assigned.",
    value: (s) => (s.submitted ? s.editor.closed / s.submitted : null),
    format: (_, s) => pct(s.editor.closed, s.submitted),
  },
];

const groupBy = (rows, labelOf) => {
  const map = new Map();
  for (const r of rows) {
    const label = labelOf(r);
    if (!map.has(label)) map.set(label, []);
    map.get(label).push(r);
  }
  return [...map.entries()].map(([label, list]) => ({ label, rows: list }));
};

/* ── Page ───────────────────────────────────────────────────────────────── */

export default function PipelineSummary() {
  const { user } = useAuth();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshedAt, setRefreshedAt] = useState(null);

  // page filters: campaign month and year only
  const [months, setMonths] = useState([]);
  const [years, setYears] = useState([CURRENT_YEAR]);

  // Needs Action filters
  const [daysFilter, setDaysFilter] = useState("all"); // all | 3 | 7 | 14
  const [stageFilters, setStageFilters] = useState([]);
  const [actorFilters, setActorFilters] = useState([]);

  const [drill, setDrill] = useState(null); // { title, rows }
  const [dialog, setDialog] = useState(null); // { type, campaign }

  // Month / Year are filtered on the server: changing them loads that period again. With exactly one
  // month and one year picked, the month before is loaded too, for the "vs previous month" figures
  // (the rows are narrowed again below, so the extra rows never show in the tables).
  const serverPeriod = useMemo(() => {
    if (months.length !== 1 || years.length !== 1) return { years, months };
    let m = Number(months[0]) - 1;
    let y = Number(years[0]);
    if (m === 0) { m = 12; y -= 1; }
    return { years: [...new Set([years[0], String(y)])], months: [...new Set([months[0], String(m).padStart(2, "0")])] };
  }, [months, years]);
  const periodKey = JSON.stringify(serverPeriod);
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++latestLoad.current;
    setLoading(true);
    setError("");
    try {
      const data = await getPipelineSummary(JSON.parse(periodKey));
      if (requestId !== latestLoad.current) return; // an older period answered late
      setRows(data);
      setRefreshedAt(new Date());
    } catch (err) {
      if (requestId === latestLoad.current) setError(err instanceof Error ? err.message : "Pipeline summary could not be loaded.");
    } finally {
      if (requestId === latestLoad.current) setLoading(false);
    }
  }, [periodKey]);

  useEffect(() => { load(); }, [load]);

  const monthOptions = useMemo(() => MONTHS.map(([value, label]) => ({ value, label })), []);
  // Last 5 years (+ any picked): the loaded rows only hold the picked period, so they cannot list the years.
  const yearOptions = useMemo(
    () =>
      [...new Set([...Array.from({ length: 5 }, (_, i) => String(Number(CURRENT_YEAR) - i)), ...years])]
        .sort((a, b) => b.localeCompare(a))
        .map((y) => ({ value: y, label: y })),
    [years]
  );

  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        const { year, month } = dateParts(r.date);
        return (!months.length || months.includes(month)) && (!years.length || years.includes(year));
      }),
    [rows, months, years]
  );

  const summary = useMemo(() => summarize(filtered), [filtered]);

  // Change from the previous month, only when exactly one month and one year are selected.
  const previous = useMemo(() => {
    if (months.length !== 1 || years.length !== 1) return null;
    let m = Number(months[0]) - 1;
    let y = Number(years[0]);
    if (m === 0) { m = 12; y -= 1; }
    const pm = String(m).padStart(2, "0");
    const py = String(y);
    const prevRows = rows.filter((r) => {
      const { year, month } = dateParts(r.date);
      return year === py && month === pm;
    });
    return { label: MONTHS[m - 1][1].slice(0, 3), summary: summarize(prevRows) };
  }, [rows, months, years]);

  const threshold = daysFilter === "all" ? DEFAULT_STUCK_DAYS : Number(daysFilter);

  const allItems = useMemo(() => needsActionItems(filtered), [filtered]);
  const stageOptions = useMemo(() => [...new Set(allItems.map((i) => i.stage))].sort(), [allItems]);
  const actorOptions = useMemo(() => [...new Set(allItems.map((i) => i.actor))].sort((a, b) => a.localeCompare(b)), [allItems]);

  const items = useMemo(() => {
    return allItems
      .filter((i) => daysFilter === "all" || (i.days ?? 0) > threshold)
      .filter((i) => !stageFilters.length || stageFilters.includes(i.stage))
      .filter((i) => !actorFilters.length || actorFilters.includes(i.actor))
      .sort((a, b) => (b.days ?? -1) - (a.days ?? -1));
  }, [allItems, daysFilter, threshold, stageFilters, actorFilters]);
  // 10 rows a page (client side); back to page 1 when the filters change.
  // Click a column name to sort; sorted before paging. Unsorted = Days waiting, highest first.
  const itemsSort = useTableSort(items, (i, key) => (key === "profile" ? i.row.influencer_name : i[key]));
  const itemsPager = usePagination(itemsSort.sortedRows, (item) => item.key);
  const itemsScroll = useVisibleRows([itemsPager.pageRows]); // 5 rows in view, the other 5 scroll



  const pipelineRows = useMemo(() => filtered.filter(inApprovalPipeline), [filtered]);
  const stuckCount = useMemo(
    () => pipelineRows.filter((r) => (daysSince(r.approval_since) ?? 0) > threshold).length,
    [pipelineRows, threshold]
  );

  const categoryGroups = useMemo(() => groupBy(filtered, categoryOf), [filtered]);
  const pocGroups = useMemo(() => groupBy(filtered, pocOf), [filtered]);
  const editorGroups = useMemo(() => groupBy(filtered.flatMap(videoRows).filter((r) => r.editor_assigned_to), (r) => r.editor_assigned_to), [filtered]);

  const openDrill = useCallback((title, list) => setDrill({ title, rows: list }), []);

  function resetFilters() {
    setMonths([]);
    setYears([CURRENT_YEAR]);
  }

  async function openDialog(item) {
    try {
      const campaign = await getPipelineCampaign(item.row.campaign_id ?? item.row.id);
      setDialog({ type: item.dialog, campaign, videoId: item.row.video_id ?? null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Campaign could not be opened.");
    }
  }

  // Activities go through the Home endpoints; then the dialog and the summary are refreshed.
  // `activity` already carries any stage fields (e.g. "Live" → live_date + video_link).
  async function addApprovalActivity(activity) {
    const id = dialog.campaign.id;
    await addCampaignActivity(id, "approval", activity);
    const fresh = await getPipelineCampaign(id);
    setDialog((d) => (d ? { ...d, campaign: fresh } : d));
    load();
  }

  async function addStatusActivity(activity) {
    const id = dialog.campaign.id;
    await addAdVideoActivity(dialog.videoId, dialog.type, activity);
    const fresh = await getPipelineCampaign(id);
    setDialog((d) => (d ? { ...d, campaign: fresh } : d));
    load();
  }

  // Ads Name / Ads Code (perf dialog): the perf status stays the same.
  async function saveAds(ads) {
    const id = dialog.campaign.id;
    await updateAdVideoAds(dialog.videoId, ads);
    const fresh = await getPipelineCampaign(id);
    setDialog((d) => (d ? { ...d, campaign: fresh } : d));
    load();
  }

  const dialogVideo = dialog?.videoId ? dialog.campaign.ad_videos.find((v) => v.id === dialog.videoId) : null;

  const exportNeedsAction = () =>
    downloadCsv(
      "needs-action.csv",
      ["Profile", "Ad Video", "POC", "Stage", "Waiting on", "Waiting since", "Days waiting", "Times sent back"],
      itemsSort.sortedRows.map((i) => [i.row.influencer_name, i.row.video_no ?? "", pocOf(i.row), i.stage, i.actor, dateLabel(i.since), i.days ?? "", i.sentBack])
    );

  const delta = (key) => {
    if (!previous) return null;
    const diff = key(summary) - key(previous.summary);
    const cls = diff > 0 ? "text-emerald-600" : diff < 0 ? "text-rose-600" : "text-slate-400";
    return <span className={`text-[10px] font-semibold ${cls}`}>{diff > 0 ? "↑" : diff < 0 ? "↓" : "·"} {Math.abs(diff)} vs {previous.label}</span>;
  };

  const kpis = [
    {
      label: "Profiles submitted", tip: "Every campaign in the period, any approval status.", accent: "bg-brand-500",
      value: summary.submitted, sub: `${money(summary.totalAmount)} total cost`,
      delta: delta((s) => s.submitted), rows: filtered,
    },
    {
      label: "Approved", tip: "Approval = Approved or Live.", accent: "bg-emerald-400",
      value: summary.approved, sub: `${money(summary.approvedAmount)} total cost`,
      delta: delta((s) => s.approved), rows: filtered.filter(isApproved),
    },
    {
      label: "Live", tip: "Approval = Live (post is up). % = Live ÷ (Approved + Live).", accent: "bg-green-500",
      value: summary.live, sub: `${pct(summary.live, summary.approved)} of approved`,
      delta: delta((s) => s.live), rows: filtered.filter(isLive),
    },
    {
      label: "In approval pipeline", tip: `Approval = Pending, Changes Requested or Sent for approval. Stuck = waiting more than ${threshold} days.`,
      accent: "bg-amber-400",
      value: summary.pipeline, sub: `${stuckCount} stuck > ${threshold} days`,
      delta: delta((s) => s.pipeline), rows: pipelineRows,
    },
    {
      label: "Dropped / Rejected", tip: "Approval = Dropped or Rejected.", accent: "bg-rose-400",
      value: summary.approval.dropped + summary.approval.rejected,
      sub: `${summary.approval.dropped} dropped · ${summary.approval.rejected} rejected · ${summary.droppedAfterApproval} after approval`,
      delta: delta((s) => s.approval.dropped + s.approval.rejected),
      rows: filtered.filter((r) => ["dropped", "rejected"].includes(approvalGroupOf(r))),
    },
  ];

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1400px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-5 md:pb-8">
      {/* Header + period filter */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-brand-600">Campaign analytics</div>
          <h1 className="mb-1 mt-1 text-[17px] font-bold tracking-[-0.3px] text-ink-800 md:text-[19px]">Pipeline Summary</h1>
          <p className="m-0 max-w-[720px] text-[11px] leading-snug text-slate-500">
            Where every campaign stands, and who has to act next. Filtered by campaign month, not live date.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <MultiSelect label="Month" allLabel="All months" options={monthOptions} selected={months} onChange={setMonths} />
          <MultiSelect label="Year" allLabel="All years" options={yearOptions} selected={years} onChange={setYears} />
          <button type="button" className={ghostButton} onClick={resetFilters}>Reset</button>
          <button type="button" className={ghostButton} onClick={load} disabled={loading}>
            {loading ? "Refreshing…" : "↻ Refresh"}
          </button>
        </div>
      </div>
      {refreshedAt && (
        <div className="-mt-2 mb-4 text-right text-[10px] text-slate-400">
          Last refreshed {refreshedAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700" role="alert">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="mb-7 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((k) => (
          <button
            key={k.label}
            type="button"
            title={k.tip}
            onClick={() => setDrill({ title: k.label, rows: k.rows })}
            className="group relative flex flex-col gap-1.5 overflow-hidden rounded-[12px] border border-slate-200/80 bg-white px-4 pb-3 pt-4 text-left shadow-[0_4px_18px_rgba(37,33,58,0.035)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(37,33,58,0.08)]"
          >
            <span className={`absolute inset-x-0 top-0 h-[3px] ${k.accent}`} aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
              {k.label}
            </span>
            <span className="text-[20px] font-extrabold leading-none tracking-tight text-ink-800">{loading && !rows.length ? "…" : k.value}</span>
            <span className="text-[10px] leading-snug text-slate-500">{k.sub}</span>
            {k.delta}
          </button>
        ))}
      </div>

      <BreakdownPanel
        className="mb-7"
        title="Category"
        subtitle="Each bar is one category: its length is profiles submitted, its segments the approval stages."
        firstLabel="Category"
        groups={categoryGroups}
        tableColumns={CATEGORY_COLUMNS}
        chartColumns={CATEGORY_CHART_COLUMNS}
        onDrill={openDrill}
        csvName="pipeline-by-category.csv"
      />

      <BreakdownPanel
        className="mb-7"
        title="Team progress"
        subtitle="Each bar is one POC. Switch to Table for every count, including Editor assigned."
        firstLabel="POC"
        groups={pocGroups}
        tableColumns={POC_COLUMNS}
        chartColumns={POC_CHART_COLUMNS}
        onDrill={openDrill}
        csvName="pipeline-by-poc.csv"
        minWidth={1040}
      />

      <BreakdownPanel
        className="mb-7"
        title="Editors"
        subtitle="Each bar is one editor: its length is ad videos assigned, its segments the editing stages."
        firstLabel="Editor"
        groups={editorGroups}
        tableColumns={EDITOR_COLUMNS}
        chartColumns={EDITOR_CHART_COLUMNS}
        bars={EDITOR_BARS}
        onDrill={openDrill}
        csvName="pipeline-by-editor.csv"
        minWidth={460}
      />

      {/* Needs Action */}
      <Panel
        title="Needs Action"
        subtitle={`${items.length} open action${items.length === 1 ? "" : "s"}, longest wait first. Click a row to update it.`}
        actions={
          <>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="Days waiting">
              {[["all", "All"], ["3", "> 3 days"], ["7", "> 7 days"], ["14", "> 14 days"]].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={daysFilter === value}
                  onClick={() => setDaysFilter(value)}
                  className={`rounded-md px-2.5 py-1 text-[10px] font-semibold transition ${daysFilter === value ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <SearchableMultiSelect label="Stage" showLabel={false} selected={stageFilters} onChange={setStageFilters} allLabel="All stages"
              options={stageOptions} triggerClass={compactSelect} />
            <SearchableMultiSelect label="Waiting on" showLabel={false} selected={actorFilters} onChange={setActorFilters} allLabel="Waiting on: everyone"
              options={actorOptions} triggerClass={compactSelect} />
            <button type="button" className="rounded-md px-2 py-1 text-[10px] font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-brand-700" onClick={exportNeedsAction}>
              Export CSV
            </button>
          </>
        }
      >
        <>
          <div ref={itemsScroll.ref} style={itemsScroll.style} className="overflow-x-auto px-4 pb-5 sm:px-5">
            <table className="w-full min-w-[760px] border-collapse text-center text-[11px]">
              <thead>
                <tr className="bg-brand-50/80 text-[10px] font-semibold text-slate-600 [&>th:first-child]:rounded-l-lg [&>th:last-child]:rounded-r-lg [&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-[#f5f3ff]">
                  <SortableTh sortKey="profile" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2">Profile</SortableTh>
                  <SortableTh sortKey="stage" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2">Stage</SortableTh>
                  <SortableTh sortKey="actor" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2">Waiting on</SortableTh>
                  <SortableTh sortKey="since" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2">Waiting since</SortableTh>
                  <SortableTh sortKey="days" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2" title="Today minus Waiting since, in whole days.">Days waiting</SortableTh>
                  <SortableTh sortKey="sentBack" sort={itemsSort.sort} onToggle={itemsSort.toggle} align="center" className="px-3 py-2" title="Times this stage was sent back (Changes Requested; editor also Sent for approval → WIP; perf Rejected).">Times sent back</SortableTh>
                </tr>
              </thead>
              <tbody>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 pb-8 pt-4 text-center text-[11px] text-slate-500">
                      {allItems.length ? "Nothing matches these filters." : "No profiles for this filter."}
                    </td>
                  </tr>
                )}
                {itemsPager.pageRows.map((i) => {
                  const over = (i.days ?? 0) > threshold;
                  return (
                    <tr
                      key={i.key}
                      className="cursor-pointer transition even:bg-slate-50/80 hover:bg-brand-50/50"
                      onClick={() => openDialog(i)}
                      title="Open this profile's status dialog"
                    >
                      <td className="px-3 py-2">
                        <div className="font-semibold text-ink-800">{i.row.influencer_name}</div>
                        <div className="text-[10px] text-slate-400">{i.label ? `${i.label} · ` : ""}POC · {pocOf(i.row)}</div>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-semibold ring-1 ${toneOf(i).soft}`}>{i.stage}</span>
                      </td>
                      <td className="px-3 py-2 text-slate-700">{i.actor}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-500">{dateLabel(i.since)}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex min-w-[42px] justify-center rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${over ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200" : "text-slate-700"}`}>
                          {i.days ?? "—"}{i.days != null ? "d" : ""}
                        </span>
                      </td>
                      <td className="px-3 py-2 tabular-nums text-slate-700">{i.sentBack ? i.sentBack : <span className="text-slate-300">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination pager={itemsPager} label="profiles" />
        </>
      </Panel>

      {drill && <ProfilesDialog title={drill.title} rows={drill.rows} onClose={() => setDrill(null)} />}

      {dialog?.type === "approval" && (
        <ApprovalDialog
          campaign={dialog.campaign}
          user={user}
          onClose={() => setDialog(null)}
          onAddActivity={addApprovalActivity}
        />
      )}
      {dialogVideo && (
        <EditorStatusActivityDialog
          campaign={dialogVideo}
          config={STATUS_DIALOG_CONFIG[dialog.type]}
          workflowKey={dialog.type}
          user={user}
          onClose={() => setDialog(null)}
          onAdd={addStatusActivity}
          onSaveAds={saveAds}
        />
      )}
    </section>
  );
}
