// Home "Export Excel": what goes in the two tabs. The file itself is written by utils/excel.js.
//
//   Campaigns — one row per campaign: the columns the table shows (Campaign ID, fixed columns, the
//               view's columns), then Posts / Posts live / Posts overdue.
//   Posts     — one row per post of those same campaigns, all post fields. Linked by Campaign ID.
//               Not cut by the view (a view chooses campaign columns, not post columns).
//
// Campaign cost lives only on the Campaigns tab, so adding up the Posts tab never double-counts it.
import { DELIVERY_LABELS, deliverySummary, postDeliveryState, todayIso } from "./postDelivery";

// How a campaign column is written in Excel (see utils/excel.js). Anything not listed is text,
// except numeric fields, which the caller marks as "number".
const CAMPAIGN_COLUMN_TYPES = {
  id: "id",
  influencer_fee: "money", agency_fee: "money", other_cost: "money", total_cost: "money",
  cost_per_redeemed_order: "money2",
  live_date: "date", coupon_end_date: "date", first_ad_live_date: "date", ad_video_assigned_date: "date",
  profile_url: "link", video_link: "link",
};
const campaignColumnType = (id, numeric) => CAMPAIGN_COLUMN_TYPES[id] ?? (numeric ? "number" : "text");

// Always last on the Campaigns tab (each skipped when the view already has that column).
const POSTS_SUMMARY_COLUMNS = [
  { id: "posts_count", header: "Posts", value: (d) => d.total },
  { id: "posts_live", header: "Posts live", value: (d) => d.live },
  { id: "posts_overdue", header: "Posts overdue", value: (d) => d.overdue },
];

// The Campaigns tab. `columns` = [{ id, header, numeric }] as the table shows them;
// `valueOf(id, campaign)` = the raw value of a column (the view knows how to work out its metrics).
export function campaignsSheet(campaigns, columns, valueOf, today = todayIso()) {
  const summary = POSTS_SUMMARY_COLUMNS.filter((extra) => !columns.some((column) => column.id === extra.id));
  return {
    name: "Campaigns",
    columns: [
      ...columns.map(({ id, header, numeric }) => ({ header, type: campaignColumnType(id, numeric) })),
      ...summary.map(({ header }) => ({ header, type: "number" })),
    ],
    rows: campaigns.map((c) => {
      const delivery = deliverySummary(c.posts, today);
      return [...columns.map(({ id }) => valueOf(id, c)), ...summary.map((extra) => extra.value(delivery))];
    }),
  };
}

const POST_COLUMNS = [
  { header: "Campaign ID", type: "id", value: (c) => c.id },
  { header: "Influencer", value: (c) => c.influencer_name },
  { header: "Post", type: "id", value: (c, p) => p.post_no },
  { header: "Platform", value: (c, p) => p.platform },
  { header: "Type", value: (c, p) => p.post_type },
  { header: "Due date", type: "date", value: (c, p) => p.due_date },
  { header: "Live date", type: "date", value: (c, p) => p.live_date },
  { header: "Status", value: (c, p, today) => DELIVERY_LABELS[postDeliveryState(p, today)] },
  { header: "Profile URL", type: "link", value: (c, p) => p.profile_url },
  { header: "Followers", type: "number", value: (c, p) => p.follower_count },
  { header: "Views", type: "number", value: (c, p) => p.views },
  { header: "Likes", type: "number", value: (c, p) => p.likes },
  { header: "Comments", type: "number", value: (c, p) => p.comments },
  { header: "Shares", type: "number", value: (c, p) => p.shares },
  { header: "Reposts", type: "number", value: (c, p) => p.reposts },
  { header: "Saves", type: "number", value: (c, p) => p.saves },
  { header: "Engagement", type: "number", value: (c, p) => (p.live_date ? p.total_engagement : "") },
  { header: "Comment added", value: (c, p) => p.comment_added },
  { header: "Video link", type: "link", value: (c, p) => p.video_link },
];

// The Posts tab for these campaigns.
export function postsSheet(campaigns, today = todayIso()) {
  return {
    name: "Posts",
    columns: POST_COLUMNS.map(({ header, type }) => ({ header, type })),
    rows: campaigns.flatMap((c) => (c.posts ?? []).map((p) => POST_COLUMNS.map((column) => column.value(c, p, today)))),
  };
}
