import React, { useEffect, useMemo, useState } from "react";
import { FIELD_LABELS, activePosts, approvalStepFields } from "../utils/workflows";

// Inputs for what an approval step sends for its stage (workflows.js, STAGE_FIELDS):
//   Negotiation                 → the fees of every post (Influencer fee*, Agency fee, Other cost)
//   Service Aligned & Scripting → Script link (optional)
//   Shoot Aligned & Draft       → Draft link*
// Only "Sent for approval" asks for them: the POC sends that stage's values to the lead. They are
// pre-filled with the saved values, so after "Changes Requested" the POC edits and sends again.
//
//   const stageFields = useStageFields(campaign, status);
//   <StageFields stageFields={stageFields} />   renders nothing when the step asks for nothing
//   stageFields.values                          → { script_link?, draft_link?, post_fees? }: send them WITH the step
const LINK_PLACEHOLDER = { script_link: "https://docs.google.com/…", draft_link: "https://drive.google.com/…" };
const FEES = ["influencer_fee", "agency_fee", "other_cost"];
const blank = (v) => v === "" || v === null || v === undefined;
const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;
const postLabel = (p) => `Post ${p.post_no}: ${[p.platform || "Platform not set", p.post_type].filter(Boolean).join(" · ")}`;

export function useStageFields(campaign, status) {
  const fields = useMemo(() => (campaign ? approvalStepFields(campaign, status) : {}), [campaign, status]);
  const posts = useMemo(() => (fields.post ? activePosts(campaign) : []), [fields, campaign]);
  const [links, setLinks] = useState({});
  const [fees, setFees] = useState([]);

  // Pre-fill with the saved values (the last ones sent).
  useEffect(() => {
    setLinks(Object.fromEntries((fields.campaign ?? []).map((f) => [f, campaign?.[f] ?? ""])));
    setFees(posts.map((p) => ({ post_id: p.id, label: postLabel(p), ...Object.fromEntries(FEES.map((f) => [f, blank(p[f]) ? "" : String(p[f])])) })));
  }, [fields, campaign, posts]);

  const values = {
    ...Object.fromEntries(Object.entries(links).map(([f, v]) => [f, String(v ?? "").trim()])),
    ...(fields.post ? {
      post_fees: fees.map(({ label: _label, ...row }) => ({
        ...row, ...Object.fromEntries(FEES.map((f) => [f, blank(String(row[f]).trim()) ? null : Number(row[f])])),
      })),
    } : {}),
  };
  const setLink = (field, value) => setLinks((prev) => ({ ...prev, [field]: value }));
  const setFee = (postId, field, value) => setFees((prev) => prev.map((row) => (row.post_id === postId ? { ...row, [field]: value } : row)));
  const required = fields.required ?? [];
  return { needed: Boolean(fields.post || fields.campaign?.length), fields, links, fees, values, setLink, setFee, required };
}

const INPUT = "h-[34px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-700 outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10";

export default function StageFields({ stageFields, onChange }) {
  if (!stageFields.needed) return null;
  const { fields, links, fees, setLink, setFee, required } = stageFields;
  const star = (f) => (required.includes(f) ? <span className="text-rose-500"> *</span> : null);
  const total = (f) => fees.reduce((sum, row) => sum + (Number(row[f]) || 0), 0);
  return (
    <>
      {(fields.campaign ?? []).map((f) => (
        <label key={f} className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-[10px] font-bold text-slate-600">{FIELD_LABELS[f] ?? f}{star(f)}</span>
          <input type="url" value={links[f] ?? ""} placeholder={LINK_PLACEHOLDER[f]} required={required.includes(f)}
            onChange={(e) => { setLink(f, e.target.value); onChange?.(); }} className={INPUT} />
        </label>
      ))}
      {fields.post && (
        <div className="sm:col-span-2">
          <span className="text-[10px] font-bold text-slate-600">Fees per post</span>
          <div className="mt-1.5 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50 text-left text-[10px] text-slate-500">
                  <th className="px-2 py-1.5 font-bold">Post</th>
                  {FEES.map((f) => <th key={f} className="px-2 py-1.5 font-bold">{FIELD_LABELS[f]}{star(f)}</th>)}
                </tr>
              </thead>
              <tbody>
                {fees.map((row) => (
                  <tr key={row.post_id} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 text-slate-700">{row.label}</td>
                    {FEES.map((f) => (
                      <td key={f} className="px-2 py-1.5">
                        <input type="number" min={0} step="any" value={row[f]} placeholder="0" aria-label={`${row.label} ${FIELD_LABELS[f]}`}
                          onChange={(e) => { setFee(row.post_id, f, e.target.value); onChange?.(); }} className={`${INPUT} h-[30px] min-w-[90px] px-2`} />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-700">
                  <td className="px-2 py-1.5">Campaign total · {money(FEES.reduce((sum, f) => sum + total(f), 0))}</td>
                  {FEES.map((f) => <td key={f} className="px-2 py-1.5">{money(total(f))}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          {!fees.length && <p className="m-0 mt-1 text-[10px] text-rose-600">Add the campaign's posts in Edit Campaign first: the fees are per post.</p>}
        </div>
      )}
    </>
  );
}
