-- Campaign posts: one campaign (one deal, one cost) can have several influencer posts,
-- e.g. an Instagram reel, an Instagram story and a YouTube video.
-- Each post has its own platform, profile, live date, link and numbers.
--
-- The campaign keeps its old columns as a SUMMARY of its posts, recalculated by the server
-- whenever posts change (services/posts.js → SYNC_CAMPAIGN_FROM_POSTS):
--   platform       = its posts' platforms ("Instagram,YouTube")
--   profile_url    = the first post's profile
--   follower_count = the largest follower count
--   live_date      = the EARLIEST post live date (coupon period, ad rights and reports run from it)
--   video_link     = the link of the earliest live post
--   views … saves  = totals of all posts
--   comment_added  = Yes when any post has Yes
-- So every report, the coupon rules and the other pages keep reading the campaign as before.
--
-- Existing data: every campaign becomes a campaign with ONE post (Post 1) holding its current
-- platform, profile, followers, live date, link and numbers. Nothing on the campaign changes.

CREATE TABLE campaign_posts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id     INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  post_no         INTEGER NOT NULL CHECK (post_no > 0),   -- 1, 2, 3 … within the campaign (form order)
  platform        TEXT    NOT NULL DEFAULT '',            -- Instagram / YouTube / Others
  post_type       TEXT    NOT NULL DEFAULT '',            -- Reel / Story / Post / Short / Long video …
  profile_url     TEXT    NOT NULL DEFAULT '',            -- the influencer's profile on that platform
  follower_count  INTEGER,
  live_date       TEXT,                                   -- YYYY-MM-DD, NULL = not live yet
  video_link      TEXT    NOT NULL DEFAULT '',
  views           INTEGER,
  likes           INTEGER,
  comments        INTEGER,
  shares          INTEGER,
  reposts         INTEGER,
  saves           INTEGER,
  comment_added   INTEGER,                                -- 1 = Yes, 0 = No, NULL = not set
  created_at      TEXT    NOT NULL,
  created_by      INTEGER REFERENCES users(id),
  modified_at     TEXT    NOT NULL,
  modified_by     INTEGER REFERENCES users(id)
);
CREATE INDEX idx_campaign_posts_campaign ON campaign_posts(campaign_id, post_no);

INSERT INTO campaign_posts (campaign_id, post_no, platform, post_type, profile_url, follower_count, live_date, video_link,
  views, likes, comments, shares, reposts, saves, comment_added, created_at, created_by, modified_at, modified_by)
SELECT id, 1, platform, '', profile_url, follower_count, NULLIF(TRIM(COALESCE(live_date, '')), ''), video_link,
  views, likes, comments, shares, reposts, saves, comment_added,
  COALESCE(created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), created_by,
  COALESCE(modified_at, created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), modified_by
FROM influencer_campaigns;
