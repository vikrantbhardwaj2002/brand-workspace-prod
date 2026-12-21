import React, { useRef, useState } from "react";

const PREVIEW_MAX_CHARACTERS = 40;

function previewOf(text, wordCount) {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/);
  const leadingWords = words.slice(0, wordCount).join(" ");
  const preview = leadingWords.slice(0, PREVIEW_MAX_CHARACTERS);
  const isShortened = words.length > wordCount || preview.length < leadingWords.length || trimmed.includes("\n");
  return { preview: isShortened ? `${preview}…` : trimmed, isShortened };
}

const isSelectingTextIn = (element) => {
  const selection = window.getSelection?.();
  return Boolean(selection && !selection.isCollapsed && element?.contains(selection.anchorNode));
};

// Shows the first few words; a click opens the full text and a second click folds it again.
export default function ExpandableText({ text, previewWords = 4, className = "" }) {
  const textRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  if (!text?.trim()) return <span>—</span>;

  const { preview, isShortened } = previewOf(text, previewWords);
  if (!isShortened) return <div className={`whitespace-pre-line ${className}`}>{text.trim()}</div>;

  const toggle = () => setExpanded((open) => !open);
  return (
    <div
      ref={textRef}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      title={expanded ? "Click to fold" : "Click to read in full"}
      onClick={() => { if (!isSelectingTextIn(textRef.current)) toggle(); }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggle(); }
      }}
      className={`cursor-pointer select-text ${expanded ? "whitespace-pre-line [overflow-wrap:anywhere]" : "whitespace-nowrap"} ${className}`}
    >
      {expanded ? text.trim() : preview}
    </div>
  );
}
