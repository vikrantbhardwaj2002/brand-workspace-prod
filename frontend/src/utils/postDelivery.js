// Delivery state of a campaign's posts (the influencer's deliverables), from each post's
// due date (agreed publish date, migrations/0013) and live date. One place for the rule, used by the
// Home table (homeDashboard.js) and the posts form (components/PostsEditor.jsx).
//
//   live       — has a live date
//   overdue    — not live, due date before today
//   due_today  — not live, due today
//   scheduled  — not live, due date after today
//   no_due     — not live, no due date agreed
//
// Dates are "YYYY-MM-DD" strings, so they compare as text.

// Today in the browser's own time zone, as "YYYY-MM-DD".
export function todayIso(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const dateOf = (value) => String(value ?? "").trim().slice(0, 10);

export function postDeliveryState(post, today = todayIso()) {
  if (dateOf(post?.live_date)) return "live";
  const due = dateOf(post?.due_date);
  if (!due) return "no_due";
  if (due < today) return "overdue";
  return due === today ? "due_today" : "scheduled";
}

export const DELIVERY_LABELS = {
  live: "Live",
  overdue: "Overdue",
  due_today: "Due today",
  scheduled: "Scheduled",
  no_due: "Not live",
};

// { total, live, overdue } for a campaign's posts.
export function deliverySummary(posts, today = todayIso()) {
  const list = Array.isArray(posts) ? posts : [];
  const states = list.map((post) => postDeliveryState(post, today));
  return {
    total: list.length,
    live: states.filter((s) => s === "live").length,
    overdue: states.filter((s) => s === "overdue").length,
  };
}
