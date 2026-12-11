import { useEffect, useRef, useState } from "react";
import { getCampaigns, getCampaign, getViews, updateCampaign, addCampaignActivity, saveViews, getCurrentUser } from "../utils/api";
import CampaignFilters from "../components/CampaignFilters";
import CampaignTable from "../components/CampaignTable";
import CampaignEditDialog from "../components/CampaignEditDialog";
import AdVideosDialog from "../components/AdVideosDialog";
import ApprovalDialog from "../components/ApprovalDialog";
import ViewConfiguration from "../components/ViewConfiguration";
import { toastError } from "../utils/toast";
import { startHomeDashboard } from "./homeDashboard";

const homeStyles = ":root{--bg:#f8f7fc;--surface:#fff;--text:#25213a;--muted:#6e6880;--line:#e8e5f2;--accent:#7048e8;--accent-soft:#f3f0ff;--green:#19765c;--green-soft:#e9f4ef;--amber:#93620c;--amber-soft:#fbf3e3;--red:#ad514e;--red-soft:#f9eeed;--teal:#7048e8;--teal-soft:#f3f0ff;--violet:#6d648f;--violet-soft:#f1eff7;--shadow:0 4px 18px rgba(37,33,58,.045)}\n*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif}\n.dashboard-header{background:#fff;border-bottom:1px solid var(--line);padding:14px 2.5%}.header-inner,.dashboard-main{max-width:1540px;margin:0 auto}.brandline{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}h1{font-size:19px;line-height:1.25;margin:0;font-weight:750;letter-spacing:-.35px}.subtitle{font-size:12px;color:var(--muted);margin-top:5px}.period-pill{font-size:11px;color:#4d5f9f;background:var(--accent-soft);border:1px solid #dce4ff;border-radius:30px;padding:7px 11px}\n.dashboard-main{padding:16px 2.5% 32px}.section-heading{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}.section-heading h2{font-size:15px;margin:0;font-weight:720}.section-heading p{font-size:11px;color:var(--muted);margin:5px 0 0;line-height:1.5}\n.home-page{position:relative}.home-content.is-loading{visibility:hidden}.home-loading{position:absolute;inset:0 0 auto 0;min-height:320px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;font-size:13px;color:var(--muted);z-index:1}.home-spinner{width:28px;height:28px;border:3px solid var(--line);border-top-color:var(--accent);border-radius:50%;animation:home-spin .8s linear infinite}@keyframes home-spin{to{transform:rotate(360deg)}}";

export default function Home() {
  const scriptHostRef = useRef(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editCampaign, setEditCampaign] = useState(null);
  const [editCampaignIndex, setEditCampaignIndex] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [videosCampaign, setVideosCampaign] = useState(null); // campaign whose Ad Videos dialog is open
  const [approvalCampaign, setApprovalCampaign] = useState(null);
  const [approvalIndex, setApprovalIndex] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const trackedDocumentListeners = [];
    const trackedWindowListeners = [];
    const originalDocumentAdd = document.addEventListener;
    const originalWindowAdd = window.addEventListener;

    const handleEditCampaign = (event) => {
      const campaign = event.detail?.campaign;
      const index = event.detail?.index;
      if (!campaign) return;
      setEditCampaign({ ...campaign });
      setEditCampaignIndex(Number.isInteger(index) ? index : null);
    };
    window.addEventListener("brand-workspace:edit-campaign", handleEditCampaign);

    const handleOpenApproval = (event) => {
      const campaign = event.detail?.campaign;
      const index = event.detail?.index;
      if (!campaign) return;
      setApprovalCampaign({ ...campaign });
      setApprovalIndex(Number.isInteger(index) ? index : null);
    };
    window.addEventListener("brand-workspace:open-approval", handleOpenApproval);

    const handleOpenVideos = (event) => {
      if (event.detail?.campaign) setVideosCampaign(event.detail.campaign);
    };
    window.addEventListener("brand-workspace:open-ad-videos", handleOpenVideos);

    // Month / Year changed in the filters: load that period from the server, then let the script redraw.
    // The array is replaced in place, so the script's `campaigns` and row indexes stay valid.
    let dateRequest = 0;
    const handleDateFilter = async (event) => {
      const requestId = ++dateRequest;
      try {
        const rows = await getCampaigns(event.detail || {});
        if (cancelled || requestId !== dateRequest) return;
        const list = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
        if (!Array.isArray(list)) return;
        list.splice(0, list.length, ...rows);
        window.dispatchEvent(new CustomEvent("brand-workspace:campaigns-reloaded"));
      } catch (error) {
        if (!cancelled && requestId === dateRequest) toastError(error instanceof Error ? error.message : "Campaigns could not be loaded.");
      }
    };
    window.addEventListener("brand-workspace:date-filter", handleDateFilter);

    const mount = async () => {
      try {
        // Default period: this year, all months (the same as the filter's default).
        const [campaigns, views, me] = await Promise.all([
          getCampaigns({ years: [new Date().getFullYear()] }), getViews(), getCurrentUser(),
        ]);
        if (cancelled || !scriptHostRef.current) return;

        setCurrentUser(me);
        window.__INFLUENCER_DASHBOARD_DATA__ = { campaigns, views, user: me };
        window.__INFLUENCER_DASHBOARD_API__ = { updateCampaign, saveViews };

        // Let ViewConfiguration hydrate from window globals before the script runs.
        window.dispatchEvent(new CustomEvent("brand-workspace:data-ready"));

        document.addEventListener = function (type, listener, options) {
          trackedDocumentListeners.push([type, listener, options]);
          return originalDocumentAdd.call(this, type, listener, options);
        };
        window.addEventListener = function (type, listener, options) {
          trackedWindowListeners.push([type, listener, options]);
          return originalWindowAdd.call(this, type, listener, options);
        };

        try {
          startHomeDashboard();
        } finally {
          document.addEventListener = originalDocumentAdd;
          window.addEventListener = originalWindowAdd;
        }
        setLoading(false);
      } catch (error) {
        console.error("Unable to load influencer dashboard", error);
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Unable to load dashboard");
          setLoading(false);
        }
      }
    };

    mount();
    return () => {
      cancelled = true;
      window.removeEventListener("brand-workspace:edit-campaign", handleEditCampaign);
      window.removeEventListener("brand-workspace:open-approval", handleOpenApproval);
      window.removeEventListener("brand-workspace:open-ad-videos", handleOpenVideos);
      window.removeEventListener("brand-workspace:date-filter", handleDateFilter);
      trackedDocumentListeners.forEach(([type, listener, options]) => document.removeEventListener(type, listener, options));
      trackedWindowListeners.forEach(([type, listener, options]) => window.removeEventListener(type, listener, options));
      if (scriptHostRef.current) scriptHostRef.current.replaceChildren();
      document.body.style.overflow = "";
      delete window.__INFLUENCER_DASHBOARD_DATA__;
      delete window.__INFLUENCER_DASHBOARD_API__;
      delete window.__VIEW_CONFIGURATION__;
    };
  }, []);

  const closeEditDialog = () => { setEditCampaign(null); setEditCampaignIndex(null); };

  const closeApproval = () => { setApprovalCampaign(null); setApprovalIndex(null); };

  // An ad video was added or changed in the Ad Videos dialog (already saved): refresh its table row.
  const handleAdVideosChanged = async () => {
    const campaignId = videosCampaign?.id;
    if (campaignId == null) return;
    try {
      const fresh = await getCampaign(campaignId);
      const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
      const index = Array.isArray(localCampaigns) ? localCampaigns.findIndex((c) => c.id === campaignId) : -1;
      if (index < 0) return;
      localCampaigns[index] = fresh;
      window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", { detail: { campaign: fresh, index } }));
    } catch {
      // The video is saved; only the table row behind the dialog could not be refreshed.
      toastError(null, "Saved, but the table could not be refreshed. Reload the page.");
    }
  };

  // `activity` already carries any stage fields (e.g. "Live" → live_date + video_link);
  // the server saves them on the campaign together with the step, in one call.
  const handleApprovalActivity = async (activity) => {
    if (approvalIndex === null || approvalIndex === undefined) return;
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    const base = (Array.isArray(localCampaigns) && localCampaigns[approvalIndex]) || approvalCampaign;
    const saved = await addCampaignActivity(base.id, "approval", activity);
    if (Array.isArray(localCampaigns)) localCampaigns[approvalIndex] = saved;
    setApprovalCampaign(saved); // refresh the dialog's history
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: saved, index: approvalIndex },
    }));
  };

  const handleSaveCampaign = async (updatedCampaign) => {
    if (!editCampaign) return;
    const totalCost = [updatedCampaign.influencer_fee, updatedCampaign.agency_fee, updatedCampaign.other_cost]
      .reduce((sum, v) => sum + (Number(v) || 0), 0);
    const nextCampaign = {
      ...editCampaign,
      ...updatedCampaign,
      poc: editCampaign.poc ?? updatedCampaign.poc ?? "",
      total_cost: totalCost,
      modified_at: new Date().toISOString(),
      modified_by: currentUser?.name || "Workspace User",
    };
    const saveKey = editCampaign.id;
    if (saveKey === null || saveKey === undefined) {
      throw new Error("Unable to identify this campaign. Close the dialog and open it again.");
    }
    const savedCampaign = await updateCampaign(saveKey, nextCampaign);
    const localCampaigns = window.__INFLUENCER_DASHBOARD_DATA__?.campaigns;
    if (Array.isArray(localCampaigns) && Number.isInteger(editCampaignIndex)) {
      localCampaigns[editCampaignIndex] = savedCampaign || nextCampaign;
    }
    window.dispatchEvent(new CustomEvent("brand-workspace:campaign-updated", {
      detail: { campaign: savedCampaign || nextCampaign, index: editCampaignIndex },
    }));
    closeEditDialog();
  };

  if (loadError) {
    return <div className="home-load-error">Dashboard could not be loaded: {loadError}</div>;
  }

  return (
    <>
      <style>{homeStyles}</style>
      <div className="home-page min-w-0 w-full bg-slate-50">
        {loading && (
          <div className="home-loading" role="status">
            <div className="home-spinner" aria-hidden="true" />
            Loading campaign dashboard…
          </div>
        )}
        {/* Hidden (not removed) while loading: the dashboard script needs the real layout to size the table. */}
        <div className={loading ? "home-content is-loading" : "home-content"} aria-busy={loading}>
        <div className="dashboard-header">
          <div className="header-inner brandline">
            <div>
              <h1>Campaign Overview</h1>
            </div>
            <div className="period-pill" id="periodPill">DEFAULT FILTER · ALL MONTHS</div>
          </div>
        </div>
        <main className="dashboard-main">
          <ViewConfiguration />

          <CampaignFilters />

          <CampaignTable />

          {/* Mounted only while open: it loads the service catalog when it mounts. */}
          {editCampaign && (
            <CampaignEditDialog
              open
              campaign={editCampaign}
              onClose={closeEditDialog}
              onSave={handleSaveCampaign}
            />
          )}
          {videosCampaign && (
            <AdVideosDialog
              campaign={videosCampaign}
              user={currentUser}
              onClose={() => setVideosCampaign(null)}
              onChanged={handleAdVideosChanged}
            />
          )}
          {approvalCampaign && (
            <ApprovalDialog
              campaign={approvalCampaign}
              user={currentUser}
              onClose={closeApproval}
              onAddActivity={handleApprovalActivity}
            />
          )}
          <div ref={scriptHostRef} aria-hidden="true" />
        </main>
        </div>
      </div>
    </>
  );
}