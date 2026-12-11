import React, { useEffect, useMemo, useState } from "react";
import { FIELD_LABELS, campaignFieldsFor } from "../utils/workflows";

// Inputs for the campaign fields a stage requires when a campaign moves INTO it.
// WHICH fields a stage needs is set in workflows.js (`fields` on the stage, e.g. approval "Live" →
// live_date + video_link), so the server checks the same list. This file only draws the inputs.
// Works like "Send to" (SendToField.jsx):
//
//   const stageFields = useStageFields(campaign, workflowKey, status);
//   <StageFields stageFields={stageFields} />   renders nothing when the stage needs no fields
//   stageFields.values                          → { live_date, video_link }: send them WITH the activity
//
// The values travel in the same API call as the step; the server saves them in the same transaction.
// "Live" belongs to ONE post of the campaign (a campaign can have an Instagram reel, a YouTube video …):
// when the campaign has posts, a "Post" choice is shown and `post_id` is sent too. It starts on the
// first post that is not live yet.
const FIELD_INPUTS = {
  live_date: { type: "date" },
  video_link: { type: "url", placeholder: "https://www.instagram.com/reel/…" },
};

export function useStageFields(campaign, workflowKey, status) {
  const fields = useMemo(() => campaignFieldsFor(workflowKey, status), [workflowKey, status]); // "sent_to" is drawn by SendToField
  const [values, setValues] = useState({});
  const posts = useMemo(() => (fields.includes("live_date") && Array.isArray(campaign?.posts) ? campaign.posts : []), [fields, campaign]);
  const [postId, setPostId] = useState("");

  // Which post goes live: the first one not live yet (else Post 1).
  useEffect(() => {
    const first = posts.find((p) => !p.live_date) ?? posts[0];
    setPostId(first ? String(first.id) : "");
  }, [posts]);

  // Pre-fill from the chosen post (or the campaign), e.g. a live date already entered in Edit Campaign.
  useEffect(() => {
    const post = posts.find((p) => String(p.id) === postId);
    setValues(Object.fromEntries(fields.map((f) => [f, (post ?? campaign)?.[f] ?? ""])));
  }, [fields, campaign, posts, postId]);

  const setValue = (field, value) => setValues((prev) => ({ ...prev, [field]: value }));
  const trimmed = Object.fromEntries(fields.map((f) => [f, String(values[f] ?? "").trim()]));
  if (posts.length && postId) trimmed.post_id = Number(postId);

  return { needed: fields.length > 0, fields, values: trimmed, rawValues: values, setValue, posts, postId, setPostId };
}

const postLabel = (p) => `Post ${p.post_no}: ${[p.platform || "Platform not set", p.post_type].filter(Boolean).join(" · ")}${p.live_date ? ` (live ${p.live_date})` : ""}`;

export default function StageFields({ stageFields, onChange }) {
  if (!stageFields.needed) return null;
  const { fields, rawValues, setValue, posts = [], postId, setPostId } = stageFields;
  const postChoice = posts.length > 0 && (
    <label key="post_id" className="flex flex-col gap-1.5">
      <span className="text-[10px] font-bold text-slate-600">Post that went live <span className="text-rose-500">*</span></span>
      <select
        value={postId}
        onChange={(e) => { setPostId(e.target.value); onChange?.(); }}
        className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
      >
        {posts.map((p) => <option key={p.id} value={String(p.id)}>{postLabel(p)}</option>)}
      </select>
    </label>
  );
  return [postChoice, ...fields.map((f) => {
    const input = FIELD_INPUTS[f] ?? { type: "text" };
    return (
      <label key={f} className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold text-slate-600">{FIELD_LABELS[f] ?? f} <span className="text-rose-500">*</span></span>
        <input
          type={input.type}
          required
          value={rawValues[f] ?? ""}
          placeholder={input.placeholder}
          onChange={(e) => { setValue(f, e.target.value); onChange?.(); }}
          className="h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
        />
      </label>
    );
  })];
}
