import React, { useEffect, useMemo, useRef, useState } from "react";
import useServiceCatalog from "../hooks/useServiceCatalog";
import { toastError, toastSuccess } from "../utils/toast";
import QuoteEditor, { quoteForForm, quotePayload, quoteProblem } from "./QuoteEditor";
import AudienceProfileEditor, { audienceForForm, audiencePayload, audienceProblem } from "./AudienceProfileEditor";
import PostsEditor, { earliestLiveDate, postsPayload, postsProblem } from "./PostsEditor";
import { getStoredUser } from "../utils/auth";
import { canEditStageField, canChangePostList, canGoLive } from "../utils/workflows";

// All styles are scoped to this dialog so dashboard-wide button/table styles cannot override it.
// AdVideosDialog uses the same ones.
export const dialogStyles = `
.bw-edit-backdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(20,27,43,.48)}
.bw-edit-dialog{width:min(1040px,100%);height:min(92dvh,1000px);max-height:92dvh;min-height:0;display:flex;flex-direction:column;overflow:hidden;border:1px solid #e6e3f0;border-radius:15px;background:#fff;box-shadow:0 24px 80px rgba(12,22,45,.25);color:#2b2640;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.bw-edit-dialog *{box-sizing:border-box}
.bw-edit-header{display:flex;flex:0 0 auto;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 21px;border-bottom:1px solid #e8e5f2;background:#fff}
.bw-edit-heading{margin:0;color:#25213a;font-size:16px;font-weight:750;line-height:1.35}
.bw-edit-subtitle{margin:5px 0 0;color:#6e6880;font-size:11px;line-height:1.5}
.bw-edit-form{display:flex;flex:1;flex-direction:column;min-height:0;overflow:hidden}
.bw-edit-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:18px 21px;background:#fff}
.bw-edit-error{margin:0 0 14px;padding:10px 12px;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;color:#b91c1c;font-size:11px;line-height:1.45}
.bw-edit-section{position:relative;margin:0 0 15px;overflow:visible;border:1px solid #e6e3f0;border-radius:12px;background:#fff;box-shadow:0 2px 8px rgba(37,33,58,.035)}
.bw-edit-section:last-child{margin-bottom:0}
.bw-edit-section-head{display:flex;align-items:center;gap:10px;padding:12px 15px;border-bottom:1px solid #e5e2ef;border-radius:11px 11px 0 0;background:#f3f1fb}
.bw-edit-section-number{display:flex;width:28px;height:28px;flex:0 0 auto;align-items:center;justify-content:center;border-radius:8px;background:#ede7ff;color:#5f3dc4;font-size:10px;font-weight:800}
.bw-edit-section-title{min-width:0;flex:1;margin:0;color:#2b2640;font-size:12px;font-weight:750}
.bw-edit-section-count{flex:0 0 auto;border-radius:999px;background:#e5e2ef;padding:4px 8px;color:#5b5470;font-size:9px;font-weight:700}
.bw-edit-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px 16px;padding:15px}
.bw-edit-field{display:flex;min-width:0;flex-direction:column;gap:6px}
.bw-edit-label{display:block;margin:0;color:#5b5470;font-size:10px;font-weight:650;line-height:1.35}
.bw-edit-fixed{float:right;border-radius:999px;background:#f1eefa;padding:2px 6px;color:#77718a;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.bw-edit-input{display:block;width:100%;min-width:0;height:40px;margin:0;padding:0 11px;border:1px solid #e0dcec;border-radius:8px;background:#fff;color:#3a3450;font-family:inherit;font-size:11px;font-weight:450;line-height:normal;outline:none;box-shadow:none}
.bw-edit-input::placeholder{color:#8a849c;opacity:1}
.bw-edit-input:focus{border-color:#9775fa;box-shadow:0 0 0 3px rgba(112,72,232,.12)}
.bw-edit-input:disabled{border-color:#e6e3f0;background:#f7f6fb;color:#8a849c;cursor:not-allowed;opacity:1}
.bw-edit-note{display:block;margin-top:-1px;color:#8a849c;font-size:9px;line-height:1.4}
.bw-edit-search-select{position:relative;min-width:0;width:100%}
.bw-edit-select-trigger{display:flex!important;width:100%!important;height:40px!important;min-width:0!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;margin:0!important;padding:0 11px!important;border:1px solid #e0dcec!important;border-radius:8px!important;background:#fff!important;color:#3a3450!important;text-align:left!important;font-family:inherit!important;font-size:11px!important;font-weight:500!important;line-height:normal!important;box-shadow:none!important;cursor:pointer}
.bw-edit-select-trigger:hover:not(:disabled){border-color:#cfc9e0!important;background:#fcfbff!important}
.bw-edit-select-trigger:focus-visible{outline:3px solid rgba(112,72,232,.15)!important;outline-offset:1px}
.bw-edit-select-trigger:disabled{border-color:#e6e3f0!important;background:#f7f6fb!important;color:#8a849c!important;cursor:not-allowed;opacity:1}
.bw-edit-select-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bw-edit-select-placeholder{color:#8a849c}
.bw-edit-select-chevron{flex:0 0 auto;color:#847e96;font-size:14px;line-height:1}
.bw-edit-select-menu{position:absolute;top:calc(100% + 5px);right:0;left:0;z-index:120;padding:7px;border:1px solid #e0dcec;border-radius:9px;background:#fff;box-shadow:0 14px 32px rgba(37,33,58,.16)}
.bw-edit-select-search{display:block;width:100%;height:34px;margin:0 0 6px;padding:0 9px;border:1px solid #e5e2ef;border-radius:7px;background:#faf9fe;color:#3a3450;font-family:inherit;font-size:10px;outline:none}
.bw-edit-select-search:focus{border-color:#9775fa;background:#fff;box-shadow:0 0 0 2px rgba(112,72,232,.10)}
.bw-edit-select-options{max-height:190px;overflow-y:auto}
.bw-edit-select-option{display:block!important;width:100%!important;margin:0!important;padding:8px 9px!important;border:0!important;border-radius:6px!important;background:#fff!important;color:#4a4560!important;text-align:left!important;font-family:inherit!important;font-size:10px!important;font-weight:550!important;line-height:1.35!important;box-shadow:none!important;cursor:pointer}
.bw-edit-select-option:hover,.bw-edit-select-option:focus{background:#f6f3ff!important;color:#5f3dc4!important;outline:none!important}
.bw-edit-select-option[aria-selected="true"]{background:#f3f0ff!important;color:#5f3dc4!important;font-weight:700!important}
.bw-edit-select-empty{padding:12px 8px;color:#8a849c;text-align:center;font-size:10px}
.bw-edit-footer{display:flex;flex:0 0 auto;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:13px 21px;border-top:1px solid #e8e5f2;background:#fff}
.bw-edit-footer-note{margin:0;color:#6e6880;font-size:10px;line-height:1.45}
.bw-edit-actions{display:flex;flex:0 0 auto;align-items:center;gap:8px}
.bw-edit-button{display:inline-flex!important;min-height:38px!important;align-items:center!important;justify-content:center!important;margin:0!important;padding:0 15px!important;border:1px solid #e0dcec!important;border-radius:8px!important;background:#fff!important;color:#5b5470!important;font-family:inherit!important;font-size:11px!important;font-weight:700!important;line-height:1!important;box-shadow:none!important;cursor:pointer}
.bw-edit-button:hover:not(:disabled){background:#f8f7fc!important}
.bw-edit-button:disabled{cursor:not-allowed;opacity:.55}
.bw-edit-button-primary{border-color:#7048e8!important;background:#7048e8!important;color:#fff!important}
.bw-edit-button-primary:hover:not(:disabled){border-color:#5f3dc4!important;background:#5f3dc4!important}
.bw-edit-close{display:flex!important;width:36px!important;height:36px!important;min-height:36px!important;align-items:center!important;justify-content:center!important;margin:0!important;padding:0!important;border:0!important;border-radius:8px!important;background:#f5f3fb!important;color:#5b5470!important;font-family:inherit!important;font-size:17px!important;font-weight:500!important;line-height:1!important;box-shadow:none!important;cursor:pointer}
.bw-edit-close:hover:not(:disabled){background:#ebe8f4!important}
@media(max-width:760px){.bw-edit-backdrop{padding:7px}.bw-edit-dialog{width:100%;height:96dvh;max-height:96dvh;border-radius:12px}.bw-edit-header{padding:15px}.bw-edit-body{padding:12px}.bw-edit-footer{padding:12px 15px}.bw-edit-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;padding:12px}.bw-edit-section-head{padding:10px 12px}}
@media(max-width:440px){.bw-edit-grid{grid-template-columns:1fr}.bw-edit-footer-note{width:100%}.bw-edit-section-count{font-size:8px}.bw-edit-actions{width:100%;justify-content:flex-end}}

.bw-edit-page{padding:16px 2.5% 32px}.bw-edit-dialog.bw-edit-as-page{width:100%;max-width:1200px;height:auto;max-height:none;margin:0 auto;overflow:visible;box-shadow:0 4px 18px rgba(37,33,58,.045)}.bw-edit-as-page .bw-edit-form,.bw-edit-as-page .bw-edit-body{overflow:visible}.bw-edit-as-page .bw-edit-footer{position:sticky;bottom:0;z-index:2;border-radius:0 0 15px 15px}.bw-edit-back{height:32px;padding:0 12px;border:1px solid #e6e3f0;border-radius:8px;background:#fff;color:#4a4560;font-size:11px;font-weight:700;cursor:pointer}.bw-edit-back:hover{background:#f6f4fb}
.bw-edit-section{scroll-margin-top:16px}
/* The Quote and Audience editors (shared with Add Campaign, which uses bigger text) follow this page's sizes:
   12px block titles, 10px labels, 11px for the rest. */
:is(#edit-quote,#edit-audience) *{font-size:11px}
:is(#edit-quote,#edit-audience) label{font-size:10px}
:is(#edit-quote,#edit-audience) :is(h4,h4 *){font-size:12px;font-weight:750;color:#2b2640}
:is(#edit-quote,#edit-audience) .text-lg{font-size:16px}
/* Sub-headings that split a long section into small groups, and lines between the audience blocks. */
.bw-edit-subhead{grid-column:1/-1;display:flex;align-items:center;gap:8px;margin:2px 0 -6px;color:#7c6fb0;font-size:9px;font-weight:800;letter-spacing:.07em;text-transform:uppercase}
.bw-edit-subhead::after{content:"";flex:1;height:1px;background:#ece8f6}
.bw-edit-subhead:not(:first-child){margin-top:8px}
#edit-audience>div>*+*{padding-top:18px;border-top:1px solid #ece8f6}
#edit-quote{border-bottom:1px solid #ece8f6;padding-bottom:14px!important}
.bw-edit-textarea{height:auto;min-height:74px;padding:9px 11px;resize:vertical;line-height:1.45}
.bw-edit-wide{grid-column:1/-1}
.bw-edit-readonly{display:flex;min-height:40px;align-items:center;padding:0 11px;border:1px solid #eeebf6;border-radius:8px;background:#f9f8fd;color:#3a3450;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bw-edit-readonly a{color:#6741d9;font-weight:650;text-decoration:none}.bw-edit-readonly a:hover{text-decoration:underline}
.bw-edit-badges{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.bw-edit-badge{border-radius:999px;background:#f1eefa;padding:3px 9px;color:#5b5470;font-size:10px;font-weight:700}
.bw-edit-badge strong{color:#25213a}
/* Page: a section menu on the left (sticky, highlights the section in view), the sections on the right. */
.bw-edit-as-page .bw-edit-body{display:grid;grid-template-columns:200px minmax(0,1fr);gap:20px;align-items:start}
.bw-edit-nav{position:sticky;top:16px;display:flex;flex-direction:column;gap:2px;padding:8px;border:1px solid #e6e3f0;border-radius:12px;background:#fcfbff}
.bw-edit-nav-title{margin:2px 8px 6px;color:#8a849c;font-size:9px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.bw-edit-nav button{display:flex;width:100%;align-items:center;gap:9px;margin:0;padding:8px;border:0;border-radius:8px;background:transparent;color:#4a4560;font-family:inherit;font-size:11px;font-weight:600;text-align:left;cursor:pointer}
.bw-edit-nav button:hover{background:#f3f0fb}
.bw-edit-nav button[aria-current="true"]{background:#ede7ff;color:#5f3dc4;font-weight:750}
.bw-edit-nav-num{display:flex;width:22px;height:22px;flex:0 0 auto;align-items:center;justify-content:center;border-radius:6px;background:#f1eefa;color:#5f3dc4;font-size:9px;font-weight:800}
.bw-edit-nav button[aria-current="true"] .bw-edit-nav-num{background:#7048e8;color:#fff}
.bw-edit-nav-label{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bw-edit-nav-hint{flex:0 0 auto;color:#8a849c;font-size:9px;font-weight:600}
@media(max-width:900px){.bw-edit-as-page .bw-edit-body{display:block}.bw-edit-nav{top:0;z-index:3;flex-direction:row;margin-bottom:12px;overflow-x:auto}.bw-edit-nav-title,.bw-edit-nav-hint{display:none}.bw-edit-nav button{width:auto;flex:0 0 auto;white-space:nowrap}}`;

// Dropdown options are intentionally local/static; no backend option fetching occurs here.
const STATIC_OPTIONS = {
  platform: ["Instagram", "YouTube", "Others"],
  region: ["DNCR", "BHMP", "KCSGA"],
  content_type: ["Performance", "Awareness", "UGC", "Testimonial", "Ads Right", "Regional"],
  influencer_gender: ["Male", "Female", "Other"],
  influencer_tier: ["Nano", "Mid", "Micro", "Macro", "Mega"],
  agency_source: ["Direct", "Blue Jelly", "Dot7media", "Blubox"],
  comment_added: ["Yes", "No"],
};

// The page's sections, in order; the left menu lists the same ones.
//   kind "fields":   a grid of campaign fields (quote: the First Cost (Quote) above them, components/QuoteEditor.jsx)
//   kind "posts":    every post (components/PostsEditor.jsx). Platform, profile, followers, live date,
//                    video link, numbers, "comment added" and the fees are per post.
//   kind "audience": gender, age and top cities (components/AudienceProfileEditor.jsx)
//   kind "record":   read only: approval stage · status, script / draft links, created / modified
const SECTIONS = [
  { id: "influencer", title: "Influencer Details", kind: "fields",
    fields: ["# Campaign", "date", "poc", "agency_source",
      "# Influencer", "influencer_name", "influencer_gender", "influencer_language", "niche", "influencer_tier",
      "# Location & contact", "region", "influencer_city", "influencer_mobile", "influencer_email"] },
  { id: "posts", title: "Posts & Performance", kind: "posts" },
  { id: "content", title: "Content & Service", kind: "fields", fields: ["content_type", "category", "services", "cohort"] },
  { id: "cost", title: "Quote & Cost", kind: "fields", quote: true, fields: ["# Final cost (total of the posts)", "influencer_fee", "agency_fee", "other_cost"] },
  { id: "audience", title: "Audience", kind: "audience" },
  { id: "campaign", title: "Coupon & Rights", kind: "fields", fields: ["# Coupon", "coupon_code", "coupon_end_date", "# Ad rights", "ad_rights_days", "# Notes", "remarks"] },
  { id: "record", title: "Approval & Record", kind: "record" },
];
// A "# Name" entry in `fields` is a sub-heading that starts a small group of fields.
const isSubhead = (name) => name.startsWith("# ");
// The posts section keeps id "edit-posts" (save errors scroll to it).
const sectionDomId = (id) => (id === "posts" ? "edit-posts" : `edit-section-${id}`);
const sectionNumber = (index) => String(index + 1).padStart(2, "0");

function SectionHead({ index, title, count }) {
  return (
    <div className="bw-edit-section-head">
      <span className="bw-edit-section-number">{sectionNumber(index)}</span>
      <h3 className="bw-edit-section-title">{title}</h3>
      {count && <span className="bw-edit-section-count">{count}</span>}
    </div>
  );
}

// Section "Posts & Performance": every post of the campaign (components/PostsEditor.jsx).
function PostsSection({ index, posts, onChange, feesLocked, listLocked, liveOpen }) {
  return (
    <section id="edit-posts" className="bw-edit-section">
      <div className="bw-edit-section-head">
        <span className="bw-edit-section-number">{sectionNumber(index)}</span>
        <h3 className="bw-edit-section-title">Posts &amp; Performance</h3>
        <span className="bw-edit-section-count">{posts.length} {posts.length === 1 ? "post" : "posts"}</span>
      </div>
      <div style={{ padding: 15 }}>
        <p className="bw-edit-note" style={{ marginBottom: 10 }}>
          One cost, several posts. The campaign's Live Date is the earliest post Live Date; its views and engagement are the totals of all posts.
          {" Each post's fees add up to the campaign's cost."}
          {liveOpen ? " Enter a post's Live date and Video link to make it live." : " Live date and Video link open once the draft is approved."}
          {feesLocked && " The fees are locked: they can change only while it is the POC's turn at Negotiation or earlier."}
        </p>
        <PostsEditor posts={posts} onChange={onChange} withResults withCost compact feesLocked={feesLocked} listLocked={listLocked} liveOpen={liveOpen} idPrefix="edit-post" />
      </div>
    </section>
  );
}

// A campaign's posts as form values (blank instead of null).
const postsForForm = (posts) => (Array.isArray(posts) ? posts : []).map((post) => Object.fromEntries(
  Object.entries(post).map(([key, value]) => [key, value === null || value === undefined ? "" : value]),
));

const LABELS = {
  date: "Date", platform: "Platform", poc: "POC", influencer_name: "Influencer Name",
  region: "Region", profile_url: "Profile URL", follower_count: "Follower Count", influencer_city: "Influencer City",
  influencer_mobile: "Influencer Mobile", influencer_email: "Influencer Email", influencer_gender: "Influencer Gender", influencer_language: "Influencer Language", niche: "Niche",
  influencer_tier: "Influencer Tier", agency_source: "Agency Source", content_type: "Content Type",
  category: "Category", services: "Services", cohort: "Cohort", live_date: "Live Date",
  video_link: "Video Link",
  ad_rights_days: "Ads Rights (Days)", coupon_code: "Coupon Code", coupon_end_date: "Coupon End Date",
  comment_added: "Comment Added?", influencer_fee: "Influencer Fee", agency_fee: "Agency Fee",
  other_cost: "Other Cost", male_audience_pct: "Male Audience %", female_audience_pct: "Female Audience %",
  views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", reposts: "Reposts",
  saves: "Saves", total_engagement: "Total Engagement", remarks: "Remarks",
};

// "2026-12-22 10:30:00" → "22 Dec 2026, 10:30 am" (raw text when it cannot be read).
function whenLabel(value) {
  if (!value) return "";
  const d = new Date(String(value).replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? String(value)
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Section "Approval & Record" (read only): the approval moves in Home's approval dialog, the links are
// sent with its steps, and the audit fields are kept by the server.
function RecordSection({ index, campaign }) {
  const link = (url) => (url ? <a href={url} target="_blank" rel="noopener noreferrer">{url} ↗</a> : "—");
  const by = (name, at) => [name, whenLabel(at)].filter(Boolean).join(" · ") || "—";
  const rows = [
    ["Approval stage · status", [campaign.approval_stage, campaign.approval_status].filter(Boolean).join(" · ") || "—"],
    ["Approval with", campaign.approval_sent_to || "—"],
    ["Script link", link(campaign.script_link)],
    ["Draft link", link(campaign.draft_link)],
    ["Created", by(campaign.created_by, campaign.created_at)],
    ["Last modified", by(campaign.modified_by, campaign.modified_at)],
  ];
  return (
    <section id={sectionDomId("record")} className="bw-edit-section">
      <SectionHead index={index} title="Approval & Record" count="Read only" />
      <div className="bw-edit-grid">
        {rows.map(([label, value]) => (
          <div key={label} className="bw-edit-field">
            <span className="bw-edit-label">{label}</span>
            <div className="bw-edit-readonly" title={typeof value === "string" ? value : undefined}>{value}</div>
          </div>
        ))}
      </div>
      <p className="bw-edit-note" style={{ padding: "0 15px 15px" }}>The approval stage and status change in the approval dialog on Home; the script and draft links are sent with its steps.</p>
    </section>
  );
}

const NUMBER_FIELDS = new Set([
  "follower_count", "influencer_fee", "agency_fee", "other_cost", "male_audience_pct",
  "female_audience_pct", "ad_rights_days", "views", "likes", "comments", "shares",
  "reposts", "saves", "total_engagement",
]);

function getOptions(name, values, catalog) {
  if (name === "category") return catalog.categories;
  if (name === "services") return catalog.servicesFor(values.category);
  return STATIC_OPTIONS[name] || null;
}

function SearchableSelect({ id, value, options = [], placeholder, disabled = false, onChange }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const choices = useMemo(() => {
    const values = [...options];
    if (value !== "" && value !== null && value !== undefined && !values.some((option) => String(option) === String(value))) {
      values.unshift(String(value));
    }
    return [...new Set(values.map(String))];
  }, [options, value]);
  const filtered = choices.filter((option) => option.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutside = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("touchstart", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("touchstart", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const choose = (option) => {
    onChange(option);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="bw-edit-search-select">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="bw-edit-select-trigger"
      >
        <span className={`bw-edit-select-value${value ? "" : " bw-edit-select-placeholder"}`}>{value || placeholder}</span>
        <span aria-hidden="true" className={`bw-edit-select-chevron${open ? "" : ""}`}>⌄</span>
      </button>
      {open && !disabled && (
        <div className="bw-edit-select-menu">
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search options..."
            aria-label="Search options"
            className="bw-edit-select-search"
          />
          <div role="listbox" aria-labelledby={id} className="bw-edit-select-options">
            {filtered.length ? filtered.map((option) => (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={String(value) === option}
                onClick={() => choose(option)}
                className="bw-edit-select-option"
              >
                {option}
              </button>
            )) : <p className="bw-edit-select-empty">No matching options</p>}
          </div>
        </div>
      )}
    </div>
  );
}

const hasCouponCode = (values) => String(values?.coupon_code ?? "").trim() !== "";
const TOTAL_FIELDS = new Set(["influencer_fee", "agency_fee", "other_cost"]);
// The campaign's fee totals from the posts in the form (Dropped posts are left out, as on the server).
const feeTotals = (posts) => Object.fromEntries([...TOTAL_FIELDS].map((key) => [key,
  posts.filter((p) => p.post_status !== "Dropped").reduce((sum, p) => sum + (Number(p[key]) || 0), 0)]));

function CampaignField({ name, value, values, onChange, catalog }) {
  const label = LABELS[name] || name.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
  const options = getOptions(name, values, catalog);
  const isNumeric = NUMBER_FIELDS.has(name);
  const isRequired = name === "influencer_name";
  const isTotal = TOTAL_FIELDS.has(name); // the campaign's fees are the totals of its posts' fees
  const disabled = name === "poc" || isTotal;
  const inputType = name === "live_date" || name === "coupon_end_date" ? "date" : name === "profile_url" || name === "video_link" ? "url" : name === "influencer_mobile" ? "tel" : name === "influencer_email" ? "email" : isNumeric ? "number" : "text";

  return (
    <div className={`bw-edit-field${name === "remarks" ? " bw-edit-wide" : ""}`}>
      <label htmlFor={`edit-${name}`} className="bw-edit-label">
        {label}{isRequired && <span style={{ color: "#e11d48", marginLeft: 3 }}>*</span>}
        {disabled && <span className="bw-edit-fixed">Fixed</span>}
      </label>
      {options ? (
        <SearchableSelect
          id={`edit-${name}`}
          value={value ?? ""}
          options={options}
          placeholder={name === "services" && !values.category ? "Select category first" : `Select ${label.toLowerCase()}`}
          disabled={disabled || (name === "services" && !values.category)}
          onChange={(selected) => onChange(name, selected)}
        />
      ) : name === "remarks" ? (
        <textarea id={`edit-${name}`} value={value ?? ""} rows={3} placeholder="Any notes about this campaign"
          onChange={(event) => onChange(name, event.target.value)} className="bw-edit-input bw-edit-textarea" />
      ) : (
        <input
          id={`edit-${name}`}
          type={inputType}
          value={value ?? ""}
          disabled={disabled}
          readOnly={disabled}
          required={isRequired}
          min={isNumeric ? 0 : undefined}
          max={name.includes("audience_pct") ? 100 : undefined}
          step={isNumeric ? "any" : undefined}
          maxLength={name === "influencer_city" ? 25 : undefined}
          placeholder={name === "date" ? "e.g. Jan-2026" : name === "profile_url" || name === "video_link" ? "https://" : isNumeric ? "Enter value" : `Enter ${label.toLowerCase()}`}
          onChange={(event) => onChange(name, event.target.value)}
          className="bw-edit-input"
        />
      )}
      {name === "influencer_city" && <span className="bw-edit-note" style={{ textAlign: "right" }}>{String(value ?? "").length}/25 characters</span>}
      {(name === "male_audience_pct" || name === "female_audience_pct") && <span className="bw-edit-note">Enter a value between 0 and 100.</span>}
      {name === "poc" && <span className="bw-edit-note">POC is not editable here.</span>}
      {isTotal && <span className="bw-edit-note">Total of the posts' fees (Posts section).</span>}
    </div>
  );
}

// asPage: shown as a full page (Home hides its table while it is open) instead of a dialog.
export default function CampaignEditDialog({ open = false, asPage = false, campaign = {}, onSave, onClose }) {
  const [values, setValues] = useState(() => ({ ...campaign }));
  const [posts, setPosts] = useState(() => postsForForm(campaign.posts));
  const [audience, setAudience] = useState(() => audienceForForm(campaign)); // Audience Age + Top Cities
  const [quote, setQuote] = useState(() => quoteForForm(campaign)); // First Cost (Quote)
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const serviceCatalog = useServiceCatalog();
  const roles = getStoredUser()?.roles ?? [];
  const [activeSection, setActiveSection] = useState(SECTIONS[0].id);

  // Page: the left menu highlights the section at the top of the window (the last one at the very end).
  useEffect(() => {
    if (!open || !asPage) return undefined;
    const onScroll = () => {
      let current = SECTIONS[0].id;
      for (const s of SECTIONS) {
        const el = document.getElementById(sectionDomId(s.id));
        if (el && el.getBoundingClientRect().top <= 140) current = s.id;
      }
      const last = document.getElementById(sectionDomId(SECTIONS[SECTIONS.length - 1].id));
      if (last && last.getBoundingClientRect().bottom <= window.innerHeight) current = SECTIONS[SECTIONS.length - 1].id;
      setActiveSection(current);
    };
    onScroll();
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [open, asPage]);
  const goToSection = (id) => {
    setActiveSection(id);
    document.getElementById(sectionDomId(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  useEffect(() => {
    setValues({ ...(campaign || {}) });
    setPosts(postsForForm(campaign?.posts));
    setAudience(audienceForForm(campaign || {}));
    setQuote(quoteForForm(campaign || {}));
    setError("");
  }, [campaign, open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleEscape = (event) => {
      if (event.key === "Escape" && !saving) onClose?.();
    };
    if (!asPage) document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, asPage, onClose, saving]);

  if (!open) return null;

  const updateField = (key, value) => {
    const nextValue = NUMBER_FIELDS.has(key) && value !== "" ? Number(value) : value;
    setValues((current) => ({
      ...current,
      [key]: nextValue,
      ...(key === "category" ? { services: "" } : {}),
    }));
    setError("");
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    const influencerName = String(values.influencer_name ?? "").trim();
    if (!influencerName) {
      setError("Influencer Name is required.");
      return;
    }
    for (const key of ["male_audience_pct", "female_audience_pct"]) {
      const value = values[key];
      if (value !== "" && value !== null && value !== undefined && (Number(value) < 0 || Number(value) > 100)) {
        setError(`${LABELS[key]} must be between 0 and 100.`);
        return;
      }
    }
    const quoteError = quoteProblem(quote);
    if (quoteError) {
      setError(quoteError);
      document.getElementById("edit-quote")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const audienceError = audienceProblem(audience);
    if (audienceError) {
      setError(audienceError);
      document.getElementById("edit-audience")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const postError = postsProblem(posts);
    if (postError) {
      setError(postError);
      document.getElementById("edit-posts")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    // The campaign's Live Date is its earliest post live date.
    const liveDate = earliestLiveDate(posts);
    if (hasCouponCode(values) && !liveDate) {
      setError("A post Live Date is required when a Coupon Code is entered.");
      document.getElementById("edit-posts")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    // Same rules as the server; reusing a code (another campaign's dates) is checked by the server.
    const couponEnd = String(values.coupon_end_date ?? "").trim();
    if (couponEnd && liveDate && couponEnd < liveDate) {
      setError("Coupon End Date cannot be before the first post's Live Date.");
      document.getElementById("edit-coupon_end_date")?.focus();
      return;
    }

    setSaving(true); // locks every field until the API answers
    setError("");
    try {
      await onSave?.({ ...values, ...feeTotals(posts), influencer_name: influencerName, posts: postsPayload(posts), ...audiencePayload(audience), quoted_cost_breakdown: quotePayload(quote) }); // success → Home closes the dialog
      toastSuccess("Campaign details updated successfully.");
    } catch (saveError) {
      toastError(saveError, "Unable to save campaign. Please try again."); // failure → dialog stays open with the edits
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={asPage ? "bw-edit-page" : "bw-edit-backdrop"}
      onMouseDown={(event) => { if (!asPage && event.target === event.currentTarget && !saving) onClose?.(); }}
    >
      <style>{dialogStyles}</style>
      <section
        role={asPage ? undefined : "dialog"}
        aria-modal={asPage ? undefined : "true"}
        aria-labelledby="campaign-edit-title"
        className={asPage ? "bw-edit-dialog bw-edit-as-page" : "bw-edit-dialog"}
      >
        <header className="bw-edit-header">
          <div>
            <h2 id="campaign-edit-title" className="bw-edit-heading">Edit Campaign Details</h2>
            <p className="bw-edit-subtitle">Update influencer, campaign, cost and each post's details and performance.</p>
            {asPage && (
              <div className="bw-edit-badges">
                {campaign.id != null && <span className="bw-edit-badge">Campaign <strong>#{campaign.id}</strong></span>}
                {campaign.influencer_name && <span className="bw-edit-badge"><strong>{campaign.influencer_name}</strong></span>}
                {campaign.approval_stage && <span className="bw-edit-badge">{campaign.approval_stage} · <strong>{campaign.approval_status}</strong></span>}
                {campaign.poc && <span className="bw-edit-badge">POC <strong>{campaign.poc}</strong></span>}
              </div>
            )}
          </div>
          {asPage
            ? <button type="button" onClick={onClose} disabled={saving} className="bw-edit-back">Close tab</button>
            : <button type="button" onClick={onClose} disabled={saving} className="bw-edit-close" aria-label="Close dialog">×</button>}
        </header>

        <form onSubmit={handleSubmit} className="bw-edit-form">
          <div className="bw-edit-body">
            {asPage && (
              <nav className="bw-edit-nav" aria-label="Sections">
                <p className="bw-edit-nav-title">Sections</p>
                {SECTIONS.map((s, i) => (
                  <button key={s.id} type="button" aria-current={activeSection === s.id ? "true" : undefined} onClick={() => goToSection(s.id)}>
                    <span className="bw-edit-nav-num">{sectionNumber(i)}</span>
                    <span className="bw-edit-nav-label">{s.title}</span>
                    {s.id === "posts" && <span className="bw-edit-nav-hint">{posts.length}</span>}
                  </button>
                ))}
              </nav>
            )}
            <div style={{ minWidth: 0 }}>
            {error && <div role="alert" className="bw-edit-error">{error}</div>}
            <fieldset className="form-lock" disabled={saving}>
            {SECTIONS.map((section, index) => {
              if (section.kind === "posts") {
                return (
                  <PostsSection key={section.id} index={index} posts={posts} feesLocked={!canEditStageField(campaign ?? {}, "influencer_fee", roles)}
                    listLocked={!canChangePostList(campaign ?? {}, roles)} liveOpen={canGoLive(campaign ?? {})} onChange={(next) => { setPosts(next); setError(""); }} />
                );
              }
              if (section.kind === "record") return <RecordSection key={section.id} index={index} campaign={campaign ?? {}} />;
              if (section.kind === "audience") {
                return (
                  <section key={section.id} id={sectionDomId(section.id)} className="bw-edit-section">
                    <SectionHead index={index} title={section.title} count="Gender · age · cities" />
                    <div id="edit-audience" style={{ padding: 15 }}>
                      <AudienceProfileEditor
                        value={audience}
                        onChange={(next) => { setAudience(next); setError(""); }}
                        idPrefix="edit-audience"
                        gender={{ male: values.male_audience_pct, female: values.female_audience_pct }}
                        onGenderChange={updateField}
                      />
                    </div>
                  </section>
                );
              }
              return (
                <section key={section.id} id={sectionDomId(section.id)} className="bw-edit-section">
                  <SectionHead index={index} title={section.title} count={`${section.fields.filter((f) => !isSubhead(f)).length} fields`} />
                  {section.quote && (
                    <div id="edit-quote" style={{ padding: "15px 15px 4px" }}>
                      <QuoteEditor value={quote} onChange={(next) => { setQuote(next); setError(""); }} idPrefix="edit-quote" />
                    </div>
                  )}
                  <div className="bw-edit-grid">
                    {section.fields.map((name) => isSubhead(name) ? <div key={name} className="bw-edit-subhead">{name.slice(2)}</div> : (
                      <CampaignField key={name} name={name} value={TOTAL_FIELDS.has(name) ? feeTotals(posts)[name] : values[name]} values={values} onChange={updateField} catalog={serviceCatalog} />
                    ))}
                  </div>
                </section>
              );
            })}
            </fieldset>
            </div>
          </div>

          <footer className="bw-edit-footer">
            <p className="bw-edit-footer-note">System audit fields and total cost are maintained automatically.</p>
            <div className="bw-edit-actions">
              <button type="button" onClick={onClose} disabled={saving} className="bw-edit-button">{asPage ? "Close" : "Cancel"}</button>
              <button type="submit" disabled={saving || !String(values.influencer_name ?? "").trim()} className="bw-edit-button bw-edit-button-primary">{saving ? "Saving…" : "Save changes"}</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}
