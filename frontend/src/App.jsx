import React, { useEffect, useRef, useState } from "react";
import Header from "./components/Header";
import Sidebar from "./components/Sidebar";
import Footer from "./components/Footer";
import Home from "./pages/Home";
import AddInfluencerCampaign from "./pages/AddInfluencerCampaign";
import EditCampaign from "./pages/EditCampaign";
import EditingGoLive from "./pages/EditingGoLive";
import PipelineSummary from "./pages/PipelineSummary";
import InfluencerPerformance from "./pages/InfluencerPerformance";
import BlankPage from "./pages/BlankPage";
import AgencyDetails from "./pages/AgencyDetails";
import CategoriesServices from "./pages/CategoriesServices";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";
import Toaster from "./components/Toaster";
import { useAuth } from "./context/AuthContext";
import { isPerfOnly, PERF_ONLY_HOME } from "./utils/auth";

const routeTitles = {
  "/": "Home",
  "/home": "Home",
  "/add-influencer-campaign": "Add Campaign",
  "/pipeline-summary": "Pipeline Summary",
  "/editing-go-live": "Editing & Go-Live",
  "/influencer-performance": "Influencer Performance",
  "/agency-details": "Agency Details",
  "/categories-services": "Categories & Services",
  "/login": "Sign in",
};

// Vite's BASE_URL ("base" in vite.config.js; "/" on Cloudflare Pages). Trailing slash removed so
// we can prefix/strip it cleanly, and kept so the app still works if it is ever served under a path.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const LEGACY_PATHS = { "/edit-performance-details": "/editing-go-live", "/meta-ads-performance": "/influencer-performance" };

function normalisePath(path) {
  if (!path) return "/";
  let clean = path.split("?")[0].replace(/\/+$/, "");
  // Strip the deploy base (e.g. "/brand-workspace") so routes match "/login" etc.
  if (BASE && clean.startsWith(BASE)) clean = clean.slice(BASE.length);
  clean = clean || "/";
  // Old URLs that were renamed — keep bookmarks and shared links working.
  return LEGACY_PATHS[clean] || clean;
}

// The page a sign-in redirect leads to: perf-team-only users have one page, but keep its filters.
function afterSignIn(target, perfOnly) {
  if (!perfOnly) return target;
  return normalisePath(target) === PERF_ONLY_HOME ? target : PERF_ONLY_HOME;
}

function readCollapsedPreference() {
  try {
    return window.localStorage.getItem("brand-workspace-sidebar-collapsed") === "1";
  } catch {
    return false;
  }
}

export default function App() {
  const { isAuthenticated, user } = useAuth();
  const [pathname, setPathname] = useState(() => normalisePath(window.location.pathname));
  const [collapsed, setCollapsed] = useState(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Perf-team-only users may open just Editing & Go-Live. Any other page (typed URL, bookmark,
  // back button) is replaced with it, so Back does not bounce them in a loop.
  const perfOnly = isAuthenticated && isPerfOnly(user);
  const blockedForPerf = perfOnly && pathname !== "/login" && pathname !== PERF_ONLY_HOME;
  useEffect(() => {
    if (!blockedForPerf) return;
    window.history.replaceState({}, "", BASE + PERF_ONLY_HOME);
    setPathname(PERF_ONLY_HOME);
  }, [blockedForPerf]);

  // Signed in but on /login: go where they were headed (or home). In an effect, not during render,
  // because it changes the browser history; the ref keeps it to one redirect per visit.
  const signedInOnLogin = pathname === "/login" && isAuthenticated;
  const leavingLogin = useRef(false);
  useEffect(() => {
    if (!signedInOnLogin) { leavingLogin.current = false; return; }
    if (leavingLogin.current) return;
    leavingLogin.current = true;
    let redirect = "/";
    try {
      redirect = window.sessionStorage.getItem("brand-workspace-redirect") || "/";
      window.sessionStorage.removeItem("brand-workspace-redirect");
    } catch {
      redirect = "/";
    }
    navigate(afterSignIn(redirect, perfOnly));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedInOnLogin]);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalisePath(window.location.pathname));
      setMobileOpen(false);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("brand-workspace-sidebar-collapsed", collapsed ? "1" : "0");
    } catch {
      // Local storage is optional in this prototype.
    }
  }, [collapsed]);

  function navigate(path) {
    const next = normalisePath(path);
    // A "?…" part (filters in the link) is kept in the URL; routes match on the path only.
    const query = String(path || "").includes("?") ? String(path).slice(String(path).indexOf("?")) : "";
    if (next !== pathname) {
      // Write the real URL with the deploy base prefix ("" in dev).
      window.history.pushState({}, "", BASE + next + query);
      setPathname(next);
    }
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  // Public route: the login page renders on its own, without the app shell.
  if (pathname === "/login") {
    // Already signed in: the effect above sends them on.
    if (isAuthenticated) return null;
    return <Login onNavigate={navigate} redirectTo="/" afterSignIn={afterSignIn} />;
  }

  // Render nothing for the moment before the redirect above runs, so other pages never load.
  if (blockedForPerf) return null;

  let page = <BlankPage />;
  if (pathname === "/" || pathname === "/home") page = <Home />;
  else if (pathname === "/add-influencer-campaign") page = <AddInfluencerCampaign onNavigate={navigate} />;
  else if (pathname === "/pipeline-summary") page = <PipelineSummary />;
  else if (pathname === "/editing-go-live") page = <EditingGoLive />;
  else if (pathname === "/influencer-performance") page = <InfluencerPerformance />;
  else if (pathname === "/agency-details") page = <AgencyDetails />;
  else if (pathname === "/categories-services") page = <CategoriesServices />;
  else if (/^\/edit-campaign\/\d+$/.test(pathname)) page = <EditCampaign campaignId={pathname.split("/").pop()} onNavigate={navigate} />;

  const pageTitle = routeTitles[pathname] || (pathname.startsWith("/edit-campaign/") ? "Edit Campaign" : "Brand Workspace");

  // Every app route below is protected: unauthenticated users are redirected
  // to /login by ProtectedRoute.
  return (
    <ProtectedRoute currentPath={pathname} onNavigate={navigate}>
      <div className="flex min-h-screen bg-slate-50 font-sans text-ink-800">
        <Sidebar
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          activePath={pathname}
          onToggleCollapse={() => setCollapsed((value) => !value)}
          onNavigate={navigate}
          onCloseMobile={() => setMobileOpen(false)}
        />
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <Header title={pageTitle} onMenuClick={() => setMobileOpen(true)} onNavigate={navigate} />
          {/* overflow-x-clip (not hidden): it must not become a scroll box, so sticky parts of a page (Edit Campaign's section menu) stick to the window. */}
          <main className="min-w-0 flex-1 overflow-x-clip">{page}</main>
          <Footer />
        </div>
      </div>
      <Toaster />
    </ProtectedRoute>
  );
}
