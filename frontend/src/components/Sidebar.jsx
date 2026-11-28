import React from "react";
import { useAuth } from "../context/AuthContext";
import { isPerfOnly, PERF_ONLY_HOME } from "../utils/auth";

const navItems = [
  { path: "/", label: "Home", icon: "⌂" },
  { path: "/pipeline-summary", label: "Pipeline Summary", icon: "▦" },
  { path: "/editing-go-live", label: "Editing & Go-Live", icon: "↗" },
  { path: "/influencer-performance", label: "Influencer Performance", icon: "◎" },
  { path: "/add-influencer-campaign", label: "Add Campaign", icon: "+" },
  { path: "/agency-details", label: "Agencies", icon: "▤" },
  { path: "/categories-services", label: "Categories & Services", icon: "☰" },
];

export default function Sidebar({ collapsed, mobileOpen, activePath, onToggleCollapse, onNavigate, onCloseMobile }) {
  const { user } = useAuth();
  // Perf-team-only users see just the one page they can open.
  const items = isPerfOnly(user) ? navItems.filter((item) => item.path === PERF_ONLY_HOME) : navItems;
  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 cursor-default bg-slate-950/40 md:hidden"
          aria-label="Close navigation"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[270px] shrink-0 border-r border-[#ebe7f5] bg-[#fcfbff] text-[#615b70] shadow-[10px_0_34px_rgba(37,33,58,0.12)] transition-[transform,width] duration-200 md:relative md:z-30 md:min-h-screen md:shadow-none ${
          collapsed ? "md:w-[78px]" : "md:w-[252px]"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
        aria-label="Main navigation"
      >
        <div className="sticky top-0 flex h-dvh min-h-[520px] flex-col px-[13px] pb-3.5 pt-5 md:px-[13px]">
          <div className={`mb-7 flex h-12 min-w-0 items-center gap-[11px] px-[9px] ${collapsed ? "md:px-2" : ""}`}>
            <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] bg-[#7048e8] text-[17px] font-extrabold text-white">
              B
            </div>
            <div className={`min-w-0 overflow-hidden whitespace-nowrap ${collapsed ? "md:hidden" : ""}`}>
              <div className="text-[13px] font-bold tracking-[0.01em] text-[#25213a]">Brand Workspace</div>
              <div className="mt-[3px] text-[9px] text-[#8a849c]">Campaign workspace</div>
            </div>
          </div>

          <button
            className="absolute -right-[15px] top-6 z-50 hidden h-[30px] w-[30px] items-center justify-center bg-[#7048e8] text-white shadow-[0_3px_10px_rgba(95,61,196,0.35)] transition hover:bg-[#5f3dc4] md:flex"
            style={{
              padding: 0,
              border: "2px solid #ffffff",
              borderRadius: "9999px",
              fontSize: "17px",
              lineHeight: 1,
              fontWeight: 700,
            }}
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            onClick={onToggleCollapse}
          >
            <span aria-hidden="true" style={{ fontSize: "17px", lineHeight: 1, marginTop: "-1px" }}>
              {collapsed ? "›" : "‹"}
            </span>
          </button>

          <div className={`mb-[9px] px-3 text-[9px] uppercase tracking-[0.12em] text-[#8a849c] ${collapsed ? "md:hidden" : ""}`}>
            Workspace
          </div>
          <nav className="flex flex-col gap-[5px]">
            {items.map((item) => {
              const active = item.path === "/" ? activePath === "/" || activePath === "/home" : activePath === item.path;
              return (
                <a
                  key={item.path}
                  href={item.path}
                  className={`flex h-[45px] items-center gap-[13px] overflow-hidden rounded-[10px] px-3 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#ede7ff] text-[#5f3dc4] shadow-[inset_3px_0_0_#7048e8]"
                      : "text-[#615b70] hover:bg-[#f3f0ff] hover:text-[#5f3dc4]"
                  } ${collapsed ? "md:justify-center md:px-0" : ""}`}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate(item.path);
                    onCloseMobile();
                  }}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center text-[17px] ${active ? "text-[#7048e8]" : "text-[#8a849c]"}`} aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className={`overflow-hidden text-ellipsis ${collapsed ? "md:hidden" : ""}`}>{item.label}</span>
                </a>
              );
            })}
          </nav>

          <div className={`mt-auto border-t border-[#ebe7f5] px-[11px] pb-1 pt-[13px] text-[9px] leading-[1.5] text-[#8a849c] ${collapsed ? "md:hidden" : ""}`}>
            Agency & campaign workspace<br />Demo workspace
          </div>
        </div>
      </aside>
    </>
  );
}
