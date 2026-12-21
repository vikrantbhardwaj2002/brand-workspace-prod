-- The ad video's Ads Code and Ads Name are Meta's: renamed so they are not confused with the ad video itself
-- ("Ad Video 1" = video_no). The data stays as it is; only the column names change.
--   ad_videos.ads_code / ads_name          → meta_ads_code / meta_ads_name
--   ad_video_history.ads_code / ads_name   → meta_ads_code / meta_ads_name
-- meta_ads_performance.ads_name keeps its name: that table is Meta's own report, and
-- ad_videos.meta_ads_name = meta_ads_performance.ads_name still links a video to its Meta results.
-- Since this change a new ad video starts with a blank Meta Ads Name (the perf team enters the real one).

ALTER TABLE ad_videos RENAME COLUMN ads_code TO meta_ads_code;
ALTER TABLE ad_videos RENAME COLUMN ads_name TO meta_ads_name;
ALTER TABLE ad_video_history RENAME COLUMN ads_code TO meta_ads_code;
ALTER TABLE ad_video_history RENAME COLUMN ads_name TO meta_ads_name;

-- Same unique rules (case ignored, only when filled in), under names that match the columns.
DROP INDEX IF EXISTS idx_ad_videos_ads_code;
DROP INDEX IF EXISTS idx_ad_videos_ads_name;
CREATE UNIQUE INDEX idx_ad_videos_meta_ads_code ON ad_videos(meta_ads_code COLLATE NOCASE) WHERE meta_ads_code <> '';
CREATE UNIQUE INDEX idx_ad_videos_meta_ads_name ON ad_videos(meta_ads_name COLLATE NOCASE) WHERE meta_ads_name <> '';
