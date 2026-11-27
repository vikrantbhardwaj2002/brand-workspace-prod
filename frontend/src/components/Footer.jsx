import React from "react";

export default function Footer() {
  return (
    <footer className="flex min-h-[42px] items-center justify-between gap-3 border-t border-slate-200 bg-white px-3.5 py-2.5 text-[9px] text-slate-400 sm:px-5 md:px-[26px] md:text-[10px]">
      <span>Brand Workspace · Campaign workspace</span>
      <span className="hidden text-slate-400 sm:inline">Prototype environment</span>
    </footer>
  );
}
