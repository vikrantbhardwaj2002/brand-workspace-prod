import React, { useEffect, useMemo, useRef, useState } from "react";
import { dateParts } from "../utils/dateParts";

/*
 * CustomFilter — a self-contained, plug-and-play campaign filter.
 *
 *   import CustomFilter from "./components/CustomFilter";
 *
 *   const [filtered, setFiltered] = useState([]);
 *   <CustomFilter campaigns={campaigns} onChange={setFiltered} />
 *
 * Props:
 *   campaigns  : array of campaign records (the full, unfiltered dataset)
 *   onChange   : (filteredCampaigns) => void   // called whenever the selection changes
 *
 * Everything it needs (styles, markup, logic) lives in this one file.
 * All CSS is scoped under `.custom-filter`, so it never leaks into or depends on other components.
 */

// Multi-select filters: key = internal id, field = campaign property, all = "show all" label.
const MULTI_FILTERS = [
  { key: "category", field: "category", label: "Category", all: "All categories", primary: true },
  { key: "poc", field: "poc", label: "POC", all: "All POCs" },
  { key: "service", field: "services", label: "Service", all: "All services" },
  { key: "platform", field: "platform", label: "Platform", all: "All platforms" },
  { key: "tier", field: "influencer_tier", label: "Influencer tier", all: "All tiers" },
  { key: "agency", field: "agency_source", label: "Agency source", all: "All agencies" },
  { key: "region", field: "region", label: "Region", all: "All regions" },
  { key: "influencerCity", field: "influencer_city", label: "Influencer city", all: "All cities" },
  { key: "contentType", field: "content_type", label: "Content type", all: "All content types" },
  { key: "language", field: "influencer_language", label: "Influencer language", all: "All languages" },
  { key: "gender", field: "influencer_gender", label: "Influencer gender", all: "All" },
  { key: "cohort", field: "cohort", label: "Cohort", all: "All cohorts" },
  { key: "niche", field: "niche", label: "Niche", all: "All niches" },
  { key: "approval", field: "approval_status", label: "Approval status", all: "All approval statuses" },
];

const MONTHS = [
  ["01", "January"], ["02", "February"], ["03", "March"], ["04", "April"],
  ["05", "May"], ["06", "June"], ["07", "July"], ["08", "August"],
  ["09", "September"], ["10", "October"], ["11", "November"], ["12", "December"],
];

const emptySelections = () => Object.fromEntries(MULTI_FILTERS.map((f) => [f.key, []]));

// Distinct, sorted, non-empty values for a field (accessor can be a key or a function).
function uniqueValues(rows, accessor) {
  const get = typeof accessor === "function" ? accessor : (row) => row[accessor];
  return [...new Set(rows.map(get).map((v) => (v == null ? "" : String(v))).filter((v) => v !== ""))]
    .sort((a, b) => a.localeCompare(b));
}
const yearOf = (c) => dateParts(c.date).year;
const monthOf = (c) => dateParts(c.date).month;

const styles = String.raw`
.custom-filter .filter-panel{background:#fff;border:1px solid var(--line,#e8e5f2);border-radius:13px;box-shadow:var(--shadow,0 4px 18px rgba(37,33,58,.05));padding:17px;margin-bottom:20px}
.custom-filter .filter-title{font-size:12px;font-weight:700;color:#1f2937;margin-bottom:13px;display:flex;justify-content:space-between;align-items:center;gap:10px}
.custom-filter .filter-grid{display:grid;grid-template-columns:1fr 1fr 1fr 1.45fr 1.45fr;gap:11px}
.custom-filter .field{min-width:0}
.custom-filter label{display:block;font-size:10px;font-weight:650;color:#647087;margin-bottom:6px}
.custom-filter input{width:100%;min-height:34px;border:1px solid #dfe4ed;border-radius:8px;background:#fff;padding:6px 10px;color:var(--text,#2b2640);font:inherit;font-size:11px;outline:none;min-width:0}
.custom-filter input:focus{border-color:#8da2f2;box-shadow:0 0 0 3px rgba(73,105,216,.09)}
.custom-filter input::placeholder{color:#a0a8b7}
.custom-filter .result-count{font-size:11px;color:#6b7280;font-weight:600}
.custom-filter .multi-select{position:relative}
.custom-filter .multi-select details{position:relative}
.custom-filter .multi-select summary{height:34px;display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid #dfe4ed;border-radius:8px;padding:6px 10px;background:#fff;font-size:11px;color:var(--text,#2b2640);cursor:pointer;list-style:none;white-space:nowrap;overflow:hidden}
.custom-filter .multi-select summary::-webkit-details-marker{display:none}
.custom-filter .multi-select summary:after{content:'▾';color:#748098}
.custom-filter .multi-select details[open] summary{border-color:#94a3b8;background:#f8fafc}
.custom-filter .multi-select .selected-count{color:#334155;font-weight:700}
.custom-filter .multi-menu{position:absolute;z-index:8;top:43px;left:0;min-width:210px;width:max-content;max-width:min(300px,85vw);max-height:260px;overflow:auto;padding:8px;background:#fff;border:1px solid var(--line,#e8e5f2);border-radius:10px;box-shadow:0 12px 34px rgba(20,30,55,.14)}
.custom-filter .multi-menu label{display:flex;align-items:center;gap:8px;padding:8px 7px;margin:0;border-radius:6px;color:#3c465a;font-size:11px;font-weight:500;cursor:pointer}
.custom-filter .multi-menu label:hover{background:#f5f7fb}
.custom-filter .multi-menu input{width:14px;min-height:14px;height:14px;margin:0;accent-color:var(--accent,#7048e8)}
.custom-filter .multi-menu .multi-all{border-bottom:1px solid var(--line,#e8e5f2);margin-bottom:5px;padding-bottom:10px;font-weight:700}
.custom-filter .more-filters{border-top:1px solid var(--line,#e8e5f2);margin-top:14px;padding-top:12px}
.custom-filter .more-filters summary{font-size:11px;color:#4f61a2;font-weight:650;cursor:pointer;list-style:none;user-select:none}
.custom-filter .more-filters summary::-webkit-details-marker{display:none}
.custom-filter .more-filters summary:after{content:'＋';float:right;font-size:14px}
.custom-filter .more-filters[open] summary:after{content:'−'}
.custom-filter .extra-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:11px;margin-top:14px}
.custom-filter .filter-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;flex-wrap:wrap}
.custom-filter .clear-btn{border:0;border-radius:7px;padding:9px 13px;font:inherit;font-size:11px;font-weight:650;cursor:pointer;background:#f3f4f6;color:#374151}
.custom-filter .clear-btn:hover{background:#e5e7eb}
.custom-filter .clear-btn:disabled{opacity:.5;cursor:default}
@media(max-width:1150px){.custom-filter .filter-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.custom-filter .extra-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){.custom-filter .filter-panel{padding:14px}.custom-filter .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.custom-filter .extra-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:440px){.custom-filter .filter-grid,.custom-filter .extra-grid{grid-template-columns:1fr}}
`;

function MultiSelect({ label, allLabel, options, selected, onToggle, onClear }) {
  const summary = selected.length === 0
    ? allLabel
    : selected.length === 1
      ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
      : `${selected.length} selected`;
  return (
    <div className="field">
      <label>{label}</label>
      <div className="multi-select">
        <details>
          <summary><span className={selected.length ? "selected-count" : ""}>{summary}</span></summary>
          <div className="multi-menu">
            <label className="multi-all">
              <input type="checkbox" checked={selected.length === 0} onChange={onClear} /> {allLabel}
            </label>
            {options.length === 0 && <label style={{ color: "#8a849c" }}>No options</label>}
            {options.map((o) => (
              <label key={o.value}>
                <input type="checkbox" checked={selected.includes(o.value)} onChange={() => onToggle(o.value)} /> {o.label}
              </label>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}

export default function CustomFilter({ campaigns = [], onChange }) {
  const [selected, setSelected] = useState(emptySelections);
  const [months, setMonths] = useState([]);
  const [years, setYears] = useState([]);
  const [influencer, setInfluencer] = useState("");
  const [profile, setProfile] = useState("");

  // Options are derived from the data that was passed in.
  const optionsByKey = useMemo(() => {
    const out = {};
    MULTI_FILTERS.forEach((f) => {
      out[f.key] = uniqueValues(campaigns, f.field).map((v) => ({ value: v, label: v }));
    });
    return out;
  }, [campaigns]);
  const monthOptions = useMemo(() => MONTHS.map(([value, label]) => ({ value, label })), []);
  const yearOptions = useMemo(() => uniqueValues(campaigns, yearOf).map((y) => ({ value: y, label: y })), [campaigns]);

  const filtered = useMemo(() => {
    const inf = influencer.trim().toLowerCase();
    const prof = profile.trim().toLowerCase();
    return campaigns.filter((c) => {
      for (const f of MULTI_FILTERS) {
        const sel = selected[f.key];
        if (sel.length) {
          const value = String(c[f.field] ?? "").toLowerCase();
          if (!sel.some((s) => s.toLowerCase() === value)) return false;
        }
      }
      if (months.length && !months.includes(monthOf(c))) return false;
      if (years.length && !years.includes(yearOf(c))) return false;
      if (inf && !String(c.influencer_name ?? "").toLowerCase().includes(inf)) return false;
      if (prof && ![c.profile_url, ...(c.posts ?? []).map((p) => p.profile_url)].some((u) => String(u ?? "").toLowerCase().includes(prof))) return false;
      return true;
    });
  }, [campaigns, selected, months, years, influencer, profile]);

  // Emit filtered results without making onChange a dependency (avoids render loops).
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => { onChangeRef.current?.(filtered); }, [filtered]);

  const activeCount =
    MULTI_FILTERS.reduce((n, f) => n + (selected[f.key].length ? 1 : 0), 0) +
    (months.length ? 1 : 0) + (years.length ? 1 : 0) +
    (influencer.trim() ? 1 : 0) + (profile.trim() ? 1 : 0);

  const toggle = (key, value) => setSelected((s) => {
    const current = s[key];
    return { ...s, [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] };
  });
  const clearKey = (key) => setSelected((s) => ({ ...s, [key]: [] }));
  const toggleIn = (setter, value) => setter((arr) => (arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value]));

  function reset() {
    setSelected(emptySelections());
    setMonths([]);
    setYears([]);
    setInfluencer("");
    setProfile("");
  }

  const categoryFilter = MULTI_FILTERS.find((f) => f.key === "category");
  const moreFilters = MULTI_FILTERS.filter((f) => !f.primary);

  return (
    <div className="custom-filter w-full min-w-0">
      <style>{styles}</style>
      <section aria-label="Campaign filters" className="filter-panel">
        <div className="filter-title">
          <span>Filters</span>
          <span className="result-count">{filtered.length} campaign{filtered.length === 1 ? "" : "s"}</span>
        </div>

        <div className="filter-grid">
          <MultiSelect
            label={categoryFilter.label}
            allLabel={categoryFilter.all}
            options={optionsByKey.category}
            selected={selected.category}
            onToggle={(v) => toggle("category", v)}
            onClear={() => clearKey("category")}
          />
          <MultiSelect
            label="Month(s)"
            allLabel="All months"
            options={monthOptions}
            selected={months}
            onToggle={(v) => toggleIn(setMonths, v)}
            onClear={() => setMonths([])}
          />
          <MultiSelect
            label="Year(s)"
            allLabel="All years"
            options={yearOptions}
            selected={years}
            onToggle={(v) => toggleIn(setYears, v)}
            onClear={() => setYears([])}
          />
          <div className="field">
            <label htmlFor="cf-influencer">Influencer name</label>
            <input id="cf-influencer" type="search" placeholder="Search influencer name" value={influencer} onChange={(e) => setInfluencer(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="cf-profile">Profile name / handle</label>
            <input id="cf-profile" type="search" placeholder="Search profile name or handle" value={profile} onChange={(e) => setProfile(e.target.value)} />
          </div>
        </div>

        <details className="more-filters">
          <summary>More filters · POC, service, status, platform and audience</summary>
          <div className="extra-grid">
            {moreFilters.map((f) => (
              <MultiSelect
                key={f.key}
                label={f.label}
                allLabel={f.all}
                options={optionsByKey[f.key]}
                selected={selected[f.key]}
                onToggle={(v) => toggle(f.key, v)}
                onClear={() => clearKey(f.key)}
              />
            ))}
          </div>
        </details>

        <div className="filter-actions">
          <span className="result-count">{activeCount ? `${activeCount} filter group${activeCount === 1 ? "" : "s"} applied` : "No filters applied"}</span>
          <button type="button" className="clear-btn" onClick={reset} disabled={!activeCount}>Reset filters</button>
        </div>
      </section>
    </div>
  );
}
