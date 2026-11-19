import React, { useEffect, useMemo, useRef, useState } from "react";

// All styles are scoped to this dialog so dashboard-wide button/table styles cannot override it.
const dialogStyles = `
.bw-edit-backdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(20,27,43,.48)}
.bw-edit-dialog{width:min(1040px,100%);height:min(92dvh,1000px);max-height:92dvh;min-height:0;display:flex;flex-direction:column;overflow:hidden;border:1px solid #e1e8eb;border-radius:15px;background:#fff;box-shadow:0 24px 80px rgba(12,22,45,.25);color:#263d48;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.bw-edit-dialog *{box-sizing:border-box}
.bw-edit-header{display:flex;flex:0 0 auto;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 21px;border-bottom:1px solid #e3e9eb;background:#fff}
.bw-edit-heading{margin:0;color:#202d36;font-size:16px;font-weight:750;line-height:1.35}
.bw-edit-subtitle{margin:5px 0 0;color:#74818a;font-size:11px;line-height:1.5}
.bw-edit-form{display:flex;flex:1;flex-direction:column;min-height:0;overflow:hidden}
.bw-edit-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:18px 21px;background:#fff}
.bw-edit-error{margin:0 0 14px;padding:10px 12px;border:1px solid #fecaca;border-radius:8px;background:#fef2f2;color:#b91c1c;font-size:11px;line-height:1.45}
.bw-edit-section{position:relative;margin:0 0 15px;overflow:visible;border:1px solid #e1e8eb;border-radius:12px;background:#fff;box-shadow:0 2px 8px rgba(37,58,68,.035)}
.bw-edit-section:last-child{margin-bottom:0}
.bw-edit-section-head{display:flex;align-items:center;gap:10px;padding:12px 15px;border-bottom:1px solid #e2eaec;border-radius:11px 11px 0 0;background:#f0f5f6}
.bw-edit-section-number{display:flex;width:28px;height:28px;flex:0 0 auto;align-items:center;justify-content:center;border-radius:8px;background:#dcebed;color:#315e68;font-size:10px;font-weight:800}
.bw-edit-section-title{min-width:0;flex:1;margin:0;color:#2b4650;font-size:12px;font-weight:750}
.bw-edit-section-count{flex:0 0 auto;border-radius:999px;background:#e3ecee;padding:4px 8px;color:#597078;font-size:9px;font-weight:700}
.bw-edit-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px 16px;padding:15px}
.bw-edit-field{display:flex;min-width:0;flex-direction:column;gap:6px}
.bw-edit-label{display:block;margin:0;color:#596b73;font-size:10px;font-weight:650;line-height:1.35}
.bw-edit-fixed{float:right;border-radius:999px;background:#edf2f3;padding:2px 6px;color:#788a90;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}
.bw-edit-input{display:block;width:100%;min-width:0;height:40px;margin:0;padding:0 11px;border:1px solid #dce5e8;border-radius:8px;background:#fff;color:#33444b;font-family:inherit;font-size:11px;font-weight:450;line-height:normal;outline:none;box-shadow:none}
.bw-edit-input::placeholder{color:#9aa8ae;opacity:1}
.bw-edit-input:focus{border-color:#6d9da5;box-shadow:0 0 0 3px rgba(81,139,147,.12)}
.bw-edit-input:disabled{border-color:#e1e8eb;background:#f3f6f7;color:#87949a;cursor:not-allowed;opacity:1}
.bw-edit-note{display:block;margin-top:-1px;color:#89969b;font-size:9px;line-height:1.4}
.bw-edit-search-select{position:relative;min-width:0;width:100%}
.bw-edit-select-trigger{display:flex!important;width:100%!important;height:40px!important;min-width:0!important;align-items:center!important;justify-content:space-between!important;gap:8px!important;margin:0!important;padding:0 11px!important;border:1px solid #dce5e8!important;border-radius:8px!important;background:#fff!important;color:#33444b!important;text-align:left!important;font-family:inherit!important;font-size:11px!important;font-weight:500!important;line-height:normal!important;box-shadow:none!important;cursor:pointer}
.bw-edit-select-trigger:hover:not(:disabled){border-color:#b7c8ce!important;background:#fcfefe!important}
.bw-edit-select-trigger:focus-visible{outline:3px solid rgba(81,139,147,.15)!important;outline-offset:1px}
.bw-edit-select-trigger:disabled{border-color:#e1e8eb!important;background:#f3f6f7!important;color:#87949a!important;cursor:not-allowed;opacity:1}
.bw-edit-select-value{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bw-edit-select-placeholder{color:#9aa8ae}
.bw-edit-select-chevron{flex:0 0 auto;color:#809198;font-size:14px;line-height:1}
.bw-edit-select-menu{position:absolute;top:calc(100% + 5px);right:0;left:0;z-index:120;padding:7px;border:1px solid #dce5e8;border-radius:9px;background:#fff;box-shadow:0 14px 32px rgba(28,50,60,.16)}
.bw-edit-select-search{display:block;width:100%;height:34px;margin:0 0 6px;padding:0 9px;border:1px solid #e0e7e9;border-radius:7px;background:#f8fafb;color:#33444b;font-family:inherit;font-size:10px;outline:none}
.bw-edit-select-search:focus{border-color:#6d9da5;background:#fff;box-shadow:0 0 0 2px rgba(81,139,147,.10)}
.bw-edit-select-options{max-height:190px;overflow-y:auto}
.bw-edit-select-option{display:block!important;width:100%!important;margin:0!important;padding:8px 9px!important;border:0!important;border-radius:6px!important;background:#fff!important;color:#40545c!important;text-align:left!important;font-family:inherit!important;font-size:10px!important;font-weight:550!important;line-height:1.35!important;box-shadow:none!important;cursor:pointer}
.bw-edit-select-option:hover,.bw-edit-select-option:focus{background:#edf4f5!important;color:#315e68!important;outline:none!important}
.bw-edit-select-option[aria-selected="true"]{background:#eaf4f3!important;color:#315e68!important;font-weight:700!important}
.bw-edit-select-empty{padding:12px 8px;color:#89969b;text-align:center;font-size:10px}
.bw-edit-footer{display:flex;flex:0 0 auto;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:13px 21px;border-top:1px solid #e3e9eb;background:#fff}
.bw-edit-footer-note{margin:0;color:#74818a;font-size:10px;line-height:1.45}
.bw-edit-actions{display:flex;flex:0 0 auto;align-items:center;gap:8px}
.bw-edit-button{display:inline-flex!important;min-height:38px!important;align-items:center!important;justify-content:center!important;margin:0!important;padding:0 15px!important;border:1px solid #dce5e8!important;border-radius:8px!important;background:#fff!important;color:#52636b!important;font-family:inherit!important;font-size:11px!important;font-weight:700!important;line-height:1!important;box-shadow:none!important;cursor:pointer}
.bw-edit-button:hover:not(:disabled){background:#f6f9f9!important}
.bw-edit-button:disabled{cursor:not-allowed;opacity:.55}
.bw-edit-button-primary{border-color:#087f75!important;background:#087f75!important;color:#fff!important}
.bw-edit-button-primary:hover:not(:disabled){border-color:#066b63!important;background:#066b63!important}
.bw-edit-close{display:flex!important;width:36px!important;height:36px!important;min-height:36px!important;align-items:center!important;justify-content:center!important;margin:0!important;padding:0!important;border:0!important;border-radius:8px!important;background:#f2f5f7!important;color:#596b73!important;font-family:inherit!important;font-size:17px!important;font-weight:500!important;line-height:1!important;box-shadow:none!important;cursor:pointer}
.bw-edit-close:hover:not(:disabled){background:#e9eff1!important}
@media(max-width:760px){.bw-edit-backdrop{padding:7px}.bw-edit-dialog{width:100%;height:96dvh;max-height:96dvh;border-radius:12px}.bw-edit-header{padding:15px}.bw-edit-body{padding:12px}.bw-edit-footer{padding:12px 15px}.bw-edit-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;padding:12px}.bw-edit-section-head{padding:10px 12px}}
@media(max-width:440px){.bw-edit-grid{grid-template-columns:1fr}.bw-edit-footer-note{width:100%}.bw-edit-section-count{font-size:8px}.bw-edit-actions{width:100%;justify-content:flex-end}}
`;

// Dropdown options are intentionally local/static; no backend option fetching occurs here.
const CATEGORY_SERVICES = {
  Awarness: ["Others"],
  Beauty: [
    "Korean Mani Pedi", "Korean Glow Facial", "Korean Body Polishing", "Korean Waxing ritual",
    "Korean Body Spa", "Fuji Gel Wax", "Roll on waxing", "O3 Facial", "LED Facial", "Hair Spa",
    "Berry Bomb Facial", "Mani-Pedi", "Korean Facial", "O3+ Facial", "Kumkumadi Facial",
    "Body polishing", "Others", "O3+ Shine & Glow", "Deep tissue", "Waxing", "Mani cure/KGF",
    "Korean Hydra Facial", "KGF", "KCU", "Salon", "Ice Cream Mani-Pedi", "Korean Waxing",
    "Clean up", "Korean Hydra Body Polishing", "Beauty",
  ],
  "Female Spa": ["Swedish Massage", "Deep Tissue spa", "Spa", "Potli spa", "swedish spa", "Others", "Female Spa", "Korean spa ritual"],
  "Korean Hydraglo Facial": ["Korean Hydraglo Facial", "Bust Enhacement", "HydraGlo Facial", "Others"],
  LHR: ["LHR", "Others"],
  "Male Hydra": ["Male Hydra", "Others", "Korean Hydra Facial"],
  "Male LHR": ["Male LHR", "Others"],
  "Male Spa": ["Deep Tissue Massage", "Cupping Therapy", "Others", "Korean Male body Spa", "Deep Tissue spa", "Korean Body Spa", "Male Spa", "Male pedicure"],
  Others: ["Korea spa ritual", "Others"],
  P2C: ["P2C"],
  Tonning: ["Tonning"],
  "Female Hydra": ["Female Hydra"],
};

const STATIC_OPTIONS = {
  platform: ["Instagram", "YouTube", "Others"],
  region: ["DNCR", "BHMP", "KCSGA"],
  content_type: ["Performance", "Awareness", "UGC", "Testimonial", "Ads Right", "Regional"],
  gender: ["Male", "Female", "Other"],
  influencer_tier: ["Nano", "Mid", "Micro", "Macro", "Mega"],
  agency_source: ["Direct", "Blue Jelly", "Dot7media", "Blubox"],
  campaign_status: ["Pending", "Locked", "Live", "Rejected", "Dropped"],
  comment_added: ["Yes", "No"],
  editor_assigned_to: ["Unassigned", "Aarav Sharma", "Priya Mehta", "Karan Verma"],
};

const GROUPS = [
  {
    title: "Influencer Details",
    fields: ["date", "platform", "poc", "influencer_name", "region", "profile_url", "follower_count", "city", "mobile", "gender", "language", "niche", "influencer_tier", "agency_source"],
  },
  { title: "Content & Service", fields: ["content_type", "category", "services", "cohort"] },
  {
    title: "Cost & Audience",
    fields: ["influencer_fee", "agency_fee", "other_cost", "male_audience_pct", "female_audience_pct"],
  },
  {
    title: "Campaign Details",
    fields: ["live_date", "video_link", "campaign_status", "editor_assigned_to", "editor_assigned_to_remarks", "ad_code", "ad_rights_days", "coupon_code", "comment_added"],
  },
  { title: "Performance", fields: ["views", "likes", "comments", "shares", "reposts", "saves", "total_engagement"] },
];

const LABELS = {
  date: "Date", platform: "Platform", poc: "POC", influencer_name: "Influencer Name",
  region: "Region", profile_url: "Profile URL", follower_count: "Follower Count", city: "City",
  mobile: "Mobile", gender: "Gender", language: "Language", niche: "Niche",
  influencer_tier: "Influencer Tier", agency_source: "Agency Source", content_type: "Content Type",
  category: "Category", services: "Services", cohort: "Cohort", live_date: "Live Date",
  video_link: "Video Link", campaign_status: "Campaign Status", editor_assigned_to: "Editor Assigned To",
  editor_assigned_to_remarks: "Editor Assigned To Remarks",
  ad_code: "AD Code", ad_rights_days: "Ads Rights (Days)", coupon_code: "Coupon Code",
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

function getOptions(name, values) {
  if (name === "category") return Object.keys(CATEGORY_SERVICES);
  if (name === "services") return CATEGORY_SERVICES[values.category] || [];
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

function CampaignField({ name, value, values, onChange }) {
  const label = LABELS[name] || name.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
  const options = getOptions(name, values);
  const isNumeric = NUMBER_FIELDS.has(name);
  const isRequired = name === "influencer_name";
  const disabled = name === "poc";
  const inputType = name === "live_date" ? "date" : name === "profile_url" || name === "video_link" ? "url" : name === "mobile" ? "tel" : isNumeric ? "number" : "text";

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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setValues({ ...(campaign || {}) });
    setError("");
  }, [campaign, open]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    const handleEscape = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, onClose]);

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

    setSaving(true);
    setError("");
    try {
      await onSave?.({ ...values, influencer_name: influencerName });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save campaign. Please try again.");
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
            <p className="bw-edit-subtitle">Update influencer, campaign, cost and performance information.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="bw-edit-close" aria-label="Close dialog">×</button>
        </header>

        <form onSubmit={handleSubmit} className="bw-edit-form">
          <div className="bw-edit-body">
            {error && <div role="alert" className="bw-edit-error">{error}</div>}
            {GROUPS.map((group, index) => (
              <section key={group.title} className="bw-edit-section">
                <div className="bw-edit-section-head">
                  <span className="bw-edit-section-number">{String(index + 1).padStart(2, "0")}</span>
                  <h3 className="bw-edit-section-title">{group.title}</h3>
                  <span className="bw-edit-section-count">{group.fields.length} fields</span>
                </div>
                <div className="bw-edit-grid">
                  {group.fields.map((name) => (
                    <CampaignField key={name} name={name} value={values[name]} values={values} onChange={updateField} />
                  ))}
                </div>
              </section>
            ))}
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
