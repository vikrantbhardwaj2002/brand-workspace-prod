-- One Ads Code only: the one on each ad video (ad_videos.ads_code, migration 0014).
--   influencer_campaigns.ad_code   the old campaign-wide "AD Code" of the Edit Campaign form. An ad runs
--                                  per ad video, so the code belongs there. Empty on every campaign when removed.
--   perf_team_history.ads_code     a copy of the code on each perf step. Not shown anywhere; a change of the
--                                  code is still recorded in that step's remarks ("Ads Code: — → 1202…").
-- Nothing else (index, view, trigger) uses these columns.
ALTER TABLE influencer_campaigns DROP COLUMN ad_code;
ALTER TABLE perf_team_history    DROP COLUMN ads_code;
