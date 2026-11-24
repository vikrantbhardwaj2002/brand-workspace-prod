import React from "react";

const navItems = [
  { path: "/", label: "Home", icon: "⌂" },
  { path: "/editing-go-live", label: "Editing & Go-Live", icon: "↗" },
  { path: "/meta-ads-performance", label: "Meta Ads Performance", icon: "◎" },
  { path: "/add-influencer-campaign", label: "Add Campaign", icon: "+" },
  { path: "/agency-details", label: "Agencies", icon: "▤" },
  { path: "/categories-services", label: "Categories & Services", icon: "☰" },
];

export default function Sidebar({ collapsed, mobileOpen, activePath, onToggleCollapse, onNavigate, onCloseMobile }) {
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
        className={`fixed inset-y-0 left-0 z-40 w-[270px] shrink-0 bg-[#203443] text-slate-200 shadow-[10px_0_34px_rgba(15,34,46,0.18)] transition-[transform,width] duration-200 md:relative md:z-30 md:min-h-screen md:shadow-none ${
          collapsed ? "md:w-[78px]" : "md:w-[252px]"
        } ${mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
        aria-label="Main navigation"
      >
        <div className="sticky top-0 flex h-dvh min-h-[520px] flex-col px-[13px] pb-3.5 pt-5 md:px-[13px]">
          <div className={`mb-7 flex h-12 min-w-0 items-center gap-[11px] px-[9px] ${collapsed ? "md:px-2" : ""}`}>
            <div className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-[11px] bg-[#4c7780] text-[17px] font-extrabold text-white">
              B
            </div>
            <div className={`min-w-0 overflow-hidden whitespace-nowrap ${collapsed ? "md:hidden" : ""}`}>
              <div className="text-[13px] font-bold tracking-[0.01em] text-white">Brand Workspace</div>
              <div className="mt-[3px] text-[9px] text-[#a9bbc3]">Campaign workspace</div>
            </div>
          </div>

          <button
            className="absolute -right-[15px] top-6 z-50 hidden h-[30px] w-[30px] items-center justify-center bg-[#4c7780] text-white shadow-[0_3px_10px_rgba(8,20,28,0.45)] transition hover:bg-[#5c8a94] md:flex"
            style={{
              padding: 0,
              border: "2px solid #dcedf1",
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

          <div className={`mb-[9px] px-3 text-[9px] uppercase tracking-[0.12em] text-[#90a8b2] ${collapsed ? "md:hidden" : ""}`}>
            Workspace
          </div>
          <nav className="flex flex-col gap-[5px]">
            {navItems.map((item) => {
              const active = item.path === "/" ? activePath === "/" || activePath === "/home" : activePath === item.path;
              return (
                <a
                  key={item.path}
                  href={item.path}
                  className={`flex h-[45px] items-center gap-[13px] overflow-hidden rounded-[10px] px-3 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#355b68] text-white shadow-[inset_3px_0_0_#8ab8b8]"
                      : "text-[#c4d3d9] hover:bg-[#2b4656] hover:text-white"
                  } ${collapsed ? "md:justify-center md:px-0" : ""}`}
                  aria-current={active ? "page" : undefined}
                  title={collapsed ? item.label : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigate(item.path);
                    onCloseMobile();
                  }}
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center text-[17px] ${active ? "text-[#d7eeee]" : "text-[#b3c9cf]"}`} aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className={`overflow-hidden text-ellipsis ${collapsed ? "md:hidden" : ""}`}>{item.label}</span>
                </a>
              );
            })}
          </nav>

          <div className={`mt-auto border-t border-white/10 px-[11px] pb-1 pt-[13px] text-[9px] leading-[1.5] text-[#8fa7b0] ${collapsed ? "md:hidden" : ""}`}>
            Agency & campaign workspace<br />Demo workspace
          </div>
        </div>
      </aside>
    </>
  );
}
