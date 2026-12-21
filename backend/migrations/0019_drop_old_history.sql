-- The old editor and perf team histories are removed. Since 0018 every ad video step (editor and perf team
-- together) is in ad_video_history, and nothing reads or writes these two tables any more.
--   - Their ad video rows were copied into ad_video_history by 0018.
--   - Rows without an ad video (campaign_id only) are from before ad videos existed (0009): the campaign's
--     editing moved to its Ad Video 1, and a campaign nobody worked on has no ad video. These rows are
--     deleted with the tables. Take a backup first if you want to keep them (see DEPLOYMENT.md).
-- No other table points at these two, so dropping them breaks no foreign key.

DROP TABLE IF EXISTS editor_status_history;
DROP TABLE IF EXISTS perf_team_history;
