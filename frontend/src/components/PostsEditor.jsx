import React, { useEffect, useRef, useState } from "react";
import { DELIVERY_LABELS, postDeliveryState } from "../utils/postDelivery";

// The influencer's posts under one campaign (one deal, one cost): e.g. Instagram reel + Instagram
// story + YouTube video. Used by Add Campaign (what is planned) and Edit
// Campaign (also live date, link and numbers of each post). The server keeps the campaign's totals
// in step with these.
//
//   <PostsEditor posts={posts} onChange={setPosts} withResults />
//
// A post without `id` is new; one with `id` is kept. Removing a post here removes it on save.
// Accordion: ONE post is open at a time, the others show a one-line summary. Opening a post closes
// the open one; "Add post" opens the new post. A campaign with one post always shows it open.
// Which post is open is kept by a key (saved: its id; new: a `_key` made here, never sent to the API).
export const PLATFORM_OPTIONS = ["Instagram", "YouTube", "Others"];
export const POST_TYPES = {
  Instagram: ["Reel", "Story", "Post", "Carousel", "Live"],
  YouTube: ["Long video", "Short", "Community post"],
  Others: ["Post", "Video", "Story"],
};
const RESULT_FIELDS = [
  ["views", "Views"], ["likes", "Likes"], ["comments", "Comments"],
  ["shares", "Shares"], ["reposts", "Reposts"], ["saves", "Saves"],
];
// The fees are per post (the campaign shows their totals); they can change only while it is the
// POC's turn at Negotiation or earlier (workflows.js, canEditStageField).
const FEE_FIELDS = [["influencer_fee", "Influencer fee (₹)"], ["agency_fee", "Agency fee (₹)"], ["other_cost", "Other cost (₹)"]];
const NUMBER_KEYS = new Set(["follower_count", ...RESULT_FIELDS.map(([key]) => key), ...FEE_FIELDS.map(([key]) => key)]);

let newPostNo = 0;
const newKey = () => `new-${++newPostNo}`;

export const emptyPost = (platform = "Instagram") => ({
  _key: newKey(),
  platform, post_type: POST_TYPES[platform]?.[0] ?? "", profile_url: "", follower_count: "",
  live_date: "", video_link: "", views: "", likes: "", comments: "", shares: "", reposts: "", saves: "", comment_added: "",
  influencer_fee: "", agency_fee: "", other_cost: "", post_status: "Pending",
});

// "instagram.com/naina" → "https://instagram.com/naina"; blanks and full links are kept as they are.
const URL_KEYS = new Set(["profile_url", "video_link"]);
const withScheme = (value) => {
  const text = String(value ?? "").trim();
  return text && !/^https?:\/\//i.test(text) ? `https://${text}` : text;
};
// "1,20,000" or "₹ 25,000" → "120000" / "25000"; anything else that is not a number is refused (null).
const cleanNumber = (raw, decimal) => {
  const value = raw.replace(/[,\s₹]/g, "");
  return (decimal ? /^\d*\.?\d*$/ : /^\d*$/).test(value) ? value : null;
};

// The posts as the API wants them: numbers as numbers, blanks as "".
export const postsPayload = (posts) => posts.map((post) => Object.fromEntries(
  Object.entries(post).filter(([key]) => key !== "_key").map(([key, value]) => [key,
    NUMBER_KEYS.has(key) ? (value === "" || value === null || value === undefined ? "" : Number(value))
      : URL_KEYS.has(key) ? withScheme(value)
      : typeof value === "string" ? value.trim() : value]),
));

// Form checks the server makes too: at least one post, each with a platform.
export function postsProblem(posts) {
  if (!posts.length) return "Add at least one post (platform).";
  const missing = posts.findIndex((p) => !String(p.platform ?? "").trim());
  if (missing >= 0) return `Post ${missing + 1}: choose its platform.`;
  return "";
}
// "Live 03 Dec 2026 · 45,000 views · instagram.com/naina" — the second line of a post's header.
const shortDate = (value) => {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const has = (value) => value !== "" && value !== null && value !== undefined;
function postSummary(post) {
  const parts = [];
  if (post.live_date) parts.push(`Live ${shortDate(post.live_date)}`);
  if (has(post.views)) parts.push(`${Number(post.views).toLocaleString("en-IN")} views`);
  const profile = String(post.profile_url ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  if (profile) parts.push(profile);
  return parts.join(" · ");
}
const STATE_BADGE = {
  live: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  not_live: "bg-slate-100 text-slate-500 ring-slate-200",
};
// Each platform has its own colour, so posts are told apart at a glance.
const PLATFORM_STYLE = {
  Instagram: { stripe: "border-l-pink-500", chip: "bg-pink-50 text-pink-700 ring-pink-200" },
  YouTube: { stripe: "border-l-red-500", chip: "bg-red-50 text-red-700 ring-red-200" },
  Others: { stripe: "border-l-slate-400", chip: "bg-slate-100 text-slate-600 ring-slate-200" },
};
const platformStyle = (platform) => PLATFORM_STYLE[platform] ?? PLATFORM_STYLE.Others;

export const earliestLiveDate = (posts) => posts.map((p) => String(p.live_date ?? "").trim()).filter(Boolean).sort()[0] ?? "";

// Same field look as the rest of Add Campaign; `compact` is the smaller size of the Edit Campaign dialog.
const fieldClass = (compact) => `h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white ${compact ? "px-2.5 text-[11px]" : "px-3 text-[13px]"} text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500`;
const labelClass = (compact) => (compact
  ? "flex min-w-0 flex-col gap-1 text-[10px] font-semibold text-slate-600"
  : "flex min-w-0 flex-col gap-1.5 text-[12px] font-semibold text-slate-700");

const keyOf = (post, index) => (post.id ? `id-${post.id}` : post._key ?? `index-${index}`);

// Live date and Video link open once the campaign's draft is approved (liveOpen). Saving both makes the
// post Live; after that they can be corrected, not cleared.
// withCost: show each post's fees; feesLocked: they are read-only; listLocked: posts cannot be added or removed.
// compact: the smaller text of the Edit Campaign dialog.
const isLivePost = (post) => post.post_status === "Live";
export default function PostsEditor({ posts, onChange, withResults = false, withCost = false, feesLocked = false, listLocked = false, liveOpen = false, compact = false, idPrefix = "post" }) {
  // The one open post (its key). null = all closed. With one post, it is always open.
  const [openKey, setOpenKey] = useState(() => (posts.length === 1 ? keyOf(posts[0], 0) : null));
  const headers = useRef({});
  const justOpened = useRef(null);
  const addButton = useRef(null);
  const single = posts.length === 1;
  const isOpen = (post, index) => single || keyOf(post, index) === openKey;

  // Bring the post just opened (or added) into view once the one above has closed.
  useEffect(() => {
    const key = justOpened.current;
    if (!key) return;
    justOpened.current = null;
    headers.current[key]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [openKey, posts.length]);

  const open = (key) => { justOpened.current = key; setOpenKey(key); };
  const toggle = (key) => (openKey === key ? setOpenKey(null) : open(key));

  const update = (index, key, value) => {
    onChange(posts.map((post, i) => {
      if (i !== index) return post;
      const next = { ...post, [key]: value };
      if (key === "platform") {
        // New platform: its first post type, and the profile / followers of an earlier post on it.
        next.post_type = POST_TYPES[value]?.includes(post.post_type) ? post.post_type : POST_TYPES[value]?.[0] ?? "";
        const earlier = posts.slice(0, index).reverse().find((p) => p.platform === value && p.profile_url);
        if (earlier && !post.profile_url) Object.assign(next, { profile_url: earlier.profile_url, follower_count: earlier.follower_count ?? "" });
      }
      return next;
    }));
  };
  const add = () => {
    const last = posts.at(-1);
    const platform = last?.platform || "Instagram";
    // Same platform as the last post: start with its profile and followers. The new post opens, the others close.
    const post = { ...emptyPost(platform), profile_url: last?.profile_url ?? "", follower_count: last?.follower_count ?? "" };
    onChange([...posts, post]);
    open(post._key);
  };
  const remove = (index) => {
    const post = posts[index];
    const name = `Post ${index + 1}${post.platform ? ` (${[post.platform, post.post_type].filter(Boolean).join(" · ")})` : ""}`;
    // A saved post is deleted when the campaign is saved: ask first.
    if (post.id && !window.confirm(`Remove ${name}? It is deleted when you save the campaign.`)) return;
    if (keyOf(post, index) === openKey) setOpenKey(null);
    onChange(posts.filter((_, i) => i !== index));
    // The Remove button is gone: keep keyboard focus in the posts list.
    requestAnimationFrame(() => addButton.current?.focus());
  };

  return (
    <div className="space-y-2.5">
      {posts.map((post, index) => {
        const key = keyOf(post, index);
        const id = (field) => `${idPrefix}-${index}-${field}`;
        const types = POST_TYPES[post.platform] ?? [];
        const opened = isOpen(post, index);
        const state = postDeliveryState(post);
        const style = platformStyle(post.platform);
        const title = [post.platform || "Platform not set", post.post_type].filter(Boolean).join(" · ");
        // With one post the header is plain text (always open); otherwise it opens and closes the post.
        const Head = single ? "div" : "button";
        const headProps = single ? {} : { type: "button", onClick: () => toggle(key), "aria-expanded": opened, "aria-controls": opened ? id("fields") : undefined };
        return (
          <div
            key={key}
            ref={(el) => { headers.current[key] = el; }}
            className={`scroll-mt-4 overflow-hidden rounded-xl border border-l-4 bg-white transition ${style.stripe} ${
              opened ? "border-slate-300" : "border-slate-200 hover:border-slate-300"
            }`}
          >
            <div className={`flex items-center gap-3 px-3 py-2 ${opened ? "border-b border-slate-100" : ""}`}>
              <Head {...headProps} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[12px] font-extrabold ${style.chip}`}>
                  <span className="sr-only">Post </span>{index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={`min-w-0 truncate font-bold text-slate-800 ${compact ? "text-[12px]" : "text-[13px]"}`}>{title}</span>
                    {withResults && !post.id && <span className="shrink-0 rounded bg-brand-100 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-brand-700">New</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">{postSummary(post)}</span>
                </span>
              </Head>
              {/* Live / Not live / Dropped only means something once posts are saved (Edit Campaign). */}
              {withResults && (post.post_status === "Dropped"
                ? <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 ring-1 ring-inset ring-slate-200">Dropped</span>
                : <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${STATE_BADGE[state]}`}>{DELIVERY_LABELS[state]}</span>)}
              {posts.length > 1 && !listLocked && !isLivePost(post) && (
                <button
                  type="button"
                  onClick={() => remove(index)}
                  className="shrink-0 rounded-md px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                  aria-label={`Remove post ${index + 1}`}
                >
                  Remove
                </button>
              )}
              {!single && (
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  tabIndex={-1}
                  aria-hidden="true"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                >
                  <span className={`inline-block text-[12px] transition-transform ${opened ? "rotate-180" : ""}`}>▾</span>
                </button>
              )}
            </div>
            {opened && (
              <div className="p-3.5">
                <PostFields post={post} types={types} id={id} compact={compact} withResults={withResults} withCost={withCost} feesLocked={feesLocked}
                  liveLocked={!isLivePost(post) && !(liveOpen && post.post_status !== "Dropped")} onChange={(field, value) => update(index, field, value)} />
              </div>
            )}
          </div>
        );
      })}
      {!listLocked && <button
        ref={addButton}
        type="button"
        onClick={add}
        className="h-8 rounded-lg border border-dashed border-brand-300 bg-white px-3 text-[12px] font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
      >
        + Add {posts.length ? "another post" : "a post"}
      </button>}
      {listLocked && <p className="m-0 text-[11px] text-slate-500"><span aria-hidden="true">🔒 </span>Posts can be added or removed only while the fees can change (the POC's turn at Negotiation or earlier).</p>}
    </div>
  );
}

// The fields of one open post: the plan (platform, type, followers, profile), then — when editing —
// its cost and results. 12-column grid from lg, every row full: plan 3+3+2+4, fees a third each,
// video link half + live date + comment a quarter each, the six numbers a sixth each.
const SUBHEAD = "col-span-full m-0 text-[10.5px] font-extrabold uppercase tracking-[0.08em] text-slate-500";
const LOCK_NOTE = "ml-2 font-medium normal-case tracking-normal";

const LIVE_LOCKED_NOTE = "Live date and video link open once the draft is approved.";
const FEES_LOCKED_NOTE = "Can be changed only while it is the POC's turn at Negotiation or earlier.";

function PostFields({ post, types, id, compact, withResults, withCost, feesLocked, liveLocked, onChange }) {
  const FIELD = fieldClass(compact);
  const LABEL = labelClass(compact);
  const CELL = `${LABEL} lg:col-span-3`;
  // Fees take decimals and can be locked; followers and results are whole numbers.
  const numberInput = (key, { decimal = false, locked = false, placeholder } = {}) => (
    <input id={id(key)} type="text" inputMode={decimal ? "decimal" : "numeric"} autoComplete="off" value={post[key] ?? ""} placeholder={placeholder}
      disabled={locked} aria-describedby={locked ? id("fees-lock") : undefined}
      onChange={(e) => { const value = cleanNumber(e.target.value, decimal); if (value !== null) onChange(key, value); }} className={FIELD} />
  );
  const urlInput = (key, locked) => (
    <input id={id(key)} type="text" inputMode="url" autoComplete="off" spellCheck={false} value={post[key] ?? ""} placeholder="https://"
      disabled={locked} aria-describedby={locked ? id("live-lock") : undefined}
      onChange={(e) => onChange(key, e.target.value)} onBlur={(e) => onChange(key, withScheme(e.target.value))} className={FIELD} />
  );
  return (
    <div id={id("fields")} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
      {withResults && <p className={SUBHEAD}>Plan</p>}
      <label className={CELL} htmlFor={id("platform")}>
        <span>Platform<span aria-hidden="true" className="ml-0.5 text-rose-600">*</span></span>
        <select id={id("platform")} aria-required="true" value={post.platform ?? ""} onChange={(e) => onChange("platform", e.target.value)} className={FIELD}>
          {!post.platform && <option value="">Select platform</option>}
          {PLATFORM_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      <label className={CELL} htmlFor={id("post_type")}>
        <span>Post type</span>
        <select id={id("post_type")} value={post.post_type ?? ""} onChange={(e) => onChange("post_type", e.target.value)} className={FIELD}>
          <option value="">Not set</option>
          {[...new Set([...types, ...(post.post_type && !types.includes(post.post_type) ? [post.post_type] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className={`${LABEL} lg:col-span-2`} htmlFor={id("follower_count")}>
        <span>Follower count</span>
        {numberInput("follower_count", { placeholder: "e.g. 125000" })}
      </label>
      <label className={`${LABEL} lg:col-span-4`} htmlFor={id("profile_url")}>
        <span>Profile URL</span>
        {urlInput("profile_url", false)}
      </label>
      {withCost && (
        <>
          <p className={`${SUBHEAD} mt-2 border-t border-slate-100 pt-3`}>
            Cost{feesLocked && <span id={id("fees-lock")} className={LOCK_NOTE}><span aria-hidden="true">🔒 </span>{FEES_LOCKED_NOTE}</span>}
          </p>
          {FEE_FIELDS.map(([key, text]) => (
            <label key={key} className={`${LABEL} lg:col-span-4 ${key === "other_cost" ? "sm:col-span-2" : ""}`} htmlFor={id(key)}>
              <span>{text}</span>
              {numberInput(key, { decimal: true, locked: feesLocked, placeholder: "e.g. 25000" })}
            </label>
          ))}
        </>
      )}
      {withResults && (
        <>
          <p className={`${SUBHEAD} mt-2 border-t border-slate-100 pt-3`}>
            Results{liveLocked && <span id={id("live-lock")} className={LOCK_NOTE}><span aria-hidden="true">🔒 </span>{LIVE_LOCKED_NOTE}</span>}
          </p>
          <label className={`${LABEL} sm:col-span-2 lg:col-span-6`} htmlFor={id("video_link")}>
            <span>Video link</span>
            {urlInput("video_link", liveLocked)}
          </label>
          <label className={CELL} htmlFor={id("live_date")}>
            <span>Live date</span>
            <input id={id("live_date")} type="date" value={post.live_date ?? ""} disabled={liveLocked} aria-describedby={liveLocked ? id("live-lock") : undefined}
              onChange={(e) => onChange("live_date", e.target.value)} className={FIELD} />
          </label>
          <label className={CELL} htmlFor={id("comment_added")}>
            <span>Comment added?</span>
            <select id={id("comment_added")} value={post.comment_added ?? ""} onChange={(e) => onChange("comment_added", e.target.value)} className={FIELD}>
              <option value="">Not set</option><option value="Yes">Yes</option><option value="No">No</option>
            </select>
          </label>
          {RESULT_FIELDS.map(([key, text]) => (
            <label key={key} className={`${LABEL} lg:col-span-2`} htmlFor={id(key)}>
              <span>{text}</span>
              {numberInput(key)}
            </label>
          ))}
        </>
      )}
    </div>
  );
}
