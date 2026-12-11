import React, { useEffect, useRef, useState } from "react";
import { DELIVERY_LABELS, postDeliveryState } from "../utils/postDelivery";

// The influencer's posts under one campaign (one deal, one cost): e.g. Instagram reel + Instagram
// story + YouTube video. Used by Add Campaign (what is planned, with each post's due date) and Edit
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
const NUMBER_KEYS = new Set(["follower_count", ...RESULT_FIELDS.map(([key]) => key)]);

let newPostNo = 0;
const newKey = () => `new-${++newPostNo}`;

export const emptyPost = (platform = "Instagram") => ({
  _key: newKey(),
  platform, post_type: POST_TYPES[platform]?.[0] ?? "", profile_url: "", follower_count: "",
  due_date: "", live_date: "", video_link: "", views: "", likes: "", comments: "", shares: "", reposts: "", saves: "", comment_added: "",
});

// The posts as the API wants them: numbers as numbers, blanks as "".
export const postsPayload = (posts) => posts.map((post) => Object.fromEntries(
  Object.entries(post).filter(([key]) => key !== "_key").map(([key, value]) => [key,
    NUMBER_KEYS.has(key) ? (value === "" || value === null || value === undefined ? "" : Number(value)) : typeof value === "string" ? value.trim() : value]),
));

// Form checks the server makes too: every post needs a platform; a coupon needs a live post.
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
  else if (post.due_date) parts.push(`Due ${shortDate(post.due_date)}`);
  else parts.push("No due date");
  if (has(post.views)) parts.push(`${Number(post.views).toLocaleString("en-IN")} views`);
  const profile = String(post.profile_url ?? "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  if (profile) parts.push(profile);
  return parts.join(" · ");
}
const STATE_BADGE = {
  live: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  overdue: "bg-rose-50 text-rose-700 ring-rose-200",
  due_today: "bg-amber-50 text-amber-700 ring-amber-200",
  scheduled: "bg-sky-50 text-sky-700 ring-sky-200",
  no_due: "bg-slate-100 text-slate-500 ring-slate-200",
};
// Each platform has its own colour, so posts are told apart at a glance.
const PLATFORM_STYLE = {
  Instagram: { stripe: "border-l-pink-500", chip: "bg-pink-50 text-pink-700 ring-pink-200" },
  YouTube: { stripe: "border-l-red-500", chip: "bg-red-50 text-red-700 ring-red-200" },
  Others: { stripe: "border-l-slate-400", chip: "bg-slate-100 text-slate-600 ring-slate-200" },
};
const platformStyle = (platform) => PLATFORM_STYLE[platform] ?? PLATFORM_STYLE.Others;

export const earliestLiveDate = (posts) => posts.map((p) => String(p.live_date ?? "").trim()).filter(Boolean).sort()[0] ?? "";

const FIELD = "h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/10 disabled:cursor-not-allowed disabled:bg-slate-50";
const LABEL = "flex min-w-0 flex-col gap-1 text-[10px] font-semibold text-slate-600";

const keyOf = (post, index) => (post.id ? `id-${post.id}` : post._key ?? `index-${index}`);

export default function PostsEditor({ posts, onChange, withResults = false, idPrefix = "post" }) {
  // The one open post (its key). null = all closed. With one post, it is always open.
  const [openKey, setOpenKey] = useState(() => (posts.length === 1 ? keyOf(posts[0], 0) : null));
  const headers = useRef({});
  const justOpened = useRef(null);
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
        return (
          <div
            key={key}
            ref={(el) => { headers.current[key] = el; }}
            className={`scroll-mt-4 overflow-hidden rounded-xl border border-l-4 bg-white transition ${style.stripe} ${
              opened ? "border-brand-300 shadow-[0_4px_18px_rgba(112,72,232,0.12)]" : "border-slate-200 hover:border-slate-300"
            }`}
          >
            <div className={`flex items-center gap-3 px-3 py-2 ${opened ? "border-b border-slate-100 bg-brand-50/40" : ""}`}>
              <button
                type="button"
                onClick={() => !single && toggle(key)}
                aria-expanded={opened}
                aria-controls={id("fields")}
                disabled={single}
                className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
              >
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[12px] font-extrabold ring-1 ring-inset ${style.chip}`}>
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-[12px] font-bold text-slate-800">Post {index + 1}</span>
                    <span className="truncate text-[11px] font-semibold text-slate-600">{title}</span>
                    {!post.id && <span className="rounded bg-brand-100 px-1.5 py-px text-[8.5px] font-extrabold uppercase tracking-wide text-brand-700">New</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-slate-400">{postSummary(post)}</span>
                </span>
              </button>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ring-1 ring-inset ${STATE_BADGE[state]}`}>{DELIVERY_LABELS[state]}</span>
              {posts.length > 1 && (
                <button
                  type="button"
                  onClick={() => remove(index)}
                  className="shrink-0 rounded-md px-2 py-1 text-[10px] font-bold text-rose-600 hover:bg-rose-50"
                  aria-label={`Remove post ${index + 1}`}
                >
                  Remove
                </button>
              )}
              {!single && (
                <button
                  type="button"
                  onClick={() => toggle(key)}
                  aria-label={opened ? `Close post ${index + 1}` : `Open post ${index + 1}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100"
                >
                  <span className={`inline-block text-[12px] transition-transform ${opened ? "rotate-180" : ""}`}>▾</span>
                </button>
              )}
            </div>
            {opened && (
              <div className="p-3.5">
                <PostFields post={post} types={types} id={id} withResults={withResults} onChange={(field, value) => update(index, field, value)} />
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={add}
        className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-brand-300 bg-white text-[11px] font-bold text-brand-700 hover:bg-brand-50"
      >
        <span className="text-[14px] leading-none">+</span> Add {posts.length ? "another post" : "a post"}
      </button>
    </div>
  );
}

// The fields of one open post: the plan (platform, type, due date, profile), then — when editing —
// its results (live date, link, numbers).
const SUBHEAD = "col-span-full m-0 text-[9.5px] font-extrabold uppercase tracking-[0.08em] text-slate-400";

function PostFields({ post, types, id, withResults, onChange }) {
  return (
    <div id={id("fields")} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {withResults && <p className={SUBHEAD}>Plan</p>}
      <label className={LABEL} htmlFor={id("platform")}>
        <span>Platform <span className="text-rose-500">*</span></span>
        <select id={id("platform")} value={post.platform ?? ""} onChange={(e) => onChange("platform", e.target.value)} className={FIELD}>
          {!post.platform && <option value="">Select platform</option>}
          {PLATFORM_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </label>
      <label className={LABEL} htmlFor={id("post_type")}>
        <span>Post type</span>
        <select id={id("post_type")} value={post.post_type ?? ""} onChange={(e) => onChange("post_type", e.target.value)} className={FIELD}>
          <option value="">Not set</option>
          {[...new Set([...types, ...(post.post_type && !types.includes(post.post_type) ? [post.post_type] : [])])].map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label className={LABEL} htmlFor={id("due_date")}>
        <span title="The date the influencer agreed to publish this post. Past it and not live = overdue.">Due date</span>
        <input id={id("due_date")} type="date" value={post.due_date ?? ""} onChange={(e) => onChange("due_date", e.target.value)} className={FIELD} />
      </label>
      <label className={LABEL} htmlFor={id("follower_count")}>
        <span>Follower count</span>
        <input id={id("follower_count")} type="number" min={0} step={1} value={post.follower_count ?? ""} placeholder="Enter value" onChange={(e) => onChange("follower_count", e.target.value)} className={FIELD} />
      </label>
      <label className={`${LABEL} sm:col-span-2 lg:col-span-4`} htmlFor={id("profile_url")}>
        <span>Profile URL</span>
        <input id={id("profile_url")} type="url" value={post.profile_url ?? ""} placeholder="https://" onChange={(e) => onChange("profile_url", e.target.value)} className={FIELD} />
      </label>
      {withResults && (
        <>
          <p className={`${SUBHEAD} mt-2 border-t border-slate-100 pt-3`}>Results</p>
          <label className={LABEL} htmlFor={id("live_date")}>
            <span>Live date</span>
            <input id={id("live_date")} type="date" value={post.live_date ?? ""} onChange={(e) => onChange("live_date", e.target.value)} className={FIELD} />
          </label>
          <label className={`${LABEL} sm:col-span-2`} htmlFor={id("video_link")}>
            <span>Video link</span>
            <input id={id("video_link")} type="url" value={post.video_link ?? ""} placeholder="https://" onChange={(e) => onChange("video_link", e.target.value)} className={FIELD} />
          </label>
          <label className={LABEL} htmlFor={id("comment_added")}>
            <span>Comment added?</span>
            <select id={id("comment_added")} value={post.comment_added ?? ""} onChange={(e) => onChange("comment_added", e.target.value)} className={FIELD}>
              <option value="">Not set</option><option value="Yes">Yes</option><option value="No">No</option>
            </select>
          </label>
          {RESULT_FIELDS.map(([key, text]) => (
            <label key={key} className={LABEL} htmlFor={id(key)}>
              <span>{text}</span>
              <input id={id(key)} type="number" min={0} step={1} value={post[key] ?? ""} placeholder="Enter value" onChange={(e) => onChange(key, e.target.value)} className={FIELD} />
            </label>
          ))}
        </>
      )}
    </div>
  );
}
