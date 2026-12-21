import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Filter dropdowns with a search box at the top of the list (used by every filter dropdown except
// Home's, which is plain DOM code in Home.jsx and has its own search box).
//
//   <SearchableMultiSelect>  ticked values; nothing picked = all, shown with every option ticked so one
//                            or two can be unticked (ticking every option goes back to all). Unticking
//                            "All" (or the last option) unticks everything so one or two can be ticked;
//                            until then it still means all, and closing the menu shows "All" again.
//
// options: ["Delhi", …] or [[value, label], …] or [{ value, label }, …].
// triggerClass styles the closed button so each page keeps its own look.

const toOption = (option) => {
  if (Array.isArray(option)) return { value: String(option[0]), label: String(option[1]) };
  if (option && typeof option === "object") return { value: String(option.value), label: String(option.label ?? option.value) };
  return { value: String(option), label: String(option) };
};

const DEFAULT_TRIGGER =
  "h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";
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
// False once the page has scrolled the button under the top bar, the sidebar or anything else.
function isUncovered(element, rect) {
  const pointOnTop = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return Boolean(pointOnTop && element.contains(pointOnTop));
}

function Menu({ dropdown, children }) {
  const [style, setStyle] = useState(null);
  useLayoutEffect(() => {
    const place = () => {
      const trigger = dropdown.triggerRef.current;
      const rect = trigger?.getBoundingClientRect();
      if (!rect) return;
      if (!isUncovered(trigger, rect)) { setStyle(null); return; }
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

export function SearchableMultiSelect({ label, allLabel, options, selected, onChange, triggerClass = DEFAULT_TRIGGER, className = "", highlightActive = false, showLabel = true }) {
  const dropdown = useDropdown();
  const picked = selected.map(String);
  // A ticked value the options no longer list (e.g. after the period changed) stays in the list, so it can be unticked.
  const listed = useMemo(() => {
    const known = new Set(options.map((o) => toOption(o).value));
    return [...options, ...selected.filter((v) => !known.has(String(v)))];
  }, [options, selected]);
  const { all, shown } = useMatches(listed, dropdown.search);
  // Options are compared as text; the value handed back keeps its original type (e.g. a number).
  const rawValue = (value) => options.map((o) => (Array.isArray(o) ? o[0] : o && typeof o === "object" ? o.value : o)).find((v) => String(v) === value);
  const [cleared, setCleared] = useState(false); // "All" unticked: nothing shows ticked yet
  useEffect(() => { if (!dropdown.open) setCleared(false); }, [dropdown.open]);
  const allMode = selected.length === 0 && !cleared;
  const toggle = (value) => {
    // From "all", unticking one keeps every other option.
    const current = allMode ? all.map((o) => rawValue(o.value) ?? o.value) : selected;
    const next = current.some((v) => String(v) === value) ? current.filter((v) => String(v) !== value) : [...current, rawValue(value)];
    setCleared(next.length === 0);
    onChange(next.length === all.length ? [] : next);
  };
  const toggleAll = () => { setCleared(allMode); onChange([]); };
  const summary = selected.length === 0 ? allLabel
    : selected.length === 1 ? (all.find((o) => o.value === picked[0])?.label ?? picked[0])
      : `${selected.length} selected`;
  return (
    <div className={`relative flex flex-col gap-1.5 ${className}`} ref={dropdown.boxRef}>
      {showLabel && <span className="text-[10px] font-bold text-slate-600">{label}</span>}
      <Trigger dropdown={dropdown} summary={summary} triggerClass={triggerClass} active={highlightActive && selected.length > 0}
        ariaLabel={showLabel ? undefined : `${label}: ${summary}`} />
      {dropdown.open && (
        <Menu dropdown={dropdown}>
          <SearchBox dropdown={dropdown} label={label} />
          <div className="max-h-[230px] overflow-y-auto py-1" role="listbox" aria-multiselectable="true">
            {!dropdown.search.trim() && (
              <label className={`${ROW} border-b border-slate-100 font-bold`}>
                <input type="checkbox" className="accent-[#7048e8]" checked={allMode} onChange={toggleAll} />
                {allLabel}
              </label>
            )}
            {shown.length === 0 && noMatches}
            {shown.map((o) => (
              <label key={o.value} className={ROW}>
                <input type="checkbox" className="accent-[#7048e8]" checked={allMode || picked.includes(o.value)} onChange={() => toggle(o.value)} />
                <span className="truncate">{o.label}</span>
              </label>
            ))}
          </div>
        </Menu>
      )}
    </div>
  );
}
