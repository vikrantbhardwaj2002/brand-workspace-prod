import React, { useLayoutEffect, useRef, useState } from "react";
import { toastError, toastSuccess } from "../utils/toast";
import { passScrollToPageAtEdges } from "../utils/scrollPassThrough";

const COLLAPSED_LINE_CLAMP = "line-clamp-3";
const VISIBLE_ENTRIES = 3;

const STATUS_DOT_COLOR = {
  "approved": "bg-emerald-500",
  "live": "bg-emerald-600",
  "sent for performance": "bg-emerald-500",
  "sent for approval": "bg-violet-500",
  "changes requested": "bg-orange-500",
  "rejected": "bg-rose-500",
  "editor changed": "bg-amber-500",
  "dropped": "bg-slate-300",
};
const dotColorOf = (status) => STATUS_DOT_COLOR[String(status ?? "").toLowerCase()] ?? "bg-slate-400";

export const timestampLabel = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

async function copyComment(text) {
  try {
    await navigator.clipboard.writeText(text);
    toastSuccess("Comment copied.");
  } catch {
    toastError(null, "The comment could not be copied. Select it and copy it by hand.");
  }
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  );
}

const isSelectingText = () => Boolean(window.getSelection?.()?.toString());

function HistoryEntry({ entry, details }) {
  const commentRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [isClamped, setIsClamped] = useState(false);
  const canToggle = isClamped || expanded;

  useLayoutEffect(() => {
    const element = commentRef.current;
    if (element && !expanded) setIsClamped(element.scrollHeight > element.clientHeight + 1);
  }, [entry.comment, expanded]);

  const toggle = () => setExpanded((open) => !open);

  return (
    <li
      onClick={() => { if (canToggle && !isSelectingText()) toggle(); }}
      className={`group border-t border-slate-100 px-3 py-2.5 first:border-t-0 ${canToggle ? "cursor-pointer hover:bg-slate-50/70" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] text-slate-500">
        <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dotColorOf(entry.status)}`} aria-hidden="true" />
        <span className="font-semibold text-slate-800">{entry.status || "—"}</span>
        <span>· {entry.user || "—"}{entry.sent_to ? ` → ${entry.sent_to}` : ""}</span>
        {details.map(([label, value]) => <span key={label}>· {label}: {value}</span>)}
        <span className="ml-auto whitespace-nowrap">{timestampLabel(entry.created_at)}</span>
        {entry.comment && (
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); copyComment(entry.comment); }}
            title="Copy comment"
            aria-label="Copy comment"
            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:opacity-100 group-hover:opacity-100"
          >
            <CopyIcon />
          </button>
        )}
      </div>
      {entry.comment && (
        <div className="mt-1">
          <p
            ref={commentRef}
            className={`m-0 whitespace-pre-line text-[11.5px] leading-[1.55] text-slate-700 [overflow-wrap:anywhere] ${expanded ? "" : COLLAPSED_LINE_CLAMP}`}
          >
            {entry.comment}
          </p>
          {canToggle && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={(event) => { event.stopPropagation(); toggle(); }}
              className="mt-0.5 text-[10px] text-slate-500 underline hover:text-slate-700"
            >
              {expanded ? "Show less" : "Show more"}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function useHeightOfFirstEntries(list, count) {
  const listRef = useRef(null);
  const [maxHeight, setMaxHeight] = useState(null);

  useLayoutEffect(() => {
    const listElement = listRef.current;
    if (!listElement) return undefined;
    const measure = () => {
      const items = [...listElement.children];
      if (items.length <= count) { setMaxHeight(null); return; }
      const firstItemsHeight = items.slice(0, count).reduce((sum, item) => sum + item.offsetHeight, 0);
      const borders = listElement.offsetHeight - listElement.clientHeight;
      setMaxHeight(firstItemsHeight + borders);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    [...listElement.children].forEach((item) => observer?.observe(item));
    const stopPassingScroll = passScrollToPageAtEdges(listElement);
    return () => {
      observer?.disconnect();
      stopPassingScroll();
    };
  }, [list, count]);

  return { listRef, style: maxHeight ? { maxHeight } : undefined };
}

// entries: oldest first, as saved. detailsOf(entry) → [[label, value], …]; blank values are left out.
export default function HistoryTimeline({ entries, detailsOf = () => [] }) {
  const { listRef, style } = useHeightOfFirstEntries(entries, VISIBLE_ENTRIES);
  if (!entries.length) {
    return <p className="m-0 rounded-lg border border-slate-200 px-3 py-4 text-center text-[10.5px] text-slate-400">No activity yet.</p>;
  }
  const newestFirst = entries.map((entry, savedIndex) => ({ entry, savedIndex })).reverse();
  return (
    <ol ref={listRef} style={style} className="m-0 list-none overflow-y-auto rounded-lg border border-slate-200 p-0">
      {newestFirst.map(({ entry, savedIndex }) => (
        <HistoryEntry key={savedIndex} entry={entry} details={detailsOf(entry).filter(([, value]) => value)} />
      ))}
    </ol>
  );
}
