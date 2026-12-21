import React, { useState } from "react";

// Heading of a block inside a form section (First Cost, Audience Age, Top Cities…), with an optional
// "Paste from sheet" link always in the same place: the right of the heading. Clicking it opens a
// textarea under the heading; `paste.onFill(text)` returns { ok, text } for the message shown after.
//
//   <BlockHeader title="Top Cities (%)" paste={{ id, placeholder, buttonLabel: "Fill cities", onFill }} />
// `aside`: a short live summary shown at the right of the heading (e.g. the quote's totals).
export default function BlockHeader({ title, hint = "", paste = null, aside = "" }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [message, setMessage] = useState(null); // { ok, text }

  function fill() {
    const result = paste.onFill(text);
    setMessage(result);
    if (result.ok) {
      setText("");
      setOpen(false);
    }
  }

  return (
    <div className="mb-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="m-0 text-[13px] font-bold text-slate-800" title={hint || undefined}>{title}</h4>
        <div className="flex min-w-0 items-baseline gap-3">
        {aside && <span className="text-[12px] font-semibold tabular-nums text-slate-600" aria-live="polite">{aside}</span>}
        {paste && (
          <button
            type="button"
            onClick={() => { setOpen((o) => !o); setMessage(null); }}
            aria-expanded={open}
            aria-controls={paste.id}
            className="shrink-0 rounded text-[12px] font-semibold text-brand-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            {open ? "Close paste" : "Paste from sheet"}
          </button>
        )}
        </div>
      </div>
      {paste && message && !open && (
        <p role="status" className={`m-0 mt-1 text-[11.5px] font-semibold ${message.ok ? "text-emerald-600" : "text-amber-600"}`}>{message.text}</p>
      )}
      {paste && open && (
        <div id={paste.id} className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <textarea
            value={text}
            onChange={(event) => { setText(event.target.value); setMessage(null); }}
            placeholder={paste.placeholder}
            rows={4}
            autoFocus
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-[12px] text-slate-700 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={fill}
              disabled={!text.trim()}
              className="h-8 rounded-lg bg-brand-600 px-3 text-[12px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {paste.buttonLabel}
            </button>
            {message && <span role="status" className={`text-[11.5px] font-semibold ${message.ok ? "text-emerald-600" : "text-rose-600"}`}>{message.text}</span>}
            {paste.note && !message && <span className="text-[11.5px] text-slate-500">{paste.note}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
