import React, { useCallback, useEffect, useRef, useState } from "react";
import { addAdVideoActivity, createAdVideo, getAdVideos, getUsersWithRoles, updateAdVideo, updateAdVideoAds } from "../utils/api";
import {
  STATUS_DIALOG_CONFIG, AD_VIDEO_TYPE, AD_VIDEO_TYPE_LABELS, ADS_FIELD_MAX, adVideoCounts, canManageAdVideos, isAdVideoLocked,
  isApproved, isCampaignActiveStatus, isDirectAdVideo,
} from "../utils/workflows";
import { toastError, toastSuccess } from "../utils/toast";
import EditorStatusActivityDialog, { displayDate, statusBadgeClass } from "./EditorStatusActivityDialog";

// "Ad Videos" of one campaign: add a video (Perf cut with its editor, or Direct with its Meta Ads Code),
// open its Ad Video Status.
// Shown in AdVideosDialog. Every change here is saved at once.
//   onChanged()          something was saved (the page refreshes its campaign row)
//   onDraft(bool)        a row is being added or changed and is not saved yet
//   onDialogOpen(bool)   a status dialog is open on top (Escape must close only that one)
const NEW = "new";
// Laptop: a table. Phone and tablet (920px and less): every ad video is a card, so nothing is off-screen.
const styles = `
.av-head{flex-wrap:wrap}
.av-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}
.av-table th{padding:9px 12px;background:#faf9fe;color:#1f2937;font-size:11px;font-weight:600;text-align:left;white-space:nowrap}
.av-table td{padding:10px 12px;border-top:1px solid #eeebf6;text-align:left;vertical-align:middle;overflow-wrap:anywhere}
.av-name{font-weight:700;white-space:nowrap}
.av-badge{display:inline-block;margin:0;padding:4px 8px;border:0;border-radius:6px;font-family:inherit;font-size:10px;font-weight:700;line-height:1.3;white-space:nowrap;cursor:pointer}
.av-badge:hover{filter:brightness(.96)}
.av-badge:disabled{cursor:not-allowed;opacity:.6}
.av-muted{color:#8a849c}
.av-nowrap{white-space:nowrap}
.av-actions{display:flex;gap:6px}
.av-small{min-height:30px!important;padding:0 12px!important;font-size:10px!important;white-space:nowrap}
.av-input{height:34px}
.av-table td.av-empty{padding:22px 15px;color:#8a849c;font-size:11px;text-align:center}
@media(max-width:920px){
.av-table,.av-table tbody,.av-table tr,.av-table td{display:block}
.av-table thead{display:none}
.av-table tr{padding:10px 12px;border-top:1px solid #eeebf6}
.av-table tr:first-child{border-top:0}
.av-table td{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:5px 0;border:0;text-align:right}
.av-table td::before{content:attr(data-label);flex:0 0 72px;color:#6e6880;font-size:10px;font-weight:650;text-align:left}
.av-table td:empty{display:none}
.av-table td.av-name{font-size:12px}
.av-table td.av-name::before,.av-table td.av-act::before,.av-table td.av-empty::before{display:none}
.av-table td.av-empty{justify-content:center;text-align:center}
.av-table td.av-act .av-actions{width:100%}
.av-table td.av-act .av-actions button{flex:1}
.av-badge{padding:6px 10px}
.av-small{min-height:36px!important}
.av-input{height:40px}
.av-head .bw-edit-section-title{flex:1 1 100%}
}
`;

const stopEnter = (event) => { if (event.key === "Enter") event.preventDefault(); };

export default function AdVideosSection({ campaign, user, onChanged, onBusy, onDraft, onDialogOpen }) {
  const campaignId = campaign?.id;
  const [videos, setVideos] = useState(campaign?.ad_videos ?? []);
  const [editors, setEditors] = useState([]);
  const [draft, setDraft] = useState(null); // { id: NEW | video id, video_type, note, editor_id, meta_ads_code }
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState(null); // { id, type }

  const canManage = canManageAdVideos(user?.roles);
  const approved = isApproved(campaign ?? {}); // new ad videos: once the draft is approved
  const active = isCampaignActiveStatus(campaign?.approval_status); // existing ones: while the campaign is not Dropped
  const counts = adVideoCounts(videos);

  const reload = useCallback(async () => {
    const rows = await getAdVideos(campaignId);
    setVideos(Array.isArray(rows) ? rows : []);
  }, [campaignId]);

  useEffect(() => {
    if (!canManage) return undefined;
    let active = true;
    getUsersWithRoles()
      .then((rows) => { if (active) setEditors(rows.filter((u) => u.roles.includes("editor"))); })
      .catch(() => { if (active) toastError(null, "Editors could not be loaded. Close and open the dialog again."); });
    return () => { active = false; };
  }, [canManage]);

  const setDraftRow = (next) => { setDraft(next); onDraft?.(Boolean(next)); };
  const setBusy = (value) => { setSaving(value); onBusy?.(value); };
  const openDialog = (next) => { setDialog(next); onDialogOpen?.(Boolean(next)); };

  async function saveDraft() {
    if (saving) return;
    setBusy(true);
    try {
      const isNewVideo = draft.id === NEW;
      const isDirectDraft = draft.video_type === AD_VIDEO_TYPE.DIRECT;
      if (isNewVideo && !isDirectDraft && !draft.editor_id) throw new Error("Choose the editor who makes this perf cut.");
      if (isNewVideo && isDirectDraft && !draft.meta_ads_code.trim()) throw new Error("Enter the influencer's Meta Ads Code.");
      const body = isDirectDraft
        ? { note: draft.note.trim(), ...(isNewVideo ? { video_type: draft.video_type, meta_ads_code: draft.meta_ads_code.trim() } : {}) }
        : { note: draft.note.trim(), editor_id: draft.editor_id ? Number(draft.editor_id) : null, ...(isNewVideo ? { video_type: draft.video_type } : {}) };
      const saved = isNewVideo ? await createAdVideo(campaignId, body) : await updateAdVideo(draft.id, body);
      setVideos((list) => (list.some((v) => v.id === saved.id) ? list.map((v) => (v.id === saved.id ? saved : v)) : [...list, saved]));
      setDraftRow(null);
      toastSuccess(isNewVideo && isDirectDraft
        ? `Ad Video ${saved.video_no} saved and sent to the perf team.`
        : `Ad Video ${saved.video_no} saved.`);
      onChanged?.();
    } catch (error) {
      toastError(error, "The ad video could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  // Set when a status step is saved in the open dialog: closing it then reloads the list (a step can
  // change more than the row it was saved on). Closing without saving needs no reload.
  const savedInDialog = useRef(false);
  async function addActivity(activity) {
    const saved = await addAdVideoActivity(dialog.id, dialog.type, activity);
    setVideos((list) => list.map((v) => (v.id === saved.id ? saved : v)));
    savedInDialog.current = true;
    onChanged?.();
  }
  // Ads Name / Perf Live Date (Ads details in the dialog): saved on their own, the status stays the same.
  async function saveAds(ads) {
    const saved = await updateAdVideoAds(dialog.id, ads);
    setVideos((list) => list.map((v) => (v.id === saved.id ? saved : v)));
    savedInDialog.current = true;
    onChanged?.();
  }
  function closeStatusDialog() {
    openDialog(null);
    if (savedInDialog.current) reload().catch(() => {});
    savedInDialog.current = false;
  }

  const button = (label, onClick, primary = false, disabled = false) => (
    <button type="button" onClick={onClick} disabled={saving || disabled}
      className={`bw-edit-button av-small${primary ? " bw-edit-button-primary" : ""}`}>{label}</button>
  );
  const badge = (video, type, status) => (
    <button type="button" disabled={saving} onClick={() => openDialog({ id: video.id, type })} title="Open the Ad Video Status"
      className={`av-badge ring-1 ring-inset ${statusBadgeClass(status)}`}>{status || "—"}</button>
  );

  // The row being added or changed: type (new only), note, and the editor (Perf cut) or Meta Ads Code (Direct).
  // Only the first editor is chosen here; later changes are "Editor Changed" in the Ad Video Status.
  const draftCells = (video) => {
    const isNewVideo = !video;
    const isDirectDraft = draft.video_type === AD_VIDEO_TYPE.DIRECT;
    return (
      <>
        <td data-label="Type">
          {isNewVideo ? (
            <select className="bw-edit-input av-input" value={draft.video_type} aria-label="Type" disabled={saving}
              onChange={(e) => setDraft({ ...draft, video_type: e.target.value })}>
              {Object.values(AD_VIDEO_TYPE).map((type) => <option key={type} value={type}>{AD_VIDEO_TYPE_LABELS[type]}</option>)}
            </select>
          ) : AD_VIDEO_TYPE_LABELS[video.video_type]}
        </td>
        <td data-label="Note">
          <input className="bw-edit-input av-input" value={draft.note} maxLength={200} placeholder="e.g. 10 sec hook" aria-label="Note" disabled={saving}
            onKeyDown={stopEnter} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
        </td>
        <td data-label={isDirectDraft ? "Meta Ads Code" : "Editor"} colSpan={2}>
          {isDirectDraft && isNewVideo ? (
            <input className="bw-edit-input av-input" value={draft.meta_ads_code} maxLength={ADS_FIELD_MAX} disabled={saving}
              placeholder="Meta Ads Code (partnership ad code) *" aria-label="Meta Ads Code"
              onKeyDown={stopEnter} onChange={(e) => setDraft({ ...draft, meta_ads_code: e.target.value })} />
          ) : isDirectDraft ? (
            <span className="av-muted">{video.meta_ads_code || "—"}</span>
          ) : video?.editor_assigned_to_id ? (
            <span title="Change the editor in the Ad Video Status (Editor Changed)">{video.editor_assigned_to}</span>
          ) : (
            <select className="bw-edit-input av-input" value={draft.editor_id} aria-label="Editor" disabled={saving}
              onChange={(e) => setDraft({ ...draft, editor_id: e.target.value })}>
              <option value="">{isNewVideo ? "Choose editor *" : "Unassigned"}</option>
              {editors.map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}
            </select>
          )}
        </td>
        <td className="av-act" colSpan={2}>
          <div className="av-actions">
            {button(saving ? "Saving…" : "Save", saveDraft, true)}
            {button("Cancel", () => setDraftRow(null))}
          </div>
        </td>
      </>
    );
  };

  const openVideo = dialog ? videos.find((v) => v.id === dialog.id) : null;

  return (
    <section className="bw-edit-section">
      <style>{styles}</style>
      <div className="bw-edit-section-head av-head">
        <h3 className="bw-edit-section-title">{videos.length} ad video{videos.length === 1 ? "" : "s"}</h3>
        {videos.length > 0 && (
          <span className="bw-edit-section-count">
            {counts.total ? `${counts.ready} of ${counts.total} ready · ${counts.live} of ${counts.total} live` : "All dropped"}
          </span>
        )}
        {canManage && (
          <span title={approved ? undefined : "Available once the draft is approved"} style={{ marginLeft: "auto" }}>
            {button("+ Add Ad Video", () => setDraftRow({ id: NEW, video_type: AD_VIDEO_TYPE.PERF_CUT, note: "", editor_id: "", meta_ads_code: "" }), true, !approved || Boolean(draft))}
          </span>
        )}
      </div>
      <table className="av-table">
        <colgroup>{["10%", "10%", "21%", "15%", "11%", "21%", "12%"].map((width, i) => <col key={i} style={{ width }} />)}</colgroup>
        <thead>
          <tr>{["Ad Video", "Type", "Note", "Editor", "Assigned", "Ad Video Status", ""].map((h, i) => <th key={i}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {videos.length === 0 && draft?.id !== NEW && (
            <tr>
              <td colSpan={7} className="av-empty">
                No ad videos added.{canManage && !approved ? " They can be added once the campaign's draft is approved." : ""}
              </td>
            </tr>
          )}
          {videos.map((v) => {
            const finished = isAdVideoLocked(v); // editing done (Sent for performance, Live) or Dropped
            return (
              <tr key={v.id}>
                <td className="av-name">Ad Video {v.video_no}</td>
                {draft?.id === v.id ? draftCells(v) : (
                  <>
                    <td data-label="Type">{AD_VIDEO_TYPE_LABELS[v.video_type]}</td>
                    <td data-label="Note">{v.note || "—"}</td>
                    <td data-label="Editor" className={v.editor_assigned_to ? undefined : "av-muted"}>
                      {isDirectAdVideo(v) ? "—" : v.editor_assigned_to || "Unassigned"}
                    </td>
                    <td data-label="Assigned">{displayDate(v.editor_assigned_date)}</td>
                    <td data-label="Ad Video Status">{badge(v, "video", v.video_status)}</td>
                    <td className="av-act">
                      {canManage && active && !finished ? (
                        <div className="av-actions">
                          {button("Edit", () => setDraftRow({
                            id: v.id, video_type: v.video_type, note: v.note, meta_ads_code: v.meta_ads_code,
                            editor_id: v.editor_assigned_to_id ? String(v.editor_assigned_to_id) : "",
                          }), false, Boolean(draft))}
                        </div>
                      ) : null}
                    </td>
                  </>
                )}
              </tr>
            );
          })}
          {draft?.id === NEW && (
            <tr>
              <td className="av-name">New ad video</td>
              {draftCells(null)}
            </tr>
          )}
        </tbody>
      </table>
      {openVideo && (
        <EditorStatusActivityDialog
          campaign={openVideo}
          config={STATUS_DIALOG_CONFIG[dialog.type]}
          workflowKey={dialog.type}
          user={user}
          onClose={closeStatusDialog}
          onAdd={addActivity}
          onSaveAds={saveAds}
        />
      )}
    </section>
  );
}
