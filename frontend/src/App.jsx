import React, { useEffect, useState } from "react";
import Header from "./components/Header";
import Sidebar from "./components/Sidebar";
import Footer from "./components/Footer";
import Home from "./pages/Home";
import AddInfluencerCampaign from "./pages/AddInfluencerCampaign";
import EditingGoLive from "./pages/EditingGoLive";
import PipelineSummary from "./pages/PipelineSummary";
import MetaAdsPerformance from "./pages/MetaAdsPerformance";
import BlankPage from "./pages/BlankPage";
import AgencyDetails from "./pages/AgencyDetails";
import CategoriesServices from "./pages/CategoriesServices";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";
import Toaster from "./components/Toaster";
import { useAuth } from "./context/AuthContext";

const routeTitles = {
  "/": "Home",
  "/home": "Home",
  "/add-influencer-campaign": "Add Campaign",
  "/pipeline-summary": "Pipeline Summary",
  "/editing-go-live": "Editing & Go-Live",
  "/meta-ads-performance": "Meta Ads Performance",
  "/agency-details": "Agency Details",
  "/categories-services": "Categories & Services",
  "/login": "Sign in",
};

// Vite sets BASE_URL to "/" in dev and "/brand-workspace/" in the production
// build. Trailing slash removed so we can prefix/strip it cleanly.
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "");

const LEGACY_PATHS = { "/edit-performance-details": "/editing-go-live" };

function normalisePath(path) {
  if (!path) return "/";
  let clean = path.split("?")[0].replace(/\/+$/, "");
  // Strip the deploy base (e.g. "/brand-workspace") so routes match "/login" etc.
  if (BASE && clean.startsWith(BASE)) clean = clean.slice(BASE.length);
  clean = clean || "/";
  // Old URLs that were renamed — keep bookmarks and shared links working.
  return LEGACY_PATHS[clean] || clean;
}

function readCollapsedPreference() {
  try {
    return window.localStorage.getItem("brand-workspace-sidebar-collapsed") === "1";
  } catch {
    return false;
  }
}

export default function App() {
  const { isAuthenticated } = useAuth();
  const [pathname, setPathname] = useState(() => normalisePath(window.location.pathname));
  const [collapsed, setCollapsed] = useState(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);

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
    if (next !== pathname) {
      // Write the real URL with the deploy base prefix ("" in dev).
      window.history.pushState({}, "", BASE + next);
      setPathname(next);
    }
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  // Public route: the login page renders on its own, without the app shell.
  if (pathname === "/login") {
    // Already signed in? Send them to where they were headed (or home).
    if (isAuthenticated) {
      let redirect = "/";
      try {
        redirect = window.sessionStorage.getItem("brand-workspace-redirect") || "/";
        window.sessionStorage.removeItem("brand-workspace-redirect");
      } catch {
        redirect = "/";
      }
      navigate(redirect);
      return null;
    }
    return <Login onNavigate={navigate} redirectTo="/" />;
  }

  let page = <BlankPage />;
  if (pathname === "/" || pathname === "/home") page = <Home />;
  else if (pathname === "/add-influencer-campaign") page = <AddInfluencerCampaign onNavigate={navigate} />;
  else if (pathname === "/pipeline-summary") page = <PipelineSummary />;
  else if (pathname === "/editing-go-live") page = <EditingGoLive />;
  else if (pathname === "/meta-ads-performance") page = <MetaAdsPerformance />;
  else if (pathname === "/agency-details") page = <AgencyDetails />;
  else if (pathname === "/categories-services") page = <CategoriesServices />;

  const pageTitle = routeTitles[pathname] || "Brand Workspace";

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
          <main className="min-w-0 flex-1 overflow-x-hidden">{page}</main>
          <Footer />
        </div>
      </div>
      <Toaster />
    </ProtectedRoute>
  );
}
