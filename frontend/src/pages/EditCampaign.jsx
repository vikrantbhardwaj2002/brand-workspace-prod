import { useEffect, useState } from "react";
import { getCampaign, updateCampaign } from "../utils/api";
import CampaignEditDialog from "../components/CampaignEditDialog";

// Edit Campaign as its own page (/edit-campaign/<id>), opened in a new tab from Home.
// After a save it stays open with the saved values, and tells the Home tab to refresh that row
// (CAMPAIGN_CHANNEL below). "Close tab" closes it.
export const CAMPAIGN_CHANNEL = "brand-workspace-campaigns";

export default function EditCampaign({ campaignId, onNavigate }) {
  const [campaign, setCampaign] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setCampaign(null);
    setError("");
    getCampaign(campaignId)
      .then((c) => { if (!cancelled) setCampaign(c); })
      .catch((e) => { if (!cancelled) setError(e?.message || "The campaign could not be loaded."); });
    return () => { cancelled = true; };
  }, [campaignId]);

  useEffect(() => {
    if (campaign?.influencer_name) document.title = `Edit · ${campaign.influencer_name}`;
  }, [campaign]);

  const handleSave = async (updated) => {
    const saved = await updateCampaign(campaign.id, { ...campaign, ...updated, poc: campaign.poc ?? updated.poc ?? "" });
    setCampaign(saved);
    try {
      const channel = new BroadcastChannel(CAMPAIGN_CHANNEL);
      channel.postMessage({ type: "campaign-updated", id: saved.id });
      channel.close();
    } catch {
      // Older browsers: the Home tab shows the change after a reload.
    }
  };

  // A tab opened from Home can close itself; one opened another way goes to Home instead.
  const handleClose = () => {
    window.close();
    setTimeout(() => { if (!window.closed) onNavigate?.("/"); }, 100);
  };

  if (error) return <div className="p-6 text-[13px] text-rose-600">{error}</div>;
  if (!campaign) return <div className="p-6 text-[13px] text-slate-500" role="status">Loading campaign…</div>;
  return <CampaignEditDialog open asPage campaign={campaign} onSave={handleSave} onClose={handleClose} />;
}
