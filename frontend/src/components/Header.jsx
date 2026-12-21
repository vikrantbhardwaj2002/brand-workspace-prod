import React from "react";
import { useAuth } from "../context/AuthContext";

const initialsOf = (name) =>
  String(name || "")
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase() || "U";

export default function Header({ title, onMenuClick, onNavigate }) {
  const { user, logout } = useAuth();

  const name = user?.name || "there";
  const initials = initialsOf(user?.name);

  function handleLogout() {
    logout();
    onNavigate?.("/login");
  }

  return (
    <header data-app-top-bar className="sticky top-0 z-20 flex h-[62px] min-h-[62px] items-center justify-between gap-4 border-b border-slate-200 bg-white px-3.5 sm:px-5 md:h-[72px] md:min-h-[72px] md:px-7">
      <div className="flex min-w-0 items-center gap-3.5">
        <button
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50 md:hidden"
          type="button"
          aria-label="Open navigation"
          onClick={onMenuClick}
          style={{ padding: 0, border: "1px solid #e2e8f0" }}
        >
          <svg className="shrink-0" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <div className="min-w-0">
          <div className="mb-0.5 hidden text-[10px] uppercase tracking-[0.08em] text-slate-400 md:block">
            Brand Workspace
          </div>
          <div className="truncate text-sm font-bold tracking-[-0.2px] text-slate-800 md:text-base">
            {title}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <span className="hidden text-xs font-semibold text-slate-600 sm:block md:text-sm">
          Hi, {name}
        </span>
        <span
          className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-brand-100 text-[11px] font-extrabold text-brand-700"
          aria-label={user?.name ? `Signed in as ${user.name}` : "Current user"}
          title={user?.name || ""}
        >
          {initials}
        </span>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
          title="Sign out"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}
