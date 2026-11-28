import React, { useMemo, useState } from "react";

// Click-to-sort for every table (same behaviour as the Influencer Performance tables):
//   click a column name → ascending (▲), again → descending (▼), a third time → back to the
//   table's own order. Only the sorted column shows an arrow. Blank values always go last.
//
//   const { sort, toggle, sortedRows } = useTableSort(rows, (row, key) => row[key]);
//   <SortableTh sortKey="agency_name" sort={sort} onToggle={toggle}>Agency Name</SortableTh>
// Sort the rows before paginating them, so the order runs across every page.

export const NO_SORT = { key: "", direction: "asc" };

const isBlank = (value) => value === null || value === undefined || (typeof value === "string" && value.trim() === "");

// Numbers by size, everything else as text (capitals ignored, "10" after "9").
export function compareValues(a, b, direction = "asc") {
  const aBlank = isBlank(a);
  const bBlank = isBlank(b);
  if (aBlank || bBlank) return aBlank === bBlank ? 0 : aBlank ? 1 : -1;
  const left = typeof a === "boolean" ? Number(a) : a;
  const right = typeof b === "boolean" ? Number(b) : b;
  const result = typeof left === "number" && typeof right === "number"
    ? left - right
    : String(left).localeCompare(String(right), "en", { sensitivity: "base", numeric: true });
  return direction === "asc" ? result : -result;
}

export const nextSort = (current, key) => {
  if (current.key !== key) return { key, direction: "asc" };
  if (current.direction === "asc") return { key, direction: "desc" };
  return NO_SORT;
};

const defaultValue = (row, key) => row?.[key];

// Rows in the sorted order (no sorted column = as given). Equal values keep their order.
export function sortRows(rows, sort, valueOf = defaultValue) {
  if (!sort?.key) return rows;
  return [...rows].sort((a, b) => compareValues(valueOf(a, sort.key), valueOf(b, sort.key), sort.direction));
}

// `valueOf(row, key)` gives the value a column sorts by (default: row[key]).
// `initial` is the sort the table opens with; the third click always goes back to the rows as given.
export function useTableSort(rows, valueOf = defaultValue, initial = NO_SORT) {
  const [sort, setSort] = useState(initial);
  const sortedRows = useMemo(
    () => sortRows(Array.isArray(rows) ? rows : [], sort, valueOf),
    // valueOf is usually an inline function; the rows and the sort decide the result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, sort]
  );
  const toggle = (key) => setSort((current) => nextSort(current, key));
  return { sort, setSort, toggle, sortedRows };
}

export const ariaSort = (sort, key) =>
  sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none";

// The clickable column name. On right-aligned columns the arrow sits before the name, so the
// name's right edge lines up with the values below.
export function SortButton({ sortKey, sort, onToggle, align = "left", label, children }) {
  const active = sort.key === sortKey;
  const text = children ?? label;
  return (
    <button type="button" onClick={() => onToggle(sortKey)} title={typeof text === "string" ? `Sort by ${text}` : "Sort"}
      className={`inline-flex items-center gap-1 hover:text-brand-700 ${align === "right" ? "flex-row-reverse" : ""} ${align === "center" ? "justify-center" : ""} ${active ? "text-brand-700" : ""}`}
      style={{ padding: 0, border: 0, background: "none", font: "inherit", color: active ? undefined : "inherit", textTransform: "inherit", letterSpacing: "inherit", textAlign: "inherit", cursor: "pointer" }}>
      <span>{text}</span>
      {active && <span aria-hidden="true">{sort.direction === "asc" ? "▲" : "▼"}</span>}
    </button>
  );
}

// A <th> whose name sorts the table. Extra props (className, title, style…) go to the <th>.
export function SortableTh({ sortKey, sort, onToggle, align = "left", children, ...thProps }) {
  return (
    <th aria-sort={ariaSort(sort, sortKey)} {...thProps}>
      <SortButton sortKey={sortKey} sort={sort} onToggle={onToggle} align={align}>{children}</SortButton>
    </th>
  );
}
