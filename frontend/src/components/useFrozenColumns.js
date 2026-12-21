import { useLayoutEffect } from "react";

// Sets --frozen-left-1 … --frozen-left-N on the box's <table>: where each of its first N columns
// sticks while the table scrolls sideways. Measured from the header, re-measured when it resizes.
export function useFrozenColumns(boxRef, count, deps = []) {
  useLayoutEffect(() => {
    const table = boxRef.current?.querySelector("table");
    const headerCells = table?.tHead?.rows[0]?.cells;
    if (!headerCells || headerCells.length < count) return undefined;

    const setOffsets = () => {
      let left = 0;
      for (let column = 0; column < count; column += 1) {
        table.style.setProperty(`--frozen-left-${column + 1}`, `${left}px`);
        left += headerCells[column].offsetWidth;
      }
    };
    setOffsets();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(setOffsets);
    for (let column = 0; column < count; column += 1) observer?.observe(headerCells[column]);
    return () => observer?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
