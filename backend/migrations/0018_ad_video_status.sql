-- Ad Video Status: the editor status and the perf team status of an ad video become ONE status,
-- with ONE activity history (shared/workflows.js, WORKFLOWS.video):
--   Pending → WIP → Sent for approval → Sent for performance → Live
--   (Changes Requested, Editor Changed, Rejected, Dropped on the way)
--
--   ad_videos.video_status   replaces editor_status + perf_team_status (both removed here)
--   ad_video_history         replaces the ad video rows of editor_status_history + perf_team_history
--
-- How today's values move over:
--   editor status not Closed                       → the same status (Pending, WIP, Sent for approval, …)
--   editor Closed + perf Pending (or none)         → Sent for performance
--   editor Closed + perf Live / Rejected / Dropped → Live / Rejected / Dropped
-- History: editor steps keep their status ("Closed" becomes "Sent for performance"). Perf steps keep theirs
-- ("Pending" becomes "Sent for performance"), except the automatic first perf "Pending" row, which only
-- repeated the editor's "Closed" step.
--
-- editor_status_history and perf_team_history are NOT changed or removed: they keep the old steps as they
-- were (and the campaign rows from before ad videos existed). Nothing reads them for ad videos any more.

CREATE TABLE ad_video_history (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id       INTEGER NOT NULL REFERENCES influencer_campaigns(id),
  ad_video_id       INTEGER NOT NULL REFERENCES ad_videos(id),
  status            TEXT    NOT NULL,
  remarks           TEXT    NOT NULL DEFAULT '',
  sent_to           INTEGER REFERENCES users(id),            -- whom a "Sent for approval" step was sent to
  editor_id         INTEGER REFERENCES users(id),            -- the video's editor at that step
  editor_output_url TEXT    NOT NULL DEFAULT '',             -- given with "Sent for approval"
  ads_code          TEXT    NOT NULL DEFAULT '',             -- given with "Sent for approval"
  ads_name          TEXT    NOT NULL DEFAULT '',
  per_live_date     TEXT,                                    -- given with "Live"
  created_at        TEXT    NOT NULL,
  created_by        INTEGER REFERENCES users(id),
  modified_at       TEXT    NOT NULL,
  modified_by       INTEGER REFERENCES users(id)
);
CREATE INDEX idx_ad_video_history_video    ON ad_video_history(ad_video_id);
CREATE INDEX idx_ad_video_history_campaign ON ad_video_history(campaign_id);

-- Editor steps of ad videos.
INSERT INTO ad_video_history (campaign_id, ad_video_id, status, remarks, sent_to, editor_id, editor_output_url,
    created_at, created_by, modified_at, modified_by)
SELECT h.campaign_id, h.ad_video_id,
       CASE h.status WHEN 'Closed' THEN 'Sent for performance' ELSE h.status END,
       h.remarks, h.sent_to, h.editor_id, h.editor_output_url,
       h.created_at, h.created_by, h.modified_at, h.modified_by
FROM editor_status_history h
WHERE h.ad_video_id IS NOT NULL
ORDER BY h.created_at, h.id;

-- Perf steps of ad videos, without each video's first perf row (the automatic "Pending" when editing closed).
INSERT INTO ad_video_history (campaign_id, ad_video_id, status, remarks, ads_name, per_live_date,
    created_at, created_by, modified_at, modified_by)
SELECT h.campaign_id, h.ad_video_id,
       CASE h.status WHEN 'Pending' THEN 'Sent for performance' ELSE h.status END,
       h.remarks, h.ads_name, h.per_live_date,
       h.created_at, h.created_by, h.modified_at, h.modified_by
FROM perf_team_history h
WHERE h.ad_video_id IS NOT NULL
  AND NOT (h.status = 'Pending'
           AND h.id = (SELECT MIN(f.id) FROM perf_team_history f WHERE f.ad_video_id = h.ad_video_id))
ORDER BY h.created_at, h.id;

-- The one status.
ALTER TABLE ad_videos ADD COLUMN video_status TEXT NOT NULL DEFAULT 'Pending';
UPDATE ad_videos SET video_status = CASE
  WHEN editor_status = 'Closed' THEN
    CASE COALESCE(perf_team_status, 'Pending')
      WHEN 'Live'     THEN 'Live'
      WHEN 'Rejected' THEN 'Rejected'
      WHEN 'Dropped'  THEN 'Dropped'
      ELSE 'Sent for performance'
    END
  ELSE editor_status
END;

-- The old status columns go (their index first: SQLite cannot drop an indexed column).
DROP INDEX idx_ad_videos_editor;
ALTER TABLE ad_videos DROP COLUMN editor_status;
ALTER TABLE ad_videos DROP COLUMN perf_team_status;
CREATE INDEX idx_ad_videos_editor ON ad_videos(editor_id, video_status);
