-- Editing and perf live in ad_videos (0009 copied every value), so the campaign's own columns go.
-- Take a backup first (deploy does): this removes columns and cannot be undone by a rollback.
ALTER TABLE influencer_campaigns DROP COLUMN editor_assigned_to;
ALTER TABLE influencer_campaigns DROP COLUMN editor_assigned_date;
ALTER TABLE influencer_campaigns DROP COLUMN editor_assigned_to_remarks;
ALTER TABLE influencer_campaigns DROP COLUMN editor_output_url;
ALTER TABLE influencer_campaigns DROP COLUMN editor_status;
ALTER TABLE influencer_campaigns DROP COLUMN editor_approval_sent_to;
ALTER TABLE influencer_campaigns DROP COLUMN perf_team_status;
ALTER TABLE influencer_campaigns DROP COLUMN ads_name;
ALTER TABLE influencer_campaigns DROP COLUMN per_live_date;
