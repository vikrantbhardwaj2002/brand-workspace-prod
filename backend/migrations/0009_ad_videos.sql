-- Ad Videos: one campaign can have many videos made by our editors and run as Meta ads.
-- Editing and perf now belong to the ad video, not to the campaign. The influencer's own post
-- (video_link, live_date, approval) stays on the campaign.
--   ad_videos.ads_name = meta_ads_performance.ads_name   links a video to its Meta results
-- The old campaign columns are copied here and removed in 0010.

CREATE TABLE ad_videos (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id             INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  video_no                INTEGER NOT NULL CHECK (video_no > 0),   -- 1, 2, 3 … within the campaign
  note                    TEXT    NOT NULL DEFAULT '',             -- e.g. "10 sec hook"
  editor_id               INTEGER REFERENCES users(id),            -- NULL = unassigned
  assigned_by             INTEGER REFERENCES users(id),            -- influencer lead who assigned the editor
  assigned_date           TEXT,
  editor_status           TEXT    NOT NULL DEFAULT 'Pending',
  editor_approval_sent_to INTEGER REFERENCES users(id),            -- editor lead it was last sent to
  editor_output_url       TEXT    NOT NULL DEFAULT '',
  perf_team_status        TEXT,                                    -- NULL until editor_status is Closed
  ads_name                TEXT    NOT NULL DEFAULT '',
  per_live_date           TEXT,
  remarks                 TEXT    NOT NULL DEFAULT '',
  created_at              TEXT    NOT NULL,
  created_by              INTEGER REFERENCES users(id),
  modified_at             TEXT    NOT NULL,
  modified_by             INTEGER REFERENCES users(id),
  UNIQUE (campaign_id, video_no)
);
CREATE INDEX idx_ad_videos_editor ON ad_videos(editor_id, editor_status);
CREATE UNIQUE INDEX idx_ad_videos_ads_name ON ad_videos(ads_name COLLATE NOCASE) WHERE ads_name <> '';

ALTER TABLE editor_status_history ADD COLUMN ad_video_id INTEGER REFERENCES ad_videos(id);
ALTER TABLE editor_status_history ADD COLUMN editor_id   INTEGER REFERENCES users(id);
ALTER TABLE perf_team_history     ADD COLUMN ad_video_id INTEGER REFERENCES ad_videos(id);
ALTER TABLE meta_ads_performance  ADD COLUMN ads_name    TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_editor_history_video ON editor_status_history(ad_video_id);
CREATE INDEX idx_perf_history_video   ON perf_team_history(ad_video_id);
CREATE INDEX idx_meta_ads_name        ON meta_ads_performance(ads_name COLLATE NOCASE);

-- Every campaign with any editing, perf or Meta data gets Ad Video 1. The ads name is kept when it is
-- filled in and no earlier campaign has it, otherwise it is generated (the old name goes in remarks).
INSERT INTO ad_videos (campaign_id, video_no, note, editor_id, assigned_date, editor_status,
    editor_approval_sent_to, editor_output_url, perf_team_status, ads_name, per_live_date, remarks,
    created_at, created_by, modified_at, modified_by)
SELECT c.id, 1, c.editor_assigned_to_remarks, c.editor_assigned_to, c.editor_assigned_date, c.editor_status,
    c.editor_approval_sent_to, c.editor_output_url, c.perf_team_status,
    CASE WHEN TRIM(c.ads_name) <> '' AND NOT EXISTS (
           SELECT 1 FROM influencer_campaigns o WHERE o.id < c.id AND TRIM(o.ads_name) = TRIM(c.ads_name) COLLATE NOCASE)
         THEN TRIM(c.ads_name)
         ELSE REPLACE(TRIM(c.influencer_name), ' ', '') || '_' || c.id || '_AV1' END,
    c.per_live_date,
    CASE WHEN TRIM(c.ads_name) <> '' AND EXISTS (
           SELECT 1 FROM influencer_campaigns o WHERE o.id < c.id AND TRIM(o.ads_name) = TRIM(c.ads_name) COLLATE NOCASE)
         THEN 'Old ads name: ' || TRIM(c.ads_name) ELSE '' END,
    c.created_at, c.created_by, c.modified_at, c.modified_by
FROM influencer_campaigns c
WHERE c.editor_assigned_to IS NOT NULL
   OR COALESCE(c.editor_assigned_date, '') <> ''
   OR c.editor_assigned_to_remarks <> ''
   OR c.editor_status <> 'Pending'
   OR c.editor_approval_sent_to IS NOT NULL
   OR c.editor_output_url <> ''
   OR c.perf_team_status IS NOT NULL
   OR TRIM(c.ads_name) <> ''
   OR COALESCE(c.per_live_date, '') <> ''
   OR EXISTS (SELECT 1 FROM editor_status_history h WHERE h.campaign_id = c.id AND h.status <> 'Pending')
   OR EXISTS (SELECT 1 FROM perf_team_history h WHERE h.campaign_id = c.id)
   OR EXISTS (SELECT 1 FROM meta_ads_performance m WHERE m.campaign_id = c.id);

-- Existing steps and results belong to Ad Video 1. (The first "Pending" editor step of a campaign
-- without an ad video keeps ad_video_id NULL.)
UPDATE editor_status_history SET ad_video_id = (SELECT v.id FROM ad_videos v WHERE v.campaign_id = editor_status_history.campaign_id AND v.video_no = 1);
UPDATE perf_team_history     SET ad_video_id = (SELECT v.id FROM ad_videos v WHERE v.campaign_id = perf_team_history.campaign_id AND v.video_no = 1);
UPDATE meta_ads_performance  SET ads_name = COALESCE((SELECT v.ads_name FROM ad_videos v WHERE v.campaign_id = meta_ads_performance.campaign_id AND v.video_no = 1), '');
