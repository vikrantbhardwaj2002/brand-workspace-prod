import React, { useEffect, useRef, useState } from "react";
import { TOAST_EVENT } from "../utils/toast";

// Shows toasts sent with toastSuccess / toastError (utils/toast.js).
// Success = green, failure = red. Click a toast to close it.
// No <button> inside on purpose: the Home dashboard has a page-wide button style.
const STYLES = {
  success: {
    box: "border-emerald-200 bg-emerald-50 text-emerald-800",
    icon: "bg-emerald-600",
    mark: "✓",
    title: "Success",
    duration: 3500,
  },
  error: {
    box: "border-rose-200 bg-rose-50 text-rose-800",
    icon: "bg-rose-600",
    mark: "!",
    title: "Failed",
    duration: 6000,
  },
};

export default function Toaster() {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);
  const timers = useRef(new Map());

  useEffect(() => {
    const allTimers = timers.current;
    const onToast = (event) => {
      const { message, type } = event.detail || {};
      if (!message) return;
      const style = STYLES[type] ? type : "success";
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-3), { id, message, type: style }]); // at most 4 on screen
      allTimers.set(id, window.setTimeout(() => dismiss(id), STYLES[style].duration));
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      allTimers.forEach((timer) => window.clearTimeout(timer));
      allTimers.clear();
    };
  }, []);

  function dismiss(id) {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }

  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed right-3 top-3 z-[2000] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2 sm:right-5 sm:top-5">
      {toasts.map((toast) => {
        const style = STYLES[toast.type];
        return (
          <div
            key={toast.id}
            role={toast.type === "error" ? "alert" : "status"}
            aria-live={toast.type === "error" ? "assertive" : "polite"}
            title="Click to close"
            onClick={() => dismiss(toast.id)}
            className={`app-toast pointer-events-auto flex cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-lg shadow-slate-900/10 ${style.box}`}
          >
            <span className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${style.icon}`} aria-hidden="true">
              {style.mark}
            </span>
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[12px] font-bold leading-5">{style.title}</p>
              <p className="m-0 break-words text-[11px] leading-relaxed">{toast.message}</p>
            </div>
            <span className="text-base leading-5 opacity-50" aria-hidden="true">×</span>
          </div>
        );
      })}
    </div>
  );
}
