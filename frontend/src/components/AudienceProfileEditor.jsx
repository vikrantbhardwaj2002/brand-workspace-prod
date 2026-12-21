import React from "react";
import {
  AGE_GROUPS, MAX_CITY_LENGTH, MAX_TOP_CITIES, ageGroupOf, normalizeAudienceAge, normalizeTopCities, parsePastedPercents,
} from "../../../shared/audience.js";
import BlockHeader from "./BlockHeader";

// The influencer's audience profile on Add Campaign and Edit Campaign: share of audience per age
// group and top cities, each with a "Paste from sheet" box that reads the Google Sheet's text
// ("Pune - 29.8%", "18-24: 44.7%"). Rules come from shared/audience.js, the same file the server uses.
//
//   const [audience, setAudience] = useState(() => audienceForForm(campaign));
//   <AudienceProfileEditor value={audience} onChange={setAudience} idPrefix="edit-audience"
//     gender={{ male: values.male_audience_pct, female: values.female_audience_pct }} onGenderChange={updateField} />
//   payload = { ...payload, ...audiencePayload(audience) }
//
// The default export stacks Age, Gender and Cities (Edit Campaign). Add Campaign places the three
// blocks itself (AgeDistribution, GenderDistribution, CityDistribution) around the quote.
//
// Form value: { age: { "18-24": "44.7", ... }, cities: [{ _key, city, pct }] } (strings while typing).
// The gender split is two campaign fields (male_audience_pct, female_audience_pct) owned by the page,
// so it comes in through `gender` / `onGenderChange(fieldKey, value)`.

// Empty city rows shown when none are entered, so the user can type straight away.
const EMPTY_CITY_ROWS = 3;

let newCityNo = 0;
const cityRow = (city = "", pct = "") => ({ _key: `city-${++newCityNo}`, city, pct: pct === null || pct === undefined ? "" : String(pct) });
const round1 = (n) => Math.round(n * 10) / 10;
const blank = (v) => v === "" || v === null || v === undefined;
const emptyCities = () => Array.from({ length: EMPTY_CITY_ROWS }, () => cityRow());

// A campaign from the API → form value.
export function audienceForForm(campaign = {}) {
  const saved = campaign.audience_age_distribution ?? {};
  const age = Object.fromEntries(AGE_GROUPS.map((g) => [g, blank(saved[g]) ? "" : String(saved[g])]));
  const list = Array.isArray(campaign.audience_city_distribution) ? campaign.audience_city_distribution : [];
  return { age, cities: list.length ? list.map((c) => cityRow(c.city, c.pct)) : emptyCities() };
}

// Fills the form from parsed "Paste from sheet" values: age { "18-24": 44.7 }, cities [{ name, pct }].
function audienceFromSheet(value, { age = null, cities = null } = {}) {
  const next = { ...value };
  if (age && Object.keys(age).length) next.age = { ...value.age, ...Object.fromEntries(Object.entries(age).map(([g, p]) => [g, String(p)])) };
  if (cities && cities.length) {
    next.cities = [...cities].sort((a, b) => b.pct - a.pct).slice(0, MAX_TOP_CITIES)
      .map((c) => cityRow(c.name.slice(0, MAX_CITY_LENGTH), c.pct));
  }
  return next;
}

// Form value → the API's fields. Blank groups and empty city rows are left out; nothing entered → null.
export function audiencePayload({ age, cities }) {
  const ageOut = Object.fromEntries(Object.entries(age).filter(([, v]) => !blank(v)).map(([g, v]) => [g, Number(v)]));
  const cityOut = cities
    .filter((c) => String(c.city).trim() || !blank(c.pct))
    .map((c) => ({ city: String(c.city).trim(), pct: blank(c.pct) ? "" : Number(c.pct) }));
  return {
    audience_age_distribution: Object.keys(ageOut).length ? ageOut : null,
    audience_city_distribution: cityOut.length ? cityOut : null,
  };
}

// The same checks the server makes, so the user sees the problem before saving. "" = fine.
export function audienceProblem(value) {
  const { audience_age_distribution, audience_city_distribution } = audiencePayload(value);
  try {
    normalizeAudienceAge(audience_age_distribution);
    normalizeTopCities(audience_city_distribution);
    return "";
  } catch (err) {
    return err.message;
  }
}

// "Total 93.5%" — only once something is entered; red over 100%.
function Total({ total, label }) {
  const over = total > 100;
  return (
    <span role={over ? "alert" : undefined} className={`text-[11.5px] font-semibold ${over ? "text-rose-600" : "text-slate-600"}`}>
      {over ? `${label} ${total}%: can't be more than 100%` : `${label} ${total}%`}
    </span>
  );
}

const INPUT = "h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";

// A % box: number input with "%" on the right, the same look everywhere on the form.
function PercentInput({ id, value, onChange, label }) {
  return (
    <div className="relative">
      <input
        id={id}
        aria-label={label}
        type="number"
        min={0}
        max={100}
        step="any"
        inputMode="decimal"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${INPUT} pr-7 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
      />
      <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[13px] text-slate-500">%</span>
    </div>
  );
}

const LABEL = "mb-1 block text-[12px] font-semibold text-slate-600";
const ADD_BUTTON = "h-8 rounded-lg border border-dashed border-brand-300 px-3 text-[12px] font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40";
// Age and gender boxes share one 6-column grid, so every % box in both rows is the same width.
const PCT_GRID = "grid grid-cols-3 gap-2.5 sm:grid-cols-6";
const GENDER_FIELDS = [["female_audience_pct", "female", "Female"], ["male_audience_pct", "male", "Male"]];

// A labelled % box: "18-24" above "[ 22.6 % ]".
function LabelledPercent({ id, label, value, onChange }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={LABEL}>{label}</label>
      <PercentInput id={id} value={value ?? ""} onChange={onChange} />
    </div>
  );
}

// Row 1 on Add Campaign: share of the audience per age group.
export function AgeDistribution({ value, onChange, idPrefix = "audience" }) {
  const { age } = value;
  const entered = Object.values(age).some((v) => !blank(v));
  const total = round1(Object.values(age).reduce((s, v) => s + (Number(v) || 0), 0));

  function fillAge(text) {
    const { rows, skipped } = parsePastedPercents(text);
    const found = {};
    const unknown = [...skipped];
    for (const { name, pct } of rows) {
      const group = ageGroupOf(name);
      if (group) found[group] = pct; else unknown.push(name);
    }
    const filled = Object.keys(found).length;
    if (!filled) return { ok: false, text: "Couldn't read any age groups (e.g. 18-24: 44.7%)." };
    onChange(audienceFromSheet(value, { age: found }));
    return { ok: !unknown.length, text: unknown.length ? `Filled ${filled}; skipped ${unknown.join(", ")}` : `Filled ${filled} age groups` };
  }

  return (
    <div role="group" aria-labelledby={`${idPrefix}-age-title`}>
      <BlockHeader
        title={<span id={`${idPrefix}-age-title`}>Age Audience Distribution (%)</span>}
        hint="Share of the influencer's audience in each age group, from their insights."
        aside={entered ? <Total total={total} label="Total" /> : ""}
        paste={{ id: `${idPrefix}-age-paste`, placeholder: "18-24: 44.7%\n25-34: 35.1%\n35-44: 9.4%", buttonLabel: "Fill age groups", onFill: fillAge }}
      />
      <div className={PCT_GRID}>
        {AGE_GROUPS.map((group) => (
          <LabelledPercent key={group} id={`${idPrefix}-age-${group}`} label={group} value={age[group]} onChange={(v) => onChange({ ...value, age: { ...age, [group]: v } })} />
        ))}
      </div>
    </div>
  );
}

// Row 2 on Add Campaign: female / male split (two campaign fields owned by the page).
export function GenderDistribution({ gender, onGenderChange, idPrefix = "audience" }) {
  const entered = !blank(gender.female) || !blank(gender.male);
  const total = round1((Number(gender.female) || 0) + (Number(gender.male) || 0));
  return (
    <div role="group" aria-labelledby={`${idPrefix}-gender-title`}>
      <BlockHeader
        title={<span id={`${idPrefix}-gender-title`}>Gender Audience Distribution (%)</span>}
        hint="Typing one fills the other up to 100%."
        aside={entered ? <Total total={total} label="Total" /> : ""}
      />
      <div className={PCT_GRID}>
        {GENDER_FIELDS.map(([key, side, label]) => (
          <LabelledPercent key={key} id={`${idPrefix}-${key}`} label={label} value={gender[side]} onChange={(v) => onGenderChange(key, v)} />
        ))}
      </div>
    </div>
  );
}

// Top cities with their share of the audience, biggest first.
export function CityDistribution({ value, onChange, idPrefix = "audience" }) {
  const { cities } = value;
  const entered = cities.some((c) => !blank(c.pct));
  const total = round1(cities.reduce((s, c) => s + (Number(c.pct) || 0), 0));
  const numbered = cities.length > 1;

  const setCity = (key, field, v) => onChange({ ...value, cities: cities.map((c) => (c._key === key ? { ...c, [field]: v } : c)) });
  const removeCity = (key) => {
    const next = cities.filter((c) => c._key !== key);
    onChange({ ...value, cities: next.length ? next : [cityRow()] });
  };
  const addCity = () => cities.length < MAX_TOP_CITIES && onChange({ ...value, cities: [...cities, cityRow()] });

  function fillCities(text) {
    const { rows, skipped } = parsePastedPercents(text);
    const named = rows.filter((r) => !ageGroupOf(r.name) && Number.isNaN(Number(r.name)));
    if (!named.length) return { ok: false, text: "Couldn't read any cities (e.g. Pune - 29.8%)." };
    onChange(audienceFromSheet(value, { cities: named }));
    const notes = [];
    if (named.length > MAX_TOP_CITIES) notes.push(`kept top ${MAX_TOP_CITIES}`);
    if (skipped.length) notes.push(`skipped ${skipped.join(", ")}`);
    const kept = Math.min(named.length, MAX_TOP_CITIES);
    return { ok: !skipped.length, text: `Filled ${kept} cities${notes.length ? ` (${notes.join("; ")})` : ""}` };
  }

  return (
    <div role="group" aria-labelledby={`${idPrefix}-city-title`} className="min-w-0">
      <BlockHeader
        title={<span id={`${idPrefix}-city-title`}>City Audience Distribution (%)</span>}
        hint={`Up to ${MAX_TOP_CITIES} cities with their share of the audience. Saved biggest first.`}
        aside={entered ? <Total total={total} label="Covers" /> : ""}
        paste={{ id: `${idPrefix}-city-paste`, placeholder: "Pune - 29.8%\nNagpur - 11.9%\nMumbai - 7.4%", buttonLabel: "Fill cities", onFill: fillCities }}
      />
      <div className="space-y-2">
        {cities.map((c, index) => (
          <div key={c._key} className={`grid items-center gap-2 ${numbered ? "grid-cols-[16px_minmax(0,1fr)_88px_32px]" : "grid-cols-[minmax(0,1fr)_88px_32px]"}`}>
            {numbered && <span className="text-[12px] font-semibold text-slate-400">{index + 1}</span>}
            <input
              aria-label={`City ${index + 1}`}
              value={c.city}
              maxLength={MAX_CITY_LENGTH}
              placeholder={index === 0 ? "Biggest city" : "City"}
              onChange={(event) => setCity(c._key, "city", event.target.value)}
              className={INPUT}
            />
            <PercentInput value={c.pct} onChange={(v) => setCity(c._key, "pct", v)} label={`City ${index + 1} share %`} />
            <button
              type="button"
              onClick={() => removeCity(c._key)}
              aria-label={`Remove city ${index + 1}`}
              className="flex h-9 w-8 items-center justify-center rounded-md text-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2">
        {cities.length < MAX_TOP_CITIES
          ? <button type="button" onClick={addCity} className={ADD_BUTTON}>+ Add city</button>
          : <span className="text-[11.5px] text-slate-500">Maximum {MAX_TOP_CITIES} cities</span>}
      </div>
    </div>
  );
}

// Edit Campaign: the three blocks stacked (the quote has its own place there).
export default function AudienceProfileEditor({ value, onChange, idPrefix = "audience", gender = null, onGenderChange = null }) {
  return (
    <div className="space-y-5">
      <AgeDistribution value={value} onChange={onChange} idPrefix={idPrefix} />
      {gender && onGenderChange && <GenderDistribution gender={gender} onGenderChange={onGenderChange} idPrefix={idPrefix} />}
      <div className="max-w-[520px]">
        <CityDistribution value={value} onChange={onChange} idPrefix={idPrefix} />
      </div>
    </div>
  );
}
