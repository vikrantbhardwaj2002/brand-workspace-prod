import React from "react";
import {
  DELIVERABLES, MAX_DELIVERABLE_LENGTH, MAX_QUOTE_LINES, cpv, normalizeQuote, parsePastedQuote, quoteTotals,
} from "../../../shared/quote.js";
import BlockHeader from "./BlockHeader";

// First Cost (Quote) on Add Campaign and Edit Campaign: one line per quoted deliverable with its
// cost and expected views. CPV = cost ÷ views is shown live and never saved. Rules come from
// shared/quote.js, the same file the server uses.
//
//   const [quote, setQuote] = useState(() => quoteForForm(campaign));
//   <QuoteEditor value={quote} onChange={setQuote} idPrefix="campaign-quote" />
//   payload.quoted_cost_breakdown = quotePayload(quote)
//
// Form value: [{ _key, kind, custom, cost, views }] (strings while typing). kind is one of
// DELIVERABLES; for "Other", custom holds what the influencer called it.

let newLineNo = 0;
const line = (kind = DELIVERABLES[0], custom = "", cost = "", views = "") => ({
  _key: `quote-${++newLineNo}`, kind, custom,
  cost: cost === null || cost === undefined ? "" : String(cost),
  views: views === null || views === undefined ? "" : String(views),
});
const blank = (v) => v === "" || v === null || v === undefined;

const rupees = (n) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const cpvText = (n) => (n === null ? "—" : `₹${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`);

// A campaign from the API → form value (a new campaign starts with one empty line).
export function quoteForForm(campaign = {}) {
  const items = campaign.quoted_cost_breakdown?.items ?? [];
  if (!items.length) return [line()];
  return items.map((i) => (DELIVERABLES.includes(i.deliverable) && i.deliverable !== "Other"
    ? line(i.deliverable, "", i.cost, i.views)
    : line("Other", i.deliverable === "Other" ? "" : i.deliverable, i.cost, i.views)));
}

// Parsed sheet lines (parsePastedQuote rows) → form value. Unknown names become "Other" with their text.
function quoteFromSheet(rows) {
  return rows.slice(0, MAX_QUOTE_LINES).map((r) => (r.deliverable
    ? line(r.deliverable, "", r.cost)
    : line("Other", r.name.slice(0, MAX_DELIVERABLE_LENGTH), r.cost)));
}

const deliverableName = (l) => (l.kind === "Other" ? l.custom.trim() || "Other" : l.kind);
// Lines the user has started filling in (a line with only the default deliverable is empty).
const filledLines = (lines) => lines.filter((l) => !blank(l.cost) || !blank(l.views) || (l.kind === "Other" && l.custom.trim()));

// Form value → the API's field. Nothing filled in → null.
export function quotePayload(lines) {
  const items = filledLines(lines).map((l) => ({
    deliverable: deliverableName(l),
    cost: blank(l.cost) ? "" : Number(l.cost),
    views: blank(l.views) ? null : Number(l.views),
  }));
  return items.length ? { items } : null;
}

// The same checks the server makes, so the user sees the problem before saving. "" = fine.
export function quoteProblem(lines) {
  try {
    normalizeQuote(quotePayload(lines));
    return "";
  } catch (err) {
    return err.message;
  }
}

// Sum of the quoted lines, for the Add Campaign footer.
export const quoteTotalCost = (lines) => quoteTotals(quotePayload(lines)?.items).cost;

const INPUT = "h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";
const HEAD = "text-[12px] font-semibold text-slate-700";
// Columns share the row: deliverable widest, then cost and views; CPV and remove stay small.
const COLS = "minmax(110px,3fr) minmax(84px,2fr) minmax(84px,2fr) minmax(48px,1fr) 28px";

export default function QuoteEditor({ value: lines, onChange, idPrefix = "quote" }) {
  const filled = filledLines(lines);
  const totals = quoteTotals(filled.map((l) => ({ cost: l.cost, views: l.views })));
  const numbered = lines.length > 1;
  const gridStyle = { gridTemplateColumns: numbered ? `16px ${COLS}` : COLS };
  // "Total ₹1,60,000 · 8,48,000 views · CPV ₹0.19": once a cost is entered; views and CPV once known.
  const summary = totals.cost > 0
    ? [`Total ${rupees(totals.cost)}`, totals.views ? `${totals.views.toLocaleString("en-IN")} views` : "", totals.cpv !== null ? `CPV ${cpvText(totals.cpv)}` : ""]
      .filter(Boolean).join(" · ")
    : "";

  const setLine = (key, field, v) => onChange(lines.map((l) => (l._key === key ? { ...l, [field]: v } : l)));
  const removeLine = (key) => {
    const next = lines.filter((l) => l._key !== key);
    onChange(next.length ? next : [line()]);
  };
  const addLine = () => lines.length < MAX_QUOTE_LINES && onChange([...lines, line()]);

  function fillFromPaste(text) {
    const { rows, skipped } = parsePastedQuote(text);
    if (!rows.length) return { ok: false, text: "Couldn't read any lines (e.g. D - 80K)." };
    onChange(quoteFromSheet(rows));
    const others = rows.slice(0, MAX_QUOTE_LINES).filter((r) => !r.deliverable).map((r) => r.name);
    const notes = [];
    if (others.length) notes.push(`check ${others.join(", ")} (set as Other)`);
    if (skipped.length) notes.push(`skipped ${skipped.join(", ")}`);
    return { ok: !others.length, text: `Filled ${Math.min(rows.length, MAX_QUOTE_LINES)} lines, now add the views${notes.length ? `; ${notes.join("; ")}` : ""}` };
  }

  return (
    <div className="min-w-0">
      <BlockHeader
        title="First Cost (Quote)"
        hint="What the influencer quotes for each deliverable, with the views you expect. CPV = cost ÷ views."
        aside={summary}
        paste={{
          id: `${idPrefix}-paste`,
          placeholder: "D - 80K\nyt - shorts - 30k\ninsta - 50k",
          buttonLabel: "Fill lines",
          onFill: fillFromPaste,
          note: "Replaces the lines below. Totals like (1.6L) are skipped.",
        }}
      />

      <div className="overflow-x-auto">
        <div className="inline-block min-w-full space-y-2">
          <div className="grid items-end gap-2" style={gridStyle}>
            {numbered && <span />}
            <span className={HEAD}>Deliverable</span>
            <span className={HEAD}>Cost</span>
            <span className={HEAD}>Expected views</span>
            <span className={`${HEAD} pl-1`} title="Cost ÷ expected views">CPV</span>
            <span />
          </div>
          {lines.map((l, index) => {
            const n = index + 1;
            const lineCpv = cpv(l.cost, l.views);
            return (
              <div key={l._key} className="grid items-start gap-2" style={gridStyle}>
                {numbered && <span className="pt-2 text-[12px] font-semibold text-slate-400">{n}</span>}
                <div className="min-w-0 space-y-1.5">
                  <select
                    id={`${idPrefix}-${n}-deliverable`}
                    aria-label={`Line ${n} deliverable`}
                    value={l.kind}
                    onChange={(event) => setLine(l._key, "kind", event.target.value)}
                    className={INPUT}
                  >
                    {DELIVERABLES.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                  {l.kind === "Other" && (
                    <input
                      aria-label={`Line ${n} deliverable name`}
                      value={l.custom}
                      maxLength={MAX_DELIVERABLE_LENGTH}
                      placeholder="e.g. Podcast mention"
                      onChange={(event) => setLine(l._key, "custom", event.target.value)}
                      className={INPUT}
                    />
                  )}
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[13px] text-slate-500">₹</span>
                  <input
                    aria-label={`Line ${n} cost`}
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={l.cost}
                    onChange={(event) => setLine(l._key, "cost", event.target.value)}
                    className={`${INPUT} pl-6 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                  />
                </div>
                <input
                  aria-label={`Line ${n} expected views`}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={l.views}
                  onChange={(event) => setLine(l._key, "views", event.target.value)}
                  className={`${INPUT} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                />
                <span className={`pl-1 pt-2 text-[13px] font-semibold tabular-nums ${lineCpv === null ? "text-slate-400" : "text-slate-800"}`}>
                  {cpvText(lineCpv)}
                </span>
                <button
                  type="button"
                  onClick={() => removeLine(l._key)}
                  aria-label={`Remove line ${n}`}
                  className="flex h-9 w-7 items-center justify-center rounded-md text-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  ×
                </button>
              </div>
            );
          })}

        </div>
      </div>

      <div className="mt-2">
        {lines.length < MAX_QUOTE_LINES ? (
          <button
            type="button"
            onClick={addLine}
            className="h-8 rounded-lg border border-dashed border-brand-300 px-3 text-[12px] font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            + Add deliverable
          </button>
        ) : <span className="text-[11.5px] text-slate-400">Maximum {MAX_QUOTE_LINES} lines</span>}
      </div>
    </div>
  );
}
