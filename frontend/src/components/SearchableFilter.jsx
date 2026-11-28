import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Filter dropdowns with a search box at the top of the list (used by every filter dropdown except
// Home's, which is plain DOM code in Home.jsx and has its own search box).
//
//   <SearchableSelect>       one value; "" = all (the allLabel row)
//   <SearchableMultiSelect>  ticked values; nothing ticked = all
//
// options: ["Delhi", …] or [[value, label], …] or [{ value, label }, …].
// triggerClass styles the closed button so each page keeps its own look.

const toOption = (option) => {
  if (Array.isArray(option)) return { value: String(option[0]), label: String(option[1]) };
  if (option && typeof option === "object") return { value: String(option.value), label: String(option.label ?? option.value) };
  return { value: String(option), label: String(option) };
};

const DEFAULT_TRIGGER =
  "h-[38px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";
const MENU = "fixed z-[1000] rounded-lg border border-slate-200 bg-white shadow-[0_10px_30px_rgba(37,33,58,0.12)]";
const ROW = "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11px] text-slate-700 hover:bg-slate-50";
const MENU_MIN_WIDTH = 200;
const MENU_HEIGHT = 290; // search box + list (max-h-[230px])

// Open / close, closing on a click outside (button or menu) or Escape; the search is emptied
// each time it closes.
function useDropdown() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const boxRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  useEffect(() => {
    if (!open) { setSearch(""); return undefined; }
    searchRef.current?.focus();
    const inside = (target) => boxRef.current?.contains(target) || menuRef.current?.contains(target);
    const close = (event) => { if (!inside(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, search, setSearch, boxRef, triggerRef, menuRef, searchRef };
}

// The menu is drawn in <body> (a portal) with fixed position under its button, so cards with
// overflow:hidden cannot cut it off. It follows the button on scroll / resize, opens upward when
// there is no room below and never runs past the right edge of the window.
function Menu({ dropdown, children }) {
  const [style, setStyle] = useState(null);
  useLayoutEffect(() => {
    const place = () => {
      const rect = dropdown.triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.max(rect.width, MENU_MIN_WIDTH);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      const openUp = window.innerHeight - rect.bottom < MENU_HEIGHT && rect.top > MENU_HEIGHT;
      setStyle(openUp
        ? { left, width, bottom: window.innerHeight - rect.top + 4 }
        : { left, width, top: rect.bottom + 4 });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [dropdown.triggerRef]);
  if (!style) return null;
  return createPortal(<div ref={dropdown.menuRef} className={MENU} style={style}>{children}</div>, document.body);
}

function useMatches(options, search) {
  const all = useMemo(() => options.map(toOption), [options]);
  const term = search.trim().toLowerCase();
  return { all, shown: term ? all.filter((o) => o.label.toLowerCase().includes(term)) : all };
}

function SearchBox({ dropdown, label }) {
  return (
    <div className="border-b border-slate-100 p-2">
      <input ref={dropdown.searchRef} autoFocus type="search" value={dropdown.search} onChange={(e) => dropdown.setSearch(e.target.value)}
        placeholder="Search…" aria-label={`Search ${label}`}
        className="h-[30px] w-full rounded-md border border-slate-200 bg-white px-2.5 text-[11px] text-slate-700 outline-none focus:border-brand-500" />
    </div>
  );
}

function Trigger({ dropdown, summary, triggerClass, active, ariaLabel }) {
  return (
    <button ref={dropdown.triggerRef} type="button" aria-haspopup="listbox" aria-expanded={dropdown.open} aria-label={ariaLabel}
      className={`${triggerClass} flex items-center justify-between gap-2 text-left ${active ? "font-bold text-brand-700" : ""}`}
      onClick={() => dropdown.setOpen((v) => !v)}>
      <span className="truncate">{summary}</span>
      <span aria-hidden="true" className="text-slate-400">▾</span>
    </button>
  );
}

const noMatches = <div className="px-3 py-2 text-[11px] text-slate-400">No matches</div>;

export function SearchableSelect({ label, showLabel = true, value, onChange, allLabel, options, triggerClass = DEFAULT_TRIGGER, className = "" }) {
  const dropdown = useDropdown();
  const { all, shown } = useMatches(options, dropdown.search);
  const current = all.find((o) => o.value === String(value ?? ""));
  const choose = (next) => { onChange(next); dropdown.setOpen(false); };
  return (
    <div className={`relative flex flex-col gap-1.5 ${className}`} ref={dropdown.boxRef}>
      {showLabel && <span className="text-[10px] font-bold text-slate-600">{label}</span>}
      <Trigger dropdown={dropdown} summary={current ? current.label : allLabel} triggerClass={triggerClass} active={false}
        ariaLabel={showLabel ? undefined : label} />
      {dropdown.open && (
        <Menu dropdown={dropdown}>
          <SearchBox dropdown={dropdown} label={label} />
          <div className="max-h-[230px] overflow-y-auto py-1" role="listbox">
            {!dropdown.search.trim() && (
              <button type="button" role="option" aria-selected={!current} className={`${ROW} font-bold ${!current ? "bg-brand-50 text-brand-700" : ""}`} onClick={() => choose("")}>
                {allLabel}
              </button>
            )}
            {shown.length === 0 && noMatches}
            {shown.map((o) => (
              <button key={o.value} type="button" role="option" aria-selected={current?.value === o.value}
                className={`${ROW} ${current?.value === o.value ? "bg-brand-50 font-semibold text-brand-700" : ""}`} onClick={() => choose(o.value)}>
                <span className="truncate">{o.label}</span>
              </button>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}

export function SearchableMultiSelect({ label, allLabel, options, selected, onChange, triggerClass = DEFAULT_TRIGGER, className = "", highlightActive = false }) {
  const dropdown = useDropdown();
  const { all, shown } = useMatches(options, dropdown.search);
  const picked = selected.map(String);
  // Options are compared as text; the value handed back keeps its original type (e.g. a number).
  const rawValue = (value) => options.map((o) => (Array.isArray(o) ? o[0] : o && typeof o === "object" ? o.value : o)).find((v) => String(v) === value);
  const toggle = (value) =>
    onChange(picked.includes(value) ? selected.filter((v) => String(v) !== value) : [...selected, rawValue(value)]);
  const summary = selected.length === 0 ? allLabel
    : selected.length === 1 ? (all.find((o) => o.value === picked[0])?.label ?? picked[0])
      : `${selected.length} selected`;
  return (
    <div className={`relative flex flex-col gap-1.5 ${className}`} ref={dropdown.boxRef}>
      <span className="text-[10px] font-bold text-slate-600">{label}</span>
      <Trigger dropdown={dropdown} summary={summary} triggerClass={triggerClass} active={highlightActive && selected.length > 0} />
      {dropdown.open && (
        <Menu dropdown={dropdown}>
          <SearchBox dropdown={dropdown} label={label} />
          <div className="max-h-[230px] overflow-y-auto py-1" role="listbox" aria-multiselectable="true">
            {!dropdown.search.trim() && (
              <label className={`${ROW} border-b border-slate-100 font-bold`}>
                <input type="checkbox" className="accent-[#7048e8]" checked={selected.length === 0} onChange={() => onChange([])} />
                {allLabel}
              </label>
            )}
            {shown.length === 0 && noMatches}
            {shown.map((o) => (
              <label key={o.value} className={ROW}>
                <input type="checkbox" className="accent-[#7048e8]" checked={picked.includes(o.value)} onChange={() => toggle(o.value)} />
                <span className="truncate">{o.label}</span>
              </label>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}
