// Delivery state of a campaign's posts (the influencer's deliverables): a post is live once it has a
// live date. One place for the rule, used by the Home table (homeDashboard.js), the posts form
// (components/PostsEditor.jsx) and the Excel export (utils/campaignExport.js).

const dateOf = (value) => String(value ?? "").trim().slice(0, 10);

export function postDeliveryState(post) {
  return dateOf(post?.live_date) ? "live" : "not_live";
}

export const DELIVERY_LABELS = {
  live: "Live",
  not_live: "Not live",
};

// { total, live } for a campaign's posts.
export function deliverySummary(posts) {
  const list = Array.isArray(posts) ? posts : [];
  return {
    total: list.length,
    live: list.filter((post) => postDeliveryState(post) === "live").length,
  };
}
