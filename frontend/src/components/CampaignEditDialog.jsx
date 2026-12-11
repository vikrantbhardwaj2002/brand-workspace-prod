import React, { useEffect, useMemo, useRef, useState } from "react";
import useServiceCatalog from "../hooks/useServiceCatalog";
import { toastError, toastSuccess } from "../utils/toast";
import PostsEditor, { earliestLiveDate, postsPayload, postsProblem } from "./PostsEditor";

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
`;

// Dropdown options are intentionally local/static; no backend option fetching occurs here.
const STATIC_OPTIONS = {
  platform: ["Instagram", "YouTube", "Others"],
  region: ["DNCR", "BHMP", "KCSGA"],
  content_type: ["Performance", "Awareness", "UGC", "Testimonial", "Ads Right", "Regional"],
  gender: ["Male", "Female", "Other"],
  influencer_tier: ["Nano", "Mid", "Micro", "Macro", "Mega"],
  agency_source: ["Direct", "Blue Jelly", "Dot7media", "Blubox"],
  comment_added: ["Yes", "No"],
};

const GROUPS = [
  {
    title: "Influencer Details",
    fields: ["date", "poc", "influencer_name", "region", "city", "mobile", "gender", "language", "niche", "influencer_tier", "agency_source"],
  },
  { title: "Content & Service", fields: ["content_type", "category", "services", "cohort"] },
  {
    title: "Cost & Audience",
    fields: ["influencer_fee", "agency_fee", "other_cost", "male_audience_pct", "female_audience_pct"],
  },
  {
    title: "Campaign Details",
    fields: ["ad_rights_days", "coupon_code", "coupon_end_date"],
  },
];
// Platform, profile, followers, live date, video link, numbers and "comment added" are per post (Posts section).
// The Posts section comes right after Influencer Details (what the influencer delivers, before cost).
const POSTS_AFTER_GROUP = 0;
const sectionNumber = (groupIndex) => String(groupIndex <= POSTS_AFTER_GROUP ? groupIndex + 1 : groupIndex + 2).padStart(2, "0");

// Section "Posts & Performance": every post of the campaign (components/PostsEditor.jsx).
function PostsSection({ posts, onChange }) {
  return (
    <section id="edit-posts" className="bw-edit-section">
      <div className="bw-edit-section-head">
        <span className="bw-edit-section-number">{String(POSTS_AFTER_GROUP + 2).padStart(2, "0")}</span>
        <h3 className="bw-edit-section-title">Posts &amp; Performance</h3>
        <span className="bw-edit-section-count">{posts.length} {posts.length === 1 ? "post" : "posts"}</span>
      </div>
      <div style={{ padding: 15 }}>
        <p className="bw-edit-note" style={{ marginBottom: 10 }}>
          One cost, several posts. The campaign's Live Date is the earliest post Live Date; its views and engagement are the totals of all posts.
        </p>
        <PostsEditor posts={posts} onChange={onChange} withResults idPrefix="edit-post" />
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
  region: "Region", profile_url: "Profile URL", follower_count: "Follower Count", city: "City",
  mobile: "Mobile", gender: "Gender", language: "Language", niche: "Niche",
  influencer_tier: "Influencer Tier", agency_source: "Agency Source", content_type: "Content Type",
  category: "Category", services: "Services", cohort: "Cohort", live_date: "Live Date",
  video_link: "Video Link",
  ad_rights_days: "Ads Rights (Days)", coupon_code: "Coupon Code", coupon_end_date: "Coupon End Date",
  comment_added: "Comment Added?", influencer_fee: "Influencer Fee", agency_fee: "Agency Fee",
  other_cost: "Other Cost", male_audience_pct: "Male Audience %", female_audience_pct: "Female Audience %",
  views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", reposts: "Reposts",
  saves: "Saves", total_engagement: "Total Engagement",
};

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

function CampaignField({ name, value, values, onChange, catalog }) {
  const label = LABELS[name] || name.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
  const options = getOptions(name, values, catalog);
  const isNumeric = NUMBER_FIELDS.has(name);
  const isRequired = name === "influencer_name";
  const disabled = name === "poc";
  const inputType = name === "live_date" || name === "coupon_end_date" ? "date" : name === "profile_url" || name === "video_link" ? "url" : name === "mobile" ? "tel" : isNumeric ? "number" : "text";

  return (
    <div className="bw-edit-field">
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
          maxLength={name === "city" ? 25 : undefined}
          placeholder={name === "date" ? "e.g. Jan-2026" : name === "profile_url" || name === "video_link" ? "https://" : isNumeric ? "Enter value" : `Enter ${label.toLowerCase()}`}
          onChange={(event) => onChange(name, event.target.value)}
          className="bw-edit-input"
        />
      )}
      {name === "city" && <span className="bw-edit-note" style={{ textAlign: "right" }}>{String(value ?? "").length}/25 characters</span>}
      {(name === "male_audience_pct" || name === "female_audience_pct") && <span className="bw-edit-note">Enter a value between 0 and 100.</span>}
      {name === "poc" && <span className="bw-edit-note">POC is not editable here.</span>}
    </div>
  );
}

export default function CampaignEditDialog({ open = false, campaign = {}, onSave, onClose }) {
  const [values, setValues] = useState(() => ({ ...campaign }));
  const [posts, setPosts] = useState(() => postsForForm(campaign.posts));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const serviceCatalog = useServiceCatalog();

  useEffect(() => {
    setValues({ ...(campaign || {}) });
    setPosts(postsForForm(campaign?.posts));
    setError("");
  }, [campaign, open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleEscape = (event) => {
      if (event.key === "Escape" && !saving) onClose?.();
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, onClose, saving]);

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
      await onSave?.({ ...values, influencer_name: influencerName, posts: postsPayload(posts) }); // success → Home closes the dialog
      toastSuccess("Campaign details updated successfully.");
    } catch (saveError) {
      toastError(saveError, "Unable to save campaign. Please try again."); // failure → dialog stays open with the edits
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="bw-edit-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose?.(); }}
    >
      <style>{dialogStyles}</style>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="campaign-edit-title"
        className="bw-edit-dialog"
      >
        <header className="bw-edit-header">
          <div>
            <h2 id="campaign-edit-title" className="bw-edit-heading">Edit Campaign Details</h2>
            <p className="bw-edit-subtitle">Update influencer, campaign, cost and each post's details and performance.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="bw-edit-close" aria-label="Close dialog">×</button>
        </header>

        <form onSubmit={handleSubmit} className="bw-edit-form">
          <div className="bw-edit-body">
            {error && <div role="alert" className="bw-edit-error">{error}</div>}
            <fieldset className="form-lock" disabled={saving}>
            {GROUPS.map((group, index) => (
              <React.Fragment key={group.title}>
                <section className="bw-edit-section">
                  <div className="bw-edit-section-head">
                    <span className="bw-edit-section-number">{sectionNumber(index)}</span>
                    <h3 className="bw-edit-section-title">{group.title}</h3>
                    <span className="bw-edit-section-count">{group.fields.length} fields</span>
                  </div>
                  <div className="bw-edit-grid">
                    {group.fields.map((name) => (
                      <CampaignField key={name} name={name} value={values[name]} values={values} onChange={updateField} catalog={serviceCatalog} />
                    ))}
                  </div>
                </section>
                {index === POSTS_AFTER_GROUP && (
                  <PostsSection posts={posts} onChange={(next) => { setPosts(next); setError(""); }} />
                )}
              </React.Fragment>
            ))}
            </fieldset>
          </div>

          <footer className="bw-edit-footer">
            <p className="bw-edit-footer-note">System audit fields and total cost are maintained automatically.</p>
            <div className="bw-edit-actions">
              <button type="button" onClick={onClose} disabled={saving} className="bw-edit-button">Cancel</button>
              <button type="submit" disabled={saving || !String(values.influencer_name ?? "").trim()} className="bw-edit-button bw-edit-button-primary">{saving ? "Saving…" : "Save changes"}</button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}
