import React, { useEffect, useRef, useState } from "react";
import { createCampaign, getCurrentUser, getAgencies } from "../utils/api";

export const CATEGORY_SERVICES = {
  "Awarness": ["Others"],
  "Beauty": [
    "Korean Mani Pedi", "Korean Glow Facial", "Korean Body Polishing", "Korean Waxing ritual",
    "Korean Body Spa", "Fuji Gel Wax", "Roll on waxing", "O3 Facial", "LED Facial", "Hair Spa",
    "Berry Bomb Facial", "Mani-Pedi", "Korean Facial", "O3+ Facial", "Kumkumadi Facial",
    "Body polishing", "Others", "O3+ Shine & Glow", "Deep tissue", "Waxing", "Mani cure/KGF",
    "Korean Hydra Facial", "KGF", "KCU", "Salon", "Ice Cream Mani-Pedi", "Korean Waxing",
    "Clean up", "Korean Hydra Body Polishing", "Beauty"
  ],
  "Female Spa": [
    "Swedish Massage", "Deep Tissue spa", "Spa", "Potli spa", "swedish spa", "Others",
    "Female Spa", "Korean spa ritual"
  ],
  "Korean Hydraglo Facial": ["Korean Hydraglo Facial", "Bust Enhacement", "HydraGlo Facial", "Others"],
  "LHR": ["LHR", "Others"],
  "Male Hydra": ["Male Hydra", "Others", "Korean Hydra Facial"],
  "Male LHR": ["Male LHR", "Others"],
  "Male Spa": [
    "Deep Tissue Massage", "Cupping Therapy", "Others", "Korean Male body Spa", "Deep Tissue spa",
    "Korean Body Spa", "Male Spa", "Male pedicure"
  ],
  "Others": ["Korea spa ritual", "Others"],
  "P2C": ["P2C"],
  "Tonning": ["Tonning"],
  "Female Hydra": ["Female Hydra"]
};

function getLocalDateValue() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

const CAMPAIGN_FIELDS = [
  { key: "date", label: "Date", type: "date" },
  { key: "platform", label: "Platform", type: "select", options: ["Instagram", "YouTube", "Others"] },
  { key: "poc", label: "POC", type: "readonly" },
  { key: "influencer_name", label: "Influencer Name", type: "text", required: true },
  { key: "region", label: "Region", type: "select", options: ["DNCR", "BHMP", "KCSGA"] },
  { key: "profile_url", label: "Profile URL", type: "url" },
  { key: "follower_count", label: "Follower Count", type: "number", min: 0, step: 1 },
  { key: "city", label: "City", type: "text", maxLength: 25 },
  {
    key: "content_type",
    label: "Content Type",
    type: "select",
    options: ["Performance", "Awareness", "UGC", "Testimonial", "Ads Right", "Regional"],
  },
  { key: "category", label: "Category", type: "select", options: Object.keys(CATEGORY_SERVICES) },
  { key: "services", label: "Services", type: "select", options: [] },
  { key: "cohort", label: "Cohort", type: "text" },
  { key: "influencer_fee", label: "Influencer Fee", type: "number", min: 0, step: "any" },
  { key: "agency_fee", label: "Agency Fee", type: "number", min: 0, step: "any" },
  { key: "other_cost", label: "Other Cost", type: "number", min: 0, step: "any" },
  { key: "mobile", label: "Mobile", type: "tel" },
  { key: "gender", label: "Gender", type: "select", options: ["Male", "Female", "Other"] },
  { key: "language", label: "Language", type: "text" },
  { key: "male_audience_pct", label: "Male Audience %", type: "number", min: 0, max: 100, step: "any" },
  { key: "female_audience_pct", label: "Female Audience %", type: "number", min: 0, max: 100, step: "any" },
  { key: "niche", label: "Niche", type: "text" },
  { key: "influencer_tier", label: "Influencer Tier", type: "select", options: ["Nano", "Mid", "Micro", "Macro", "Mega"] },
  { key: "agency_source", label: "Agency Source", type: "select", options: ["Direct"] },
];

// Keep the form in a natural order and group related fields so users can complete it section by section.
const CAMPAIGN_SECTIONS = [
  {
    id: "campaign-influencer",
    number: "01",
    title: "Influencer Details",
    description: "Campaign date, platform and influencer profile information.",
    fields: [
      "date", "platform", "poc", "region", "influencer_name", "profile_url",
      "follower_count", "city", "mobile", "gender", "language",
    ],
  },
  {
    id: "content-service",
    number: "02",
    title: "Content & Service",
    description: "Content format, category, service and cohort.",
    fields: ["content_type", "category", "services", "cohort"],
  },
  {
    id: "cost-audience",
    number: "03",
    title: "Cost & Audience",
    description: "Campaign costs, audience split and influencer classification.",
    fields: [
      "influencer_fee", "agency_fee", "other_cost", "male_audience_pct",
      "female_audience_pct", "niche", "influencer_tier", "agency_source",
    ],
  },
];

const FIELD_BY_KEY = Object.fromEntries(CAMPAIGN_FIELDS.map((field) => [field.key, field]));
const NUMERIC_FIELDS = new Set([
  "follower_count",
  "influencer_fee",
  "agency_fee",
  "other_cost",
  "male_audience_pct",
  "female_audience_pct",
]);

const FIELD_CLASS = "h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 disabled:cursor-not-allowed disabled:bg-slate-50";

function createEmptyValues(userName = "") {
  return Object.fromEntries(CAMPAIGN_FIELDS.map(({ key }) => [
    key,
    key === "poc" ? userName : key === "date" ? getLocalDateValue() : "",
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
        <div className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-lg border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10">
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

function CampaignField({ field, value, onChange, dynamicOptions, disabled = false, helperText = "" }) {
  const { key, label, type, options, required, min, max, step, maxLength } = field;
  const availableOptions = dynamicOptions ?? options ?? [];
  const id = `campaign-${key}`;
  const commonProps = {
    id,
    name: key,
    value: value ?? "",
    required: Boolean(required),
    className: type === "readonly"
      ? `${FIELD_CLASS} cursor-not-allowed bg-slate-50 font-semibold text-slate-500`
      : FIELD_CLASS,
    onChange: (event) => onChange(key, event.target.value),
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="text-[11px] font-semibold text-slate-600" htmlFor={id}>
        {label}
        {required && <span className="ml-0.5 text-rose-600">*</span>}
      </label>

      {type === "select" ? (
        <SearchableSelect
          id={id}
          value={value ?? ""}
          options={availableOptions}
          placeholder={disabled ? "Select category first" : `Select ${label.toLowerCase()}`}
          disabled={disabled}
          onChange={(selectedValue) => onChange(key, selectedValue)}
        />
      ) : (
        <input
          {...commonProps}
          type={type === "readonly" ? "text" : type}
          readOnly={type === "readonly"}
          disabled={type === "readonly"}
          min={min}
          max={max}
          step={step}
          maxLength={maxLength}
          inputMode={type === "number" ? "decimal" : undefined}
          placeholder={
            type === "readonly"
              ? "Current logged-in user"
              : type === "url"
                ? "https://"
                : type === "number"
                  ? "Enter value"
                  : `Enter ${label.toLowerCase()}`
          }
        />
      )}

      {key === "city" && (
        <span className="text-right text-[9px] text-slate-400">{String(value ?? "").length}/25 characters</span>
      )}
      {(key === "male_audience_pct" || key === "female_audience_pct") && (
        <span className="text-[9px] text-slate-400">Enter a value between 0 and 100.</span>
      )}
      {key === "poc" && (
        <span className="text-[9px] text-slate-400">Automatically filled from your login.</span>
      )}
      {helperText && <span className="text-[9px] text-slate-400">{helperText}</span>}
    </div>
  );
}

export default function AddInfluencerCampaign({ onNavigate }) {
  const [currentUser, setCurrentUser] = useState({ name: "Workspace User" });
  const [values, setValues] = useState(() => createEmptyValues("Workspace User"));
  const [loadingUser, setLoadingUser] = useState(true);
  const [agencies, setAgencies] = useState([]);
  const [loadingAgencies, setLoadingAgencies] = useState(true);
  const [agencyLoadError, setAgencyLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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

    getAgencies()
      .then((items) => {
        if (!active) return;
        setAgencies(Array.isArray(items) ? items : []);
      })
      .catch(() => {
        if (active) setAgencyLoadError("Agency list could not be loaded. Direct is still available.");
      })
      .finally(() => {
        if (active) setLoadingAgencies(false);
      });

    return () => { active = false; };
  }, []);

  function scrollToSection(sectionId) {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function updateField(key, value) {
    setValues((previous) => ({
      ...previous,
      [key]: value,
      ...(key === "category" ? { services: "" } : {}),
    }));
    setError("");
    setSuccess("");
  }


  const agencyOptions = [
    "Direct",
    ...Array.from(new Set(
      agencies
        .map((agency) => String(agency?.agency_name ?? "").trim())
        .filter((name) => name && name.toLowerCase() !== "direct")
    )),
  ];
  const serviceOptions = values.category ? (CATEGORY_SERVICES[values.category] ?? []) : [];

  function buildPayload() {
    const payload = {};
    CAMPAIGN_FIELDS.forEach(({ key }) => {
      if (key === "poc") {
        payload.poc = currentUser.name;
      } else if (NUMERIC_FIELDS.has(key)) {
        payload[key] = values[key] === "" ? "" : Number(values[key]);
      } else {
        payload[key] = String(values[key] ?? "").trim();
      }
    });


    return payload;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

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
        document.getElementById(`campaign-${key}`)?.focus();
        scrollToSection("cost-audience");
        return;
      }
    }

    setSaving(true);
    try {
      await createCampaign(buildPayload());
      setSuccess("Campaign details saved successfully.");
      setValues(createEmptyValues(currentUser.name));
      window.scrollTo({ top: 0, behavior: "smooth" });
      window.setTimeout(() => onNavigate?.("/"), 850);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save campaign. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-[1400px] px-3.5 py-6 text-ink-800 sm:px-5 md:px-[3.5%] md:py-8">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.1em] text-slate-500">Campaign management</div>
          <h1 className="mb-1.5 mt-2 text-[20px] font-bold tracking-[-0.35px] text-ink-800 md:text-[23px]">Add Campaign Details</h1>
          <p className="m-0 max-w-[720px] text-xs leading-relaxed text-slate-500">
            Add the campaign and influencer information below.
          </p>
        </div>
        <span className="rounded-full border border-brand-100 bg-brand-50 px-3 py-2 text-[10px] font-bold tracking-wide text-brand-700">NEW CAMPAIGN</span>
      </div>

      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-700" role="alert">{error}</div>}
      {success && <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[11px] text-emerald-700" role="status">{success}</div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        {CAMPAIGN_SECTIONS.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="relative scroll-mt-5 overflow-visible rounded-xl border border-slate-200 bg-white shadow-[0_3px_14px_rgba(31,49,57,0.025)]"
          >
            <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-4 sm:px-5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-[10px] font-extrabold text-brand-700 ring-1 ring-inset ring-brand-100">
                {section.number}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2 id={`${section.id}-title`} className="text-[13px] font-bold text-slate-800">{section.title}</h2>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-500">{section.fields.length} fields</span>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{section.description}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 px-4 py-5 sm:grid-cols-2 sm:px-5 lg:grid-cols-3">
              {section.fields.map((fieldKey) => {
                const field = FIELD_BY_KEY[fieldKey];
                return (
                  <CampaignField
                    key={field.key}
                    field={field}
                    value={values[field.key]}
                    onChange={updateField}
                    dynamicOptions={
                      field.key === "services"
                        ? serviceOptions
                        : field.key === "agency_source"
                          ? agencyOptions
                          : undefined
                    }
                    disabled={field.key === "services" && !values.category}
                    helperText={
                      field.key === "category"
                        ? "Select a category to load its services."
                        : field.key === "services"
                          ? "Services depend on the selected category."
                          : field.key === "agency_source"
                            ? loadingAgencies
                              ? "Direct is available while agency names load."
                              : agencyLoadError || "Direct is always available; other options come from Agency Details."
                            : ""
                    }
                  />
                );
              })}
            </div>
          </section>
        ))}

        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="max-w-[620px]">
            <p className="m-0 text-[10px] font-semibold text-slate-600">Before saving</p>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              Influencer Name is required. POC is auto-filled. Total cost, audit details and initial approval history are generated by the system.
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => onNavigate?.("/")}
              disabled={saving}
              className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-60 sm:flex-none"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || loadingUser}
              className="h-10 min-w-[132px] flex-1 rounded-lg bg-brand-600 px-4 text-[11px] font-bold text-white transition hover:bg-brand-700 disabled:cursor-wait disabled:opacity-60 sm:flex-none"
            >
              {saving ? "Saving…" : "Save Campaign"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
