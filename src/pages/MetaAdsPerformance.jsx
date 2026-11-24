import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getMetaAdsPerformance } from "../utils/api";

const MONTHS = [
  ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
  ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
  ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];

// Column definitions drive both the table and the CSV export.
const COLUMNS = [
  { key: "campaign_id", label: "Campaign ID", type: "text" },
  { key: "platform", label: "Platform", type: "platform" },
  { key: "influencer_name", label: "Influencer Name", type: "text" },
  { key: "inf_live_date", label: "Inf Live Date", type: "date" },
  { key: "perf_live_date", label: "Perf Live Date", type: "date" },
  { key: "video_link", label: "Video Link", type: "link" },
  { key: "spends", label: "Spends", type: "money" },
  { key: "ctr", label: "CTR", type: "pct" },
  { key: "cpv", label: "CPV", type: "money2" },
  { key: "cpi", label: "CPI", type: "money2" },
  { key: "cpr", label: "CPR", type: "money2" },
  { key: "cpla", label: "CPLA", type: "money2" },
  { key: "hook_pct", label: "Hook %", type: "pct" },
  { key: "hold_pct", label: "Hold %", type: "pct" },
  { key: "vtr25", label: "VTR 25%", type: "pct" },
  { key: "vtr50", label: "VTR 50%", type: "pct" },
  { key: "vtr100", label: "VTR 100%", type: "pct" },
];

const isLeftAligned = (type) => ["text", "date", "link", "platform"].includes(type);

function platformBadgeClass(platform) {
  switch (String(platform ?? "").toLowerCase()) {
    case "android": return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "ios": return "bg-slate-100 text-slate-700 ring-slate-300";
    default: return "bg-slate-100 text-slate-600 ring-slate-200";
  }
}

const displayDate = (value) => {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const money = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `₹${parsed.toLocaleString("en-IN")}` : "—";
};
const money2 = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `₹${parsed.toFixed(2)}` : "—";
};
const pct = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `${parsed.toFixed(2)}%` : "—";
};
const yearOf = (row) => String(row.inf_live_date ?? "").slice(0, 4);
const monthOf = (row) => String(row.inf_live_date ?? "").slice(5, 7);

function formatCell(row, column) {
  const value = row[column.key];
  switch (column.type) {
    case "date": return displayDate(value);
    case "money": return money(value);
    case "money2": return money2(value);
    case "pct": return pct(value);
    default: return value ?? "—";
  }
}

// Raw (unformatted) values for CSV so the file stays analysis-friendly.
function csvValue(row, column) {
  const value = row[column.key];
  if (value === null || value === undefined) return "";
  return String(value);
}
function csvEscape(value) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default function MetaAdsPerformance() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [yearFilter, setYearFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [nameFilter, setNameFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getMetaAdsPerformance();
      setRows(Array.isArray(data) ? data : []);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Meta Ads performance could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const yearOptions = useMemo(
    () => [...new Set(rows.map(yearOf).filter(Boolean))].sort((a, b) => b.localeCompare(a)),
    [rows]
  );

  const filteredRows = useMemo(() => {
    const term = nameFilter.trim().toLowerCase();
    return rows.filter((row) => {
      if (yearFilter && yearOf(row) !== yearFilter) return false;
      if (monthFilter && monthOf(row) !== monthFilter) return false;
      if (term && !String(row.influencer_name ?? "").toLowerCase().includes(term)) return false;
      return true;
    });
  }, [rows, yearFilter, monthFilter, nameFilter]);

  const hasActiveFilters = Boolean(yearFilter || monthFilter || nameFilter.trim());

  function resetFilters() {
    setYearFilter("");
    setMonthFilter("");
    setNameFilter("");
  }

  function exportCsv() {
    const header = COLUMNS.map((c) => csvEscape(c.label)).join(",");
    const lines = filteredRows.map((row) => COLUMNS.map((c) => csvEscape(csvValue(row, c))).join(","));
    const csv = [header, ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `meta-ads-performance-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  const selectClass = "h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";

  return (
    <section className="mx-auto min-h-[calc(100vh-155px)] w-full max-w-[1400px] px-3.5 py-[22px] text-ink-800 sm:px-5 md:px-[3.5%] md:py-7 md:pb-[42px]">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Campaign analytics</div>
          <h1 className="mb-[7px] mt-2 text-[19px] font-bold tracking-[-0.35px] text-ink-800 md:text-[22px]">Meta Ads Performance</h1>
          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">Paid amplification results per influencer video across Meta (Instagram &amp; Facebook).</p>
        </div>
        <span className="rounded-full border border-brand-100 bg-brand-50 px-[11px] py-2 text-[10px] font-bold tracking-wide text-brand-700">VIEW ONLY</span>
      </div>

      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] leading-relaxed text-rose-700" role="alert">{error}</div>}

      {/* Filters */}
      <section className="mb-4 overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(31,49,57,0.035)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-[14px] sm:px-5">
          <div className="text-[13px] font-bold text-slate-700">Filters</div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-slate-500">{filteredRows.length} record{filteredRows.length === 1 ? "" : "s"}</span>
            {hasActiveFilters && (
              <button type="button" className="h-[30px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50" onClick={resetFilters}>Reset</button>
            )}
            <button
              type="button"
              className="h-[30px] rounded-lg border border-brand-600 bg-brand-600 px-3 text-[10px] font-bold text-white transition hover:brightness-95 disabled:opacity-50"
              onClick={exportCsv}
              disabled={loading || filteredRows.length === 0}
            >
              ↓ Export CSV
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 sm:px-5">
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold text-slate-600">Year</span>
            <select className={selectClass} value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
              <option value="">All years</option>
              {yearOptions.map((year) => <option key={year} value={year}>{year}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold text-slate-600">Month</span>
            <select className={selectClass} value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)}>
              <option value="">All months</option>
              {MONTHS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[10px] font-bold text-slate-600">Influencer Name</span>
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
        <div className="px-4 pb-3 text-[10px] text-slate-400 sm:px-5">Month and year filter on Inf Live Date.</div>
      </section>

      {/* Table */}
      <section className="overflow-hidden rounded-[14px] border border-slate-200 bg-white shadow-[0_4px_18px_rgba(31,49,57,0.035)]">
        {loading ? (
          <div className="px-5 py-6 text-center text-[11px] text-slate-500">Loading Meta Ads performance…</div>
        ) : filteredRows.length === 0 ? (
          <div className="px-5 py-6 text-center text-[11px] text-slate-500">No records match the selected filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1400px] border-collapse whitespace-nowrap text-left text-[11px] [&_thead_th]:whitespace-normal [&_thead_th]:align-top [&_thead_th]:break-words">
              <thead>
                <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-[0.045em] text-slate-500">
                  {COLUMNS.map((column) => (
                    <th key={column.key} className={`px-3.5 py-3 ${isLeftAligned(column.type) ? "" : "text-right"}`}>{column.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, index) => (
                  <tr className="border-t border-slate-100 text-slate-600 transition even:bg-slate-50/50 hover:bg-brand-50/40" key={`${row.influencer_name}-${index}`}>
                    {COLUMNS.map((column) => {
                      if (column.type === "link") {
                        return (
                          <td key={column.key} className="px-3.5 py-3">
                            {row.video_link ? (
                              <a className="font-bold text-brand-600 underline-offset-2 hover:underline" href={row.video_link} target="_blank" rel="noopener noreferrer">View</a>
                            ) : "—"}
                          </td>
                        );
                      }
                      if (column.type === "platform") {
                        return (
                          <td key={column.key} className="px-3.5 py-3">
                            <span className={`inline-block rounded-md px-2 py-1 text-[9px] font-bold ring-1 ring-inset ${platformBadgeClass(row.platform)}`}>{row.platform || "—"}</span>
                          </td>
                        );
                      }
                      const emphasis = column.key === "spends"
                        ? "font-semibold text-slate-800"
                        : column.key === "influencer_name"
                          ? "font-bold text-slate-700"
                          : "";
                      return (
                        <td key={column.key} className={`px-3.5 py-3 ${isLeftAligned(column.type) ? "" : "text-right tabular-nums"} ${emphasis}`}>
                          {formatCell(row, column)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
