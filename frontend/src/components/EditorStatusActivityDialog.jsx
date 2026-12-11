
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  EDITOR_STATUS, WORKFLOWS, ADS_FIELD_MAX, currentStage, nextVideoStages, stageFieldsFor, addActivity, isWorkflowOpen, isFinalStage,
  canEditAdsDetails, checkAdsDetails,
} from "../utils/workflows";
import { toastError, toastSuccess } from "../utils/toast";
import { getUsersWithRoles } from "../utils/api";
import SendToField, { useSendTo } from "./SendToField";
import { SortableTh, useTableSort } from "./SortableHeader";

export const displayDate = (value) => {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

const timestampLabel = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
};

export function statusBadgeClass(status) {
  switch (String(status ?? "").toLowerCase()) {
    case "live":
    case "closed":
    case "approved":
    case "verified":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "wip":
    case "tracking":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "pending":
    case "pending data":
      return "bg-amber-50 text-amber-700 ring-amber-200";
    case "sent for approval":
      return "bg-violet-50 text-violet-700 ring-violet-200";
    case "editor changed":
      return "bg-indigo-50 text-indigo-700 ring-indigo-200";
    case "changes requested":
      return "bg-orange-50 text-orange-700 ring-orange-200";
    case "rejected":
      return "bg-rose-50 text-rose-700 ring-rose-200";
    case "dropped":
      return "bg-slate-100 text-slate-600 ring-slate-200";
    default:
      return "bg-slate-100 text-slate-500 ring-slate-200";
  }
}

export default function EditorStatusActivityDialog({
  campaign,
  config,
  workflowKey,
  user,
  onClose,
  onAdd,
  onSaveAds, // perf only: ({ ads_name, ads_code }) => saves them without changing the perf status
}) {
  const roles = user?.roles ?? user?.role ?? [];
  const userName = user?.name || "Workspace User";
  const history = campaign[config.historyKey] || [];
  // Click a column name to sort the activity list (unsorted = as saved).
  const historySort = useTableSort(history);
  const stage = currentStage(campaign, workflowKey);
  // `campaign` is one ad video: it carries the editor / perf fields.
  const title = `${campaign.influencer_name || "Influencer"}${campaign.video_no ? ` · Ad Video ${campaign.video_no}` : ""}`;

  const isPerfTeam = workflowKey === "perf";
  // Ads Name / Ads Code: the perf team can change them at any perf stage, with their own Save button.
  const canEditAds = isPerfTeam && Boolean(onSaveAds) && canEditAdsDetails(campaign, roles);
  // Why the form is hidden: workflow not started yet (perf before editing is Closed),
  // final stage (e.g. perf Dropped → history stays visible, read-only), or the user's role.
  const noActionsMessage = !isWorkflowOpen(campaign, workflowKey)
    ? WORKFLOWS[workflowKey].opensWhen.message
    : isFinalStage(campaign, workflowKey)
      ? `“${stage}” is final. No more changes can be made.`
      : workflowKey === "editor" && !campaign.editor_assigned_to_id
        ? "No editor is assigned yet. The influencer lead assigns one in Ad Videos on the Home page."
        : "No actions available for you at this stage.";

  const options = useMemo(
    () => nextVideoStages(campaign, workflowKey, user),
    [campaign, workflowKey, user]
  );

  // "Dropped" and "Editor Changed" are never pre-selected: they must be chosen on purpose.
  const changeTo = EDITOR_STATUS.EDITOR_CHANGED;
  const firstOption = options.find((o) => o !== EDITOR_STATUS.DROPPED && o !== changeTo) ?? "";
  const [status, setStatus] = useState(firstOption);
  const changesEditor = workflowKey === "editor" && status === changeTo;
  const [editors, setEditors] = useState(null); // loaded when "Editor Changed" is chosen
  const [newEditorId, setNewEditorId] = useState("");
  const [date, setDate] = useState(
    config.hasDate ? campaign[config.dateKey] || "" : ""
  );
  const [outputUrl, setOutputUrl] = useState(
    config.urlKey ? campaign[config.urlKey] || "" : ""
  );
  const [comment, setComment] = useState("");
  const [error, setError] = useState(""); // form checks only; API results are shown as toasts
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(true); // the "Hide" button folds the activity history
  const [adsName, setAdsName] = useState(campaign.ads_name || "");
  const [adsCode, setAdsCode] = useState(campaign.ads_code || "");
  const [adsLiveDate, setAdsLiveDate] = useState(campaign.per_live_date || "");
  const [adsError, setAdsError] = useState("");
  const [savingAds, setSavingAds] = useState(false);
  const [editingAds, setEditingAds] = useState(false); // Ads details: read view until "Edit" is clicked
  const nameOrCodeChanged = adsName.trim() !== (campaign.ads_name || "") || adsCode.trim() !== (campaign.ads_code || "");
  const adsChanged = nameOrCodeChanged || adsLiveDate !== (campaign.per_live_date || "");
  // Perf Live Date is shown once, in Ads details: the "Add activity" form uses that value (e.g. for "Live").
  const dateInAdsDetails = isPerfTeam && canEditAds;
  const busy = saving || savingAds;
  const sendTo = useSendTo(campaign, workflowKey, status); // "Send to" person for "Sent for approval"
  const hasSentTo = Boolean(WORKFLOWS[workflowKey]?.sentToKey); // editor: yes, perf: no

  const showUrlField = Boolean(config.urlKey) && Boolean(status) && !changesEditor;

  useEffect(() => {
    setStatus(firstOption);
    setNewEditorId("");
  }, [options, firstOption]);

  useEffect(() => {
    if (!changesEditor || editors) return undefined;
    let active = true;
    getUsersWithRoles()
      .then((rows) => { if (active) setEditors(rows.filter((u) => u.roles.includes("editor"))); })
      .catch(() => { if (active) setError("Editors could not be loaded. Close and open the dialog again."); });
    return () => { active = false; };
  }, [changesEditor, editors]);

  const savedUrl = config.urlKey ? campaign[config.urlKey] || "" : "";
  useEffect(() => { setOutputUrl(savedUrl); }, [savedUrl]);
  useEffect(() => { setAdsName(campaign.ads_name || ""); }, [campaign.ads_name]);
  useEffect(() => { setAdsCode(campaign.ads_code || ""); }, [campaign.ads_code]);
  useEffect(() => { setAdsLiveDate(campaign.per_live_date || ""); }, [campaign.per_live_date]);
  // The activity form's date follows a Perf Live Date saved in Ads details.
  const savedDate = config.hasDate ? campaign[config.dateKey] || "" : "";
  useEffect(() => { setDate(savedDate); }, [savedDate]);
  // Choosing "Live" needs a Perf Live Date: open Ads details for it when none is saved yet.
  const statusNeedsDate = isPerfTeam && stageFieldsFor("perf", status).includes("per_live_date");
  useEffect(() => {
    if (statusNeedsDate && canEditAds && !campaign.per_live_date) setEditingAds(true);
  }, [statusNeedsDate, canEditAds, campaign.per_live_date]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !busy) onClose();
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  async function copyValue(value, label) {
    try {
      await navigator.clipboard.writeText(value || "");
      toastSuccess(`${label} copied.`);
    } catch {
      toastError(null, `The ${label.toLowerCase()} could not be copied. Select it and copy it by hand.`);
    }
  }

  async function handleSaveAds(event) {
    event.preventDefault();
    event.stopPropagation(); // never submit the Edit Campaign form behind this dialog
    if (busy || !adsChanged) return;
    setAdsError("");
    let ads;
    try {
      ads = checkAdsDetails({ ads_name: adsName, ads_code: adsCode, per_live_date: adsLiveDate }, campaign.perf_team_status); // same check the server runs
    } catch (err) {
      setAdsError(err.message);
      return;
    }
    setSavingAds(true);
    try {
      await onSaveAds(ads);
      setEditingAds(false);
      toastSuccess("Ads details saved.");
    } catch (err) {
      toastError(err, "Ads details could not be saved."); // keep what was typed
    } finally {
      setSavingAds(false);
    }
  }

  function cancelAdsEdit() {
    setAdsName(campaign.ads_name || "");
    setAdsCode(campaign.ads_code || "");
    setAdsLiveDate(campaign.per_live_date || "");
    setAdsError("");
    setEditingAds(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    event.stopPropagation(); // React events bubble through the portal: never submit the Edit Campaign form
    if (busy) return;
    setError("");

    if (canEditAds && nameOrCodeChanged) {
      setError("Save the Ads Name / Ads Code first (or undo the change), then add the activity.");
      return;
    }

    if (!status) {
      setError("Choose a status.");
      return;
    }

    const extra = {};

    if (changesEditor) {
      extra.new_editor_id = newEditorId ? Number(newEditorId) : "";
    }

    if (config.hasDate) {
      extra[config.dateKey] = dateInAdsDetails ? adsLiveDate : date;
    }

    if (showUrlField) {
      extra[config.urlKey] = outputUrl.trim();
    }

    try {
      // Same rule check the server runs; shows the problem inline before any API call.
      addActivity(campaign, workflowKey, {
        to: status,
        comment,
        user: userName,
        roles,
        sent_to: sendTo.value,
        ...extra,
      });
    } catch (err) {
      // Form check (e.g. missing comment) — no API call was made.
      setError(
        err instanceof Error
          ? err.message
          : "Could not add activity."
      );
      return;
    }

    setSaving(true); // locks every field until the API answers
    try {
      await onAdd({
        status,
        comment: comment.trim(),
        ...(sendTo.needed ? { sent_to: Number(sendTo.value) } : {}),
        ...extra,
      }); // server appends the history row
      setComment(""); // success → reset the form (status resets to the next stage)
      setEditingAds(false); // the live date went with this step; Ads Name / Code were already saved
      toastSuccess(`${config.title} updated successfully.`);
    } catch (err) {
      toastError(err, `${config.title} could not be saved.`); // failure → keep everything entered
    } finally {
      setSaving(false);
    }
  }

  // Drawn on <body>: this dialog can be opened from inside the Edit Campaign form.
  return createPortal(
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${config.title} · ${title}`}
      onMouseDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="flex max-h-[88dvh] w-[min(640px,100%)] flex-col overflow-hidden rounded-[15px] border border-slate-200 bg-white shadow-[0_24px_80px_rgba(12,22,45,0.25)]">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="m-0 text-[15px] font-extrabold text-slate-800">
              {config.title} · {title}
            </h2>

            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
              {config.subtitle} · Current stage:
              <span
                className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${statusBadgeClass(
                  stage
                )}`}
              >
                {stage || "Not started"}
              </span>
            </p>
          </div>

          <button
            type="button"
            aria-label="Close dialog"
            disabled={busy}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-lg text-slate-500 hover:bg-slate-200 disabled:opacity-50"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <section className="mb-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="m-0 text-[12px] font-bold text-slate-700">
                {config.subtitle}
                <span className="ml-1.5 font-medium text-slate-400">({history.length})</span>
              </h3>
              <button
                type="button"
                aria-expanded={showHistory}
                onClick={() => setShowHistory((shown) => !shown)}
                className="h-[26px] rounded-md border border-slate-200 bg-white px-2.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
              >
                {showHistory ? "Hide history" : "Show history"}
              </button>
            </div>

            {showHistory && (
            <div className="max-h-[260px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[600px] border-collapse text-left text-[10.5px]">
                <thead>
                  <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    <SortableTh sortKey="user" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">User</SortableTh>
                    <SortableTh sortKey="comment" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">Comment</SortableTh>
                    <SortableTh sortKey="status" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">{config.statusLabel}</SortableTh>
                    {config.hasDate && (
                      <SortableTh sortKey="per_live_date" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">{config.dateLabel}</SortableTh>
                    )}
                    {hasSentTo && <SortableTh sortKey="sent_to" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">Sent to</SortableTh>}
                    <SortableTh sortKey="created_at" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2">Created at</SortableTh>
                  </tr>
                </thead>

                <tbody>
                  {history.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4 + (config.hasDate ? 1 : 0) + (hasSentTo ? 1 : 0)}
                        className="px-3 py-4 text-center text-slate-400"
                      >
                        No activity yet.
                      </td>
                    </tr>
                  ) : (
                    historySort.sortedRows.map((entry, i) => (
                      <tr
                        className="border-t border-slate-100 align-top text-slate-600"
                        key={i}
                      >
                        <td className="px-3 py-2">
                          {entry.user || "—"}
                        </td>
                        <td className="max-w-[220px] whitespace-normal px-3 py-2">
                          {entry.comment || "—"}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${statusBadgeClass(
                              entry.status
                            )}`}
                          >
                            {entry.status || "—"}
                          </span>
                        </td>
                        {config.hasDate && (
                          <td className="px-3 py-2">
                            {displayDate(entry.per_live_date)}
                          </td>
                        )}
                        {hasSentTo && (
                          <td className="px-3 py-2">
                            {entry.sent_to || "—"}
                          </td>
                        )}
                        <td className="px-3 py-2">
                          {timestampLabel(entry.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            )}
          </section>

          {isPerfTeam && (
            <form onSubmit={handleSaveAds} aria-busy={savingAds} className="mb-5">
             <fieldset className="form-lock" disabled={busy}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="m-0 text-[12px] font-bold text-slate-700">Ads details</h3>
                {canEditAds && !editingAds && (
                  <button
                    type="button"
                    onClick={() => setEditingAds(true)}
                    className="h-[26px] rounded-md border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Edit
                  </button>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 px-4 py-3">
                {editingAds ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      ["Ads Name", adsName, setAdsName, "e.g. Neha_101_AV1"],
                      ["Ads Code", adsCode, setAdsCode, "e.g. 1202100000000"],
                    ].map(([label, value, setValue, placeholder]) => (
                      <label key={label} className="flex min-w-0 flex-col gap-1.5">
                        <span className="text-[10px] font-bold text-slate-600">{label}</span>
                        <input
                          value={value}
                          maxLength={ADS_FIELD_MAX}
                          placeholder={placeholder}
                          onChange={(e) => { setValue(e.target.value); setAdsError(""); setError(""); }}
                          className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                        />
                      </label>
                    ))}
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-[10px] font-bold text-slate-600">
                        Perf Live Date
                        {(campaign.perf_team_status === "Live" || statusNeedsDate) && <span className="text-rose-500"> *</span>}
                      </span>
                      <input
                        type="date"
                        value={adsLiveDate}
                        onChange={(e) => { setAdsLiveDate(e.target.value); setAdsError(""); setError(""); }}
                        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                      />
                    </label>
                  </div>
                ) : (
                  <dl className="m-0 grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-[11px]">
                    {[
                      ["Ads Name", campaign.ads_name, true],
                      ["Ads Code", campaign.ads_code, true],
                      ["Perf Live Date", campaign.per_live_date ? displayDate(campaign.per_live_date) : "", false],
                    ].map(([label, value, copyable]) => (
                      <React.Fragment key={label}>
                        <dt className="font-bold text-slate-500">{label}</dt>
                        <dd className="m-0 flex min-w-0 items-center gap-2 text-slate-700">
                          <span className="truncate">{value || <span className="text-slate-400">—</span>}</span>
                          {copyable && value && (
                            <button
                              type="button"
                              title={`Copy ${label}`}
                              onClick={() => copyValue(value, label)}
                              className="shrink-0 rounded px-1.5 text-[9.5px] font-bold text-brand-600 hover:bg-brand-50"
                            >
                              Copy
                            </button>
                          )}
                        </dd>
                      </React.Fragment>
                    ))}
                  </dl>
                )}

                <p className="mb-0 mt-3 border-t border-slate-100 pt-2.5 text-[10px] leading-snug text-amber-700">
                  <b>Remark:</b> If the ad goes live with both an Ads Code and an Ads Name, fill in both.
                  If it goes live with only one of them, fill in that one. At least one is required.
                  Use exactly the same name / code as in Meta: results are matched by them.
                </p>

                {adsError && (
                  <div className="mt-1.5 text-[10px] font-semibold text-rose-600" role="alert">{adsError}</div>
                )}

                {editingAds && (
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={cancelAdsEdit}
                      className="h-[32px] rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!adsChanged}
                      className="h-[32px] rounded-lg border border-brand-600 bg-brand-600 px-4 text-[10px] font-bold text-white hover:brightness-95 disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      {savingAds ? "Saving…" : "Save"}
                    </button>
                  </div>
                )}
              </div>
             </fieldset>
            </form>
          )}

          <form onSubmit={handleSubmit} aria-busy={saving}>
           <fieldset className="form-lock" disabled={busy}>
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">
              Add activity
            </h3>

            {options.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-[11px] text-slate-500">
                {noActionsMessage}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">
                      User
                    </span>
                    <input
                      readOnly
                      value={userName}
                      className="h-[34px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] text-slate-500"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">
                      {config.statusLabel}
                    </span>
                    <select
                      value={status}
                      onChange={(e) => { setStatus(e.target.value); setError(""); }}
                      className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                    >
                      {!firstOption && <option value="">Choose a status</option>}
                      {options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </label>

                  {changesEditor && (
                    <label className="flex flex-col gap-1.5 sm:col-span-2">
                      <span className="text-[10px] font-bold text-slate-600">
                        New editor <span className="text-rose-500">*</span>
                        <span className="ml-1 font-medium text-slate-400">(now: {campaign.editor_assigned_to})</span>
                      </span>
                      <select
                        value={newEditorId}
                        onChange={(e) => { setNewEditorId(e.target.value); setError(""); }}
                        required
                        disabled={!editors}
                        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        <option value="">{editors ? "Choose an editor" : "Loading editors…"}</option>
                        {(editors ?? []).filter((u) => u.user_id !== campaign.editor_assigned_to_id).map((u) => (
                          <option key={u.user_id} value={u.user_id}>{u.name}</option>
                        ))}
                      </select>
                      <span className="text-[10px] font-medium text-slate-400">The new editor starts again. The output link is cleared; the old one stays in the history.</span>
                    </label>
                  )}

                  <SendToField sendTo={sendTo} />

                  {dateInAdsDetails && stageFieldsFor(workflowKey, status).includes(config.dateKey) && (
                    <p className="m-0 self-end pb-2.5 text-[10px] text-slate-500 sm:col-span-1">
                      {campaign.per_live_date || adsLiveDate
                        ? "Uses the Perf Live Date in Ads details above."
                        : "Set the Perf Live Date in Ads details above."}
                    </p>
                  )}

                  {config.hasDate && !dateInAdsDetails && (
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-bold text-slate-600">
                        {config.dateLabel}
                        {stageFieldsFor(workflowKey, status).includes(config.dateKey) && <span className="text-rose-500"> *</span>}
                      </span>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                      />
                    </label>
                  )}

                  {showUrlField && (
                    <label className="flex flex-col gap-1.5 sm:col-span-2">
                      <span className="text-[10px] font-bold text-slate-600">
                        {config.urlLabel}
                        {stageFieldsFor(workflowKey, status).includes(config.urlKey) && <span className="text-rose-500"> *</span>}
                      </span>
                      <input
                        type="url"
                        value={outputUrl}
                        onChange={(e) => setOutputUrl(e.target.value)}
                        placeholder="https://…"
                        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                      />
                    </label>
                  )}
                </div>

                <label className="mt-3 flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold text-slate-600">
                    Comment <span className="text-rose-500">*</span>
                  </span>
                  <textarea
                    value={comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      setError("");
                    }}
                    required
                    rows={3}
                    placeholder="Add a comment for this activity"
                    className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
                  />
                </label>

                {error && (
                  <div
                    className="mt-1.5 text-[10px] font-semibold text-rose-600"
                    role="alert"
                  >
                    {error}
                  </div>
                )}
              </>
            )}

            <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                className="h-[32px] rounded-lg border border-slate-200 bg-white px-4 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                onClick={onClose}
              >
                Done
              </button>

              {options.length > 0 && (
                <button
                  type="submit"
                  className="h-[32px] rounded-lg border border-brand-600 bg-brand-600 px-4 text-[10px] font-bold text-white hover:brightness-95"
                >
                  {saving ? "Saving…" : "Add activity"}
                </button>
              )}
            </div>
           </fieldset>
          </form>
        </div>
      </div>
    </div>,
    document.body
  );
}
