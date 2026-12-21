import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { passScrollToPageAtEdges } from "../utils/scrollPassThrough";
import { PAGE_SIZE_OPTIONS, heightToFillWindow, readPageSize, savePageSize } from "../utils/tableSizing";

// Client-side pagination used by every table: 20 rows a page, Prev / Next.
//
//   const pager = usePagination(rows, (row) => row.id);
//   pager.pageRows → the rows to draw;  <Pagination pager={pager} />  under the table.
//
// Back to page 1 whenever the set or order of rows changes (filters, sorting, reload). Editing a row
// in place keeps the page; if rows disappear and the page no longer exists, it moves to the last one.
export const PAGE_SIZE = 20;

export function usePagination(rows, keyOf = (row, index) => row?.id ?? index, pageSize = PAGE_SIZE) {
  const list = Array.isArray(rows) ? rows : [];
  const [page, setPage] = useState(1);
  const signature = list.map((row, index) => keyOf(row, index)).join("|");

  useEffect(() => { setPage(1); }, [signature, pageSize]);

  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const current = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => list.slice((current - 1) * pageSize, current * pageSize),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, current, pageSize]
  );

  return {
    page: current,
    totalPages,
    total: list.length,
    pageSize,
    pageRows,
    from: list.length ? (current - 1) * pageSize + 1 : 0,
    to: Math.min(current * pageSize, list.length),
    prev: () => setPage(Math.max(1, current - 1)),
    next: () => setPage(Math.min(totalPages, current + 1)),
  };
}

// Each page holds 20 rows, but the table box is only as tall as its header + 10 rows; the other
// 10 scroll inside it (the header stays visible: give the <th>s `sticky top-0` and a background).
//
//   const scroll = useVisibleRows([pager.pageRows]);
//   <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto"> <table>… </div>
//
// Heights are measured, so it fits every table's own row height, and re-measured on resize.
export const VISIBLE_ROWS = 10;

export function useVisibleRows(deps = [], count = VISIBLE_ROWS) {
  const ref = useRef(null);
  const [maxHeight, setMaxHeight] = useState(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const measure = () => {
      const table = box.querySelector("table");
      const rows = table ? [...(table.tBodies[0]?.rows ?? [])] : [];
      if (rows.length <= count) { setMaxHeight(null); return; }
      const head = table.tHead?.offsetHeight ?? 0;
      const body = rows.slice(0, count).reduce((sum, row) => sum + row.offsetHeight, 0);
      const style = getComputedStyle(box);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const scrollbar = box.offsetHeight - box.clientHeight; // horizontal scrollbar + borders
      setMaxHeight(Math.ceil(head + body + padding + scrollbar + 1));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(box);
    const stopPassingScroll = passScrollToPageAtEdges(box);
    return () => {
      observer?.disconnect();
      stopPassingScroll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // Back to the top of the box when the page changes.
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  return { ref, style: maxHeight ? { maxHeight, overflowY: "auto" } : undefined };
}

// Rows per page, remembered in this browser per table.
//   const [pageSize, setPageSize] = useRememberedPageSize("editing-go-live");
export function useRememberedPageSize(tableName) {
  const [pageSize, setPageSize] = useState(() => readPageSize(tableName));
  const choose = (size) => {
    savePageSize(tableName, size);
    setPageSize(size);
  };
  return [pageSize, choose];
}

// The table box fills the window below the app's top bar (see heightToFillWindow); its rows scroll inside it.
//   const scroll = useFillWindowHeight([pager.pageRows]);
//   <div ref={scroll.ref} style={scroll.style} className="overflow-x-auto"> <table>… </div>
export function useFillWindowHeight(deps = []) {
  const ref = useRef(null);
  const [maxHeight, setMaxHeight] = useState(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    const measure = () => setMaxHeight(heightToFillWindow(box));
    measure();
    window.addEventListener("resize", measure);
    const stopPassingScroll = passScrollToPageAtEdges(box);
    return () => {
      window.removeEventListener("resize", measure);
      stopPassingScroll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  return { ref, style: maxHeight ? { maxHeight, overflowY: "auto" } : undefined };
}

const buttonClass = "h-[30px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40";

// Shown only when there is more than one page (or, with a rows-per-page choice, more rows than the smallest page).
// pageSizeControl = { value, onChange } from useRememberedPageSize adds the "Rows per page" choice.
export default function Pagination({ pager, label = "records", className = "", pageSizeControl }) {
  const smallestPage = pageSizeControl ? PAGE_SIZE_OPTIONS[0] : pager?.pageSize;
  if (!pager || pager.total <= smallestPage) return null;
  return (
    <nav className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2 text-[10px] text-slate-500 sm:px-5 ${className}`} aria-label="Pages">
      <span className="tabular-nums">Showing {pager.from}–{pager.to} of {pager.total} {label}</span>
      <div className="flex items-center gap-2">
        {pageSizeControl && (
          <label className="mr-1 flex items-center gap-1.5">
            Rows per page
            <select
              value={pageSizeControl.value}
              onChange={(event) => pageSizeControl.onChange(Number(event.target.value))}
              className="h-[30px] rounded-lg border border-slate-200 bg-white px-2 text-[10px] font-bold text-slate-600 outline-none focus:border-brand-500"
            >
              {PAGE_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        )}
        <button type="button" className={buttonClass} onClick={pager.prev} disabled={pager.page <= 1} aria-label="Previous page">‹ Prev</button>
        <span className="tabular-nums">Page {pager.page} of {pager.totalPages}</span>
        <button type="button" className={buttonClass} onClick={pager.next} disabled={pager.page >= pager.totalPages} aria-label="Next page">Next ›</button>
      </div>
    </nav>
  );
}
