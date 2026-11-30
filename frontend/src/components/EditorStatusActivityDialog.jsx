
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { EDITOR_STATUS, WORKFLOWS, currentStage, nextVideoStages, stageFieldsFor, addActivity, isWorkflowOpen, isFinalStage } from "../utils/workflows";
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

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function copyAdsName() {
    try {
      await navigator.clipboard.writeText(campaign.ads_name || "");
      toastSuccess("Ads name copied.");
    } catch {
      toastError(null, "The ads name could not be copied. Select it and copy it by hand.");
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    event.stopPropagation(); // React events bubble through the portal: never submit the Edit Campaign form
    if (saving) return;
    setError("");

    if (!status) {
      setError("Choose a status.");
      return;
    }

    const extra = {};

    if (changesEditor) {
      extra.new_editor_id = newEditorId ? Number(newEditorId) : "";
    }

    if (config.hasDate) {
      extra[config.dateKey] = date;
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
        if (event.target === event.currentTarget && !saving) onClose();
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
            disabled={saving}
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-lg text-slate-500 hover:bg-slate-200 disabled:opacity-50"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          <section className="mb-5">
            <h3 className="m-0 mb-2 text-[12px] font-bold text-slate-700">
              {config.subtitle}
            </h3>

            <div className="max-h-[260px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[600px] border-collapse text-left text-[10.5px]">
                <thead>
                  <tr className="bg-slate-50 text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    <SortableTh sortKey="user" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">User</SortableTh>
                    <SortableTh sortKey="comment" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Comment</SortableTh>
                    <SortableTh sortKey="status" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">{config.statusLabel}</SortableTh>
                    {config.hasDate && (
                      <SortableTh sortKey="per_live_date" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">{config.dateLabel}</SortableTh>
                    )}
                    {hasSentTo && <SortableTh sortKey="sent_to" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Sent to</SortableTh>}
                    <SortableTh sortKey="created_at" sort={historySort.sort} onToggle={historySort.toggle} className="px-3 py-2.5">Created at</SortableTh>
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
                        <td className="px-3 py-2.5">
                          {entry.user || "—"}
                        </td>
                        <td className="max-w-[220px] whitespace-normal px-3 py-2.5">
                          {entry.comment || "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${statusBadgeClass(
                              entry.status
                            )}`}
                          >
                            {entry.status || "—"}
                          </span>
                        </td>
                        {config.hasDate && (
                          <td className="px-3 py-2.5">
                            {displayDate(entry.per_live_date)}
                          </td>
                        )}
                        {hasSentTo && (
                          <td className="px-3 py-2.5">
                            {entry.sent_to || "—"}
                          </td>
                        )}
                        <td className="px-3 py-2.5">
                          {timestampLabel(entry.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <form onSubmit={handleSubmit} aria-busy={saving}>
           <fieldset className="form-lock" disabled={saving}>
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
                      className="h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] text-slate-500"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-slate-600">
                      {config.statusLabel}
                    </span>
                    <select
                      value={status}
                      onChange={(e) => { setStatus(e.target.value); setError(""); }}
                      className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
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
                        className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-50 disabled:text-slate-400"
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

                  {isPerfTeam && (
                    <label className="flex flex-col gap-1.5 sm:col-span-2">
                      <span className="text-[10px] font-bold text-slate-600">
                        Ads Name
                      </span>
                      <span className="flex gap-2">
                        <input
                          readOnly
                          value={campaign.ads_name || ""}
                          className="h-[38px] min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] text-slate-600"
                        />
                        <button
                          type="button"
                          className="h-[38px] shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                          onClick={copyAdsName}
                        >
                          Copy
                        </button>
                      </span>
                      <span className="text-[10px] text-slate-400">Use exactly this name in Meta: results are matched by it.</span>
                    </label>
                  )}

                  {config.hasDate && (
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-bold text-slate-600">
                        {config.dateLabel}
                        {stageFieldsFor(workflowKey, status).includes(config.dateKey) && <span className="text-rose-500"> *</span>}
                      </span>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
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
                        className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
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
                className="h-[36px] rounded-lg border border-slate-200 bg-white px-4 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                onClick={onClose}
              >
                Done
              </button>

              {options.length > 0 && (
                <button
                  type="submit"
                  className="h-[36px] rounded-lg border border-brand-600 bg-brand-600 px-4 text-[10px] font-bold text-white hover:brightness-95"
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
