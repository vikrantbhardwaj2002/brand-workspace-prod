import React, { useEffect, useMemo, useRef, useState } from "react";
import { createCampaign, getCampaigns, getCurrentUser, getAgencies } from "../utils/api";
import useServiceCatalog from "../hooks/useServiceCatalog";
import { toastError, toastSuccess } from "../utils/toast";
import PostsEditor, { emptyPost, postsPayload, postsProblem } from "../components/PostsEditor";
import QuoteEditor, { quoteForForm, quotePayload, quoteProblem, quoteTotalCost } from "../components/QuoteEditor";
import {
  AgeDistribution, CityDistribution, GenderDistribution, audienceForForm, audiencePayload, audienceProblem,
} from "../components/AudienceProfileEditor";

function getLocalDateValue() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

const CAMPAIGN_FIELDS = [
  { key: "date", label: "Date", type: "date" },
  { key: "poc", label: "POC", type: "text" },
  { key: "influencer_name", label: "Influencer Name", type: "text", required: true },
  { key: "region", label: "Region", type: "select", options: ["DNCR", "BHMP", "KCSGA"] },
  { key: "influencer_city", label: "Influencer City", type: "text", maxLength: 25 },
  {
    key: "content_type",
    label: "Content Type",
    type: "select",
    options: ["Performance", "Awareness", "UGC", "Testimonial", "Ads Right", "Regional"],
  },
  { key: "category", label: "Category", type: "select", options: [] },
  { key: "services", label: "Services", type: "select", options: [] },
  { key: "cohort", label: "Cohort", type: "text" },
  { key: "influencer_mobile", label: "Influencer Mobile", type: "tel" },
  { key: "influencer_email", label: "Influencer Email", type: "email", maxLength: 254 },
  { key: "influencer_gender", label: "Influencer Gender", type: "select", options: ["Male", "Female", "Other"] },
  { key: "influencer_language", label: "Influencer Language", type: "text" },
  { key: "male_audience_pct", label: "Male", type: "number" },
  { key: "female_audience_pct", label: "Female", type: "number" },
  { key: "niche", label: "Niche", type: "text" },
  { key: "influencer_tier", label: "Influencer Tier", type: "select", options: ["Nano", "Mid", "Micro", "Macro", "Mega"] },
  { key: "agency_source", label: "Agency Source", type: "select", options: ["Direct"] },
];

// Keep the form in a natural order and group related fields so users can complete it section by section.
// Order: Influencer Details → Quote & Audience → Content & Service → Posts.
// Section 04 is Posts (PostsSection below), shown after the last section here.
const POSTS_AFTER_SECTION = "content-service";
const CAMPAIGN_SECTIONS = [
  {
    id: "campaign-influencer",
    number: "01",
    title: "Influencer Details",
    description: "Who the influencer is. Platforms and profiles are added per post below.",
    // POC is not a field here: it is the signed-in user, shown under the page title.
    // Three rows: contact (name, mobile, email), profile (city, region, language, gender),
    // deal (niche, tier, agency source, date).
    fields: [
      "influencer_name", "influencer_mobile", "influencer_email",
      "influencer_city", "region", "influencer_language", "influencer_gender",
      "niche", "influencer_tier", "agency_source", "date",
    ],
  },
  {
    id: "cost-audience",
    number: "02",
    title: "Quote & Audience",
    description: "What the influencer quotes, and who watches them.",
    fields: [], // laid out by hand below: age and gender, then quote and top cities
  },
  {
    id: "content-service",
    number: "03",
    title: "Content & Service",
    description: "Content format, category, service and cohort.",
    fields: ["content_type", "category", "services", "cohort"],
  },
];

const FIELD_BY_KEY = Object.fromEntries(CAMPAIGN_FIELDS.map((field) => [field.key, field]));

// Width of each field on the 12-column grid (lg and up): the contact row has 3 equal fields (4 columns
// each), every other row 4 equal fields (3 columns each), so the boxes line up row under row.
// Below lg the grid has 2 columns; name, mobile and email take a full line on phones. Full class names so
// Tailwind keeps them.
const FIELD_SPAN = {
  influencer_name: "col-span-2 sm:col-span-1 lg:col-span-4",
  influencer_mobile: "col-span-2 sm:col-span-1 lg:col-span-4",
  influencer_email: "col-span-2 sm:col-span-1 lg:col-span-4",
};
const DEFAULT_SPAN = "col-span-1 lg:col-span-3";

const FIELD_CLASS = "h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-slate-50";

// What goes inside the box before anything is typed: a real example, not "Enter value".
const PLACEHOLDERS = {
  influencer_name: "e.g. Bhakti Chede",
  influencer_mobile: "10-digit mobile",
  influencer_email: "name@example.com",
  influencer_city: "e.g. Pune",
  influencer_language: "e.g. Hindi, Marathi",
  niche: "e.g. Skincare",
};
const SELECT_PLACEHOLDERS = { influencer_tier: "Select tier" };
// A block inside Quote & Audience: light tint with a hairline border and a brand-coloured top edge.
const PANEL = "rounded-xl border border-slate-200 border-t-2 border-t-brand-200 bg-slate-50/70 p-4 sm:p-5";
const money = (n) => `₹${Math.round(n).toLocaleString("en-IN")}`;

// Duplicate check: the same influencer already on another campaign, matched by name (capitals and
// extra spaces ignored), mobile (last 10 digits) or email (capitals ignored).
const DUPLICATE_KEYS = {
  influencer_name: (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " "),
  influencer_mobile: (v) => String(v ?? "").replace(/\D/g, "").slice(-10),
  influencer_email: (v) => String(v ?? "").trim().toLowerCase(),
};
const MIN_DUPLICATE_LENGTH = { influencer_name: 3, influencer_mobile: 10, influencer_email: 5 };
const shortDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

// Pre-selected values for a new campaign (the user can still change them).
const FIELD_DEFAULTS = {
  influencer_gender: "Female",
  agency_source: "Direct",
};

function createEmptyValues(userName = "") {
  return Object.fromEntries(CAMPAIGN_FIELDS.map(({ key }) => [
    key,
    key === "poc" ? userName : key === "date" ? getLocalDateValue() : FIELD_DEFAULTS[key] ?? "",
  ]));
}

function SearchableSelect({
  id,
  value,
  options = [],
  placeholder,
  disabled = false,
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function handleKeyDown(event) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    searchRef.current?.focus();

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const filteredOptions = [...new Set(options)].filter((option) =>
    String(option).toLowerCase().includes(query.trim().toLowerCase())
  );

  function chooseOption(option) {
    onChange(option);
    setQuery("");
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`${FIELD_CLASS} flex items-center justify-between gap-2 text-left ${disabled ? "cursor-not-allowed bg-slate-50 text-slate-400" : "hover:border-slate-300"}`}
      >
        <span className={value ? "truncate text-slate-700" : "truncate text-slate-400"}>
          {value || placeholder}
        </span>
        <svg className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fillRule="evenodd" d="M5.22 7.22a.75.75 0 011.06 0L10 10.94l3.72-3.72a.75.75 0 111.06 1.06l-4.25 4.25a.75.75 0 01-1.06 0L5.22 8.28a.75.75 0 010-1.06z" clipRule="evenodd" />
        </svg>
      </button>

      {open && !disabled && (
        <div className="absolute z-[15] mt-1.5 w-full overflow-hidden rounded-lg border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10">
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search options..."
            aria-label="Search options"
            className="mb-1.5 h-9 w-full rounded-md border border-slate-200 bg-slate-50 px-3 text-xs text-slate-700 outline-none placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-500/10"
          />
          <div role="listbox" aria-labelledby={id} className="max-h-52 overflow-y-auto">
            {filteredOptions.length ? filteredOptions.map((option) => (
              <button
                key={option}
                type="button"
                role="option"
                aria-selected={value === option}
                onClick={() => chooseOption(option)}
                className={`block w-full rounded-md px-3 py-2 text-left text-xs transition ${value === option ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-700 hover:bg-slate-50"}`}
              >
                {option}
              </button>
            )) : (
              <p className="px-3 py-3 text-center text-[11px] text-slate-400">No matching options</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CampaignField({ field, value, onChange, dynamicOptions, disabled = false, helperText = "", warning = "", className = "" }) {
  const { key, label, type, options, required, maxLength } = field;
  const availableOptions = dynamicOptions ?? options ?? [];
  const id = `campaign-${key}`;

  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label className="text-[12px] font-semibold text-slate-700" htmlFor={id}>
        {label}
        {required && <span className="ml-0.5 text-rose-600">*</span>}
      </label>

      {type === "select" ? (
        <SearchableSelect
          id={id}
          value={value ?? ""}
          options={availableOptions}
          placeholder={disabled ? "Select category first" : SELECT_PLACEHOLDERS[key] ?? `Select ${label.toLowerCase()}`}
          disabled={disabled}
          onChange={(selectedValue) => onChange(key, selectedValue)}
        />
      ) : (
        <input
          id={id}
          name={key}
          type={type}
          value={value ?? ""}
          required={Boolean(required)}
          maxLength={maxLength}
          placeholder={PLACEHOLDERS[key] ?? ""}
          onChange={(event) => onChange(key, event.target.value)}
          className={FIELD_CLASS}
        />
      )}

      {/* The counter only matters near the limit. */}
      {key === "influencer_city" && String(value ?? "").length >= 20 && (
        <span className="text-right text-[10.5px] text-amber-600">{String(value ?? "").length}/25 characters</span>
      )}
      {helperText && <span className="text-[10.5px] text-slate-500">{helperText}</span>}
      {warning && <span role="status" className="text-[11.5px] font-semibold text-amber-700">{warning}</span>}
    </div>
  );
}

// Section 04 — Posts: what the influencer delivers for this one cost (components/PostsEditor.jsx).
function PostsSection({ posts, onChange }) {
  return (
    <section
      id="campaign-posts"
      aria-labelledby="campaign-posts-title"
      className="relative scroll-mt-20 overflow-visible rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
          4
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 id="campaign-posts-title" className="text-[15px] font-bold text-slate-900">Posts</h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{posts.length} {posts.length === 1 ? "post" : "posts"}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">
            Everything the influencer posts for this one cost (e.g. a reel, a story and a YouTube video), with the date each is due.
          </p>
        </div>
      </div>
      <div className="px-4 py-5 sm:px-5">
        <PostsEditor posts={posts} onChange={onChange} idPrefix="campaign-post" />
      </div>
    </section>
  );
}

export default function AddInfluencerCampaign({ onNavigate }) {
  const [currentUser, setCurrentUser] = useState({ name: "Workspace User" });
  const [values, setValues] = useState(() => createEmptyValues("Workspace User"));
  // One campaign (one cost) → its posts: e.g. Instagram reel + Instagram story + YouTube video.
  const [posts, setPosts] = useState(() => [emptyPost()]);
  // Audience Age and Top Cities (Quote & Audience section), saved as audience_age_distribution / audience_city_distribution.
  const [audience, setAudience] = useState(() => audienceForForm());
  // First Cost (Quote): deliverable, cost and expected views per line; saved as quoted_cost_breakdown.
  const [quote, setQuote] = useState(() => quoteForForm());
  // Every campaign already saved, for the duplicate warning (loaded once; a failed load just means no warning).
  const [existingCampaigns, setExistingCampaigns] = useState([]);
  const [loadingUser, setLoadingUser] = useState(true);
  const [agencies, setAgencies] = useState([]);
  const [agencyLoadError, setAgencyLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(""); // form checks only; API results are shown as toasts
  const serviceCatalog = useServiceCatalog();

  useEffect(() => {
    let active = true;

    getCurrentUser()
      .then((user) => {
        if (!active) return;
        const safeUser = user?.name ? user : { name: "Workspace User" };
        setCurrentUser(safeUser);
        setValues((previous) => ({ ...previous, poc: safeUser.name }));
      })
      .catch(() => {
        if (active) {
          setCurrentUser({ name: "Workspace User" });
          setValues((previous) => ({ ...previous, poc: "Workspace User" }));
        }
      })
      .finally(() => {
        if (active) setLoadingUser(false);
      });

    getCampaigns()
      .then((items) => { if (active && Array.isArray(items)) setExistingCampaigns(items); })
      .catch(() => {});

    getAgencies()
      .then((items) => {
        if (!active) return;
        setAgencies(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (active) setAgencyLoadError("Agency list could not be loaded. Direct is still available.");
      });

    return () => { active = false; };
  }, []);

  // key → Map(normalized value → the most recent campaign with it)
  const duplicateIndex = useMemo(() => {
    const index = Object.fromEntries(Object.keys(DUPLICATE_KEYS).map((key) => [key, new Map()]));
    for (const campaign of existingCampaigns) {
      for (const [key, normalize] of Object.entries(DUPLICATE_KEYS)) {
        const v = normalize(campaign[key]);
        if (v) index[key].set(v, campaign); // campaigns come oldest first, so the last one wins
      }
    }
    return index;
  }, [existingCampaigns]);

  function duplicateWarning(key) {
    if (!DUPLICATE_KEYS[key]) return "";
    const v = DUPLICATE_KEYS[key](values[key]);
    if (v.length < MIN_DUPLICATE_LENGTH[key]) return "";
    const match = duplicateIndex[key].get(v);
    if (!match) return "";
    const when = shortDate(match.created_at);
    return `Already added: ${match.influencer_name}${when ? ` on ${when}` : ""} (${match.approval_status}).`;
  }

  function scrollToSection(sectionId) {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function onAudienceChange(next) {
    setAudience(next);
    setError("");
  }

  function updateField(key, value) {
    setValues((previous) => {
      const next = { ...previous, [key]: value, ...(key === "category" ? { services: "" } : {}) };
      // Male % and Female % add up to 100: typing one fills the other, unless the other was typed by hand.
      const other = { male_audience_pct: "female_audience_pct", female_audience_pct: "male_audience_pct" }[key];
      if (other) {
        const rest = (v) => String(Math.round((100 - Number(v)) * 10) / 10);
        const wasAutoFilled = previous[other] === "" || (previous[key] !== "" && previous[other] === rest(previous[key]));
        const n = Number(value);
        if (wasAutoFilled) next[other] = value === "" || !Number.isFinite(n) || n < 0 || n > 100 ? "" : rest(value);
      }
      return next;
    });
    setError("");
  }

  const agencyOptions = [
    "Direct",
    ...Array.from(new Set(
      agencies
        .map((agency) => String(agency?.agency_name ?? "").trim())
        .filter((name) => name && name.toLowerCase() !== "direct")
    )),
  ];
  const serviceOptions = values.category ? serviceCatalog.servicesFor(values.category) : [];

  function buildPayload() {
    const payload = {};
    CAMPAIGN_FIELDS.forEach(({ key, type }) => {
      if (key === "poc") {
        payload.poc = currentUser.name;
      } else if (type === "number") {
        payload[key] = values[key] === "" ? "" : Number(values[key]);
      } else {
        payload[key] = String(values[key] ?? "").trim();
      }
    });
    payload.posts = postsPayload(posts);
    Object.assign(payload, audiencePayload(audience));
    payload.quoted_cost_breakdown = quotePayload(quote);
    return payload;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    // Which button: "Save & add another" stays on this page with an empty form; "Save Campaign" goes Home.
    const addAnother = event.nativeEvent?.submitter?.value === "another";
    setError("");

    if (!String(values.influencer_name ?? "").trim()) {
      setError("Influencer Name is required.");
      document.getElementById("campaign-influencer_name")?.focus();
      scrollToSection("campaign-influencer");
      return;
    }

    for (const key of ["male_audience_pct", "female_audience_pct"]) {
      const value = values[key];
      if (value !== "" && (Number(value) < 0 || Number(value) > 100)) {
        const label = key === "male_audience_pct" ? "Male Audience %" : "Female Audience %";
        setError(`${label} must be between 0 and 100.`);
        scrollToSection("cost-audience");
        document.getElementById(`campaign-audience-${key}`)?.focus({ preventScroll: true });
        return;
      }
    }

    const quoteError = quoteProblem(quote);
    if (quoteError) {
      setError(quoteError);
      scrollToSection("cost-audience");
      return;
    }

    const audienceError = audienceProblem(audience);
    if (audienceError) {
      setError(audienceError);
      scrollToSection("cost-audience");
      return;
    }

    const postError = postsProblem(posts);
    if (postError) {
      setError(postError);
      scrollToSection("campaign-posts");
      return;
    }

    setSaving(true); // locks every field until the API answers
    try {
      const created = await createCampaign(buildPayload());
      if (created?.id) setExistingCampaigns((list) => [...list, created]); // so the next one is checked against it too
      toastSuccess(addAnother
        ? `${values.influencer_name.trim()} saved. Ready for the next influencer.`
        : "Campaign details saved successfully.");
      setValues(createEmptyValues(currentUser.name)); // success → reset the form
      setPosts([emptyPost()]);
      setAudience(audienceForForm());
      setQuote(quoteForForm());
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (!addAnother) window.setTimeout(() => onNavigate?.("/"), 850);
    } catch (saveError) {
      toastError(saveError, "Unable to save campaign. Please try again."); // failure → keep what was typed
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-[1400px] px-3 py-4 text-ink-800 sm:px-4 md:px-[2.5%] md:py-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Campaign management</div>
          <h1 className="mb-1 mt-1 text-[18px] font-bold tracking-[-0.3px] text-ink-800 md:text-[20px]">Add Campaign Details</h1>
          <p className="m-0 mt-1 text-[12px] text-slate-500">
            POC: <span className="font-semibold text-slate-700">{loadingUser ? "…" : currentUser.name}</span>
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} aria-busy={saving}>
       <fieldset className="form-lock space-y-4" disabled={saving}>
        {CAMPAIGN_SECTIONS.map((section) => (
          <React.Fragment key={section.id}>
          <section
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="relative scroll-mt-20 overflow-visible rounded-xl border border-slate-200 bg-white"
          >
            <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-bold text-white">
                {Number(section.number)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 id={`${section.id}-title`} className="text-[15px] font-bold text-slate-900">{section.title}</h2>
                </div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{section.description}</p>
              </div>
            </div>
            {section.id === "cost-audience" && (
              // Three soft panels: Audience (age, then gender), then Quote and Cities side by side.
              // White boxes on a light tint, so each group reads as one block at a glance.
              <div className="space-y-4 px-4 py-5 sm:px-5">
                <div className={PANEL}>
                  <AgeDistribution value={audience} onChange={onAudienceChange} idPrefix="campaign-audience" />
                  <div className="my-4 border-t border-dashed border-slate-200" />
                  <GenderDistribution
                    gender={{ male: values.male_audience_pct, female: values.female_audience_pct }}
                    onGenderChange={updateField}
                    idPrefix="campaign-audience"
                  />
                </div>
                <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                  <div className={PANEL}>
                    <QuoteEditor value={quote} onChange={(next) => { setQuote(next); setError(""); }} idPrefix="campaign-quote" />
                  </div>
                  <div className={PANEL}>
                    <CityDistribution value={audience} onChange={onAudienceChange} idPrefix="campaign-audience" />
                  </div>
                </div>
              </div>
            )}
            {section.fields.length > 0 && (
            <div className="grid grid-cols-2 gap-x-5 gap-y-5 px-4 py-5 sm:px-5 lg:grid-cols-12">
              {section.fields.map((fieldKey) => {
                const field = FIELD_BY_KEY[fieldKey];
                return (
                  <CampaignField
                    key={field.key}
                    className={FIELD_SPAN[field.key] ?? DEFAULT_SPAN}
                    field={field}
                    value={values[field.key]}
                    onChange={updateField}
                    dynamicOptions={
                      field.key === "category"
                        ? serviceCatalog.categories
                        : field.key === "services"
                        ? serviceOptions
                        : field.key === "agency_source"
                          ? agencyOptions
                          : undefined
                    }
                    disabled={field.key === "services" && !values.category}
                    warning={duplicateWarning(field.key)}
                    helperText={
                      field.key === "category"
                        ? serviceCatalog.loading
                          ? "Loading categories…"
                          : serviceCatalog.error || "Select a category to load its services."
                        : field.key === "services"
                          ? "Services depend on the selected category."
                          : field.key === "agency_source"
                            ? agencyLoadError // only shown when agency names could not be loaded
                            : ""
                    }
                  />
                );
              })}
            </div>
            )}
          </section>
          {section.id === POSTS_AFTER_SECTION && (
            <PostsSection posts={posts} onChange={(next) => { setPosts(next); setError(""); }} />
          )}
          </React.Fragment>
        ))}

        <div className="sticky bottom-0 z-20 flex flex-col gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            {error ? (
              <p role="alert" className="m-0 text-[12px] font-semibold text-rose-600">{error}</p>
            ) : (
              <p className="m-0 text-[12px] text-slate-600">
                <span className="font-semibold text-slate-800">{values.influencer_name?.trim() || "New campaign"}</span>
                {" · "}Quote <span className="font-semibold text-slate-800">{money(quoteTotalCost(quote))}</span>
                {" · "}{posts.length} {posts.length === 1 ? "post" : "posts"}
              </p>
            )}
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => onNavigate?.("/")}
              disabled={saving}
              className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-4 text-[12px] font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 sm:flex-none"
            >
              Cancel
            </button>
            <button
              type="submit"
              value="another"
              disabled={saving || loadingUser}
              className="h-10 flex-1 rounded-lg border border-brand-600 bg-white px-4 text-[12px] font-bold text-brand-700 transition hover:bg-brand-50 disabled:cursor-wait disabled:opacity-60 sm:flex-none"
            >
              Save &amp; add another
            </button>
            <button
              type="submit"
              value="close"
              disabled={saving || loadingUser}
              className="h-10 min-w-[140px] flex-1 rounded-lg bg-brand-600 px-4 text-[12px] font-bold text-white transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60 sm:flex-none"
            >
              {saving ? "Saving…" : "Save Campaign"}
            </button>
          </div>
        </div>
       </fieldset>
      </form>
    </section>
  );
}
