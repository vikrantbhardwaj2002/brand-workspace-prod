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
// The values travel in the same API call as the step; the server saves them on the campaign
// in the same transaction.
const FIELD_INPUTS = {
  live_date: { type: "date" },
  video_link: { type: "url", placeholder: "https://www.instagram.com/reel/…" },
};

export function useStageFields(campaign, workflowKey, status) {
  const fields = useMemo(() => campaignFieldsFor(workflowKey, status), [workflowKey, status]); // "sent_to" is drawn by SendToField
  const [values, setValues] = useState({});

  // Pre-fill from the campaign (e.g. a live date already entered in Edit Campaign).
  useEffect(() => {
    setValues(Object.fromEntries(fields.map((f) => [f, campaign?.[f] ?? ""])));
  }, [fields, campaign]);

  const setValue = (field, value) => setValues((prev) => ({ ...prev, [field]: value }));
  const trimmed = Object.fromEntries(fields.map((f) => [f, String(values[f] ?? "").trim()]));

  return { needed: fields.length > 0, fields, values: trimmed, rawValues: values, setValue };
}

export default function StageFields({ stageFields, onChange }) {
  if (!stageFields.needed) return null;
  const { fields, rawValues, setValue } = stageFields;
  return fields.map((f) => {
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
          className="h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10"
        />
      </label>
    );
  });
}
