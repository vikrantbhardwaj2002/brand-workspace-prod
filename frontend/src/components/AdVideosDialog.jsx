import React, { useEffect, useState } from "react";
import AdVideosSection from "./AdVideosSection";
import { dialogStyles } from "./CampaignEditDialog";

// The Ad Videos of one campaign, on their own. Opened from the ad video columns of the Home table.
// Escape and a click outside do nothing while something is being saved or a row is not saved yet.
export default function AdVideosDialog({ campaign, user, onClose, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false); // a status dialog is open on top
  const locked = busy || draft || statusOpen;

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape" && !locked) onClose();
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [locked, onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  return (
    <div
      className="bw-edit-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !locked) onClose(); }}
    >
      <style>{dialogStyles}</style>
      <section role="dialog" aria-modal="true" aria-labelledby="ad-videos-title" className="bw-edit-dialog" style={{ height: "auto", maxWidth: 940 }}>
        <header className="bw-edit-header">
          <div>
            <h2 id="ad-videos-title" className="bw-edit-heading">Ad Videos · {campaign.influencer_name || "Influencer"}</h2>
            <p className="bw-edit-subtitle">Campaign {campaign.id}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="bw-edit-close" aria-label="Close dialog">×</button>
        </header>
        <div className="bw-edit-body">
          <AdVideosSection key={campaign.id} campaign={campaign} user={user} onChanged={onChanged}
            onBusy={setBusy} onDraft={setDraft} onDialogOpen={setStatusOpen} />
        </div>
      </section>
    </div>
  );
}
