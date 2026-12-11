-- Ads Code: the code an ad video runs under in Meta, next to its Ads Name.
-- The perf team can change both at any perf stage without changing the perf status
-- (PATCH /ad-videos/:id/ads). An ad goes live by its name, its code or both, so at least
-- one of the two is always filled in. Each change is logged in perf_team_history.
-- '' = no code. A code belongs to one ad video only (like ads_name).
ALTER TABLE ad_videos         ADD COLUMN ads_code TEXT NOT NULL DEFAULT '';
ALTER TABLE perf_team_history ADD COLUMN ads_code TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX idx_ad_videos_ads_code ON ad_videos(ads_code COLLATE NOCASE) WHERE ads_code <> '';
