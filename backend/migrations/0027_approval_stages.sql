-- Approval in stages, posts going live one by one, fees per post (shared/workflows.js).
--
--   influencer_campaigns.approval_stage  Pending → Soft Approval → Negotiation →
--                                        Service Aligned & Scripting → Shoot Aligned & Draft
--   influencer_campaigns.approval_status Pending / Sent for approval / Changes Requested / Approved / Dropped
--                                        (no more Live or Rejected: going live belongs to the posts)
--   influencer_campaigns.script_link     sent at Service Aligned & Scripting (optional)
--   influencer_campaigns.draft_link      sent at Shoot Aligned & Draft
--   campaign_posts.post_status           Pending / Live / Dropped
--   campaign_posts.influencer_fee, agency_fee, other_cost
--                                        the fees, per post. The campaign's fee columns become the
--                                        TOTALS of its posts that are not Dropped (services/posts.js
--                                        keeps them in step), so every report keeps reading them.
--   approval_history.stage               the stage a step belongs to (NULL = a step of the old flow)
--   approval_history.post_id             set on a post's step (went live / dropped / revived)
--   approval_history.details             JSON of what the step sent (fees per post, links, live date …)
--
-- Existing campaigns (old approval_status → new stage · status):
--   Pending            → Pending · Pending
--   Sent for approval  → Soft Approval · Sent for approval
--   Changes Requested  → Soft Approval · Changes Requested
--   Approved           → Negotiation · Pending           (goes through the new stages before going live)
--   Live               → Shoot Aligned & Draft · Approved (its posts with a live date become Live)
--   Rejected           → Soft Approval · Dropped
--   Dropped            → <stage of the status before it was dropped> · Dropped
--                        (Approved → Negotiation, Live → Shoot Aligned & Draft,
--                         Sent for approval / Changes Requested / Rejected → Soft Approval, else Pending)
-- Each campaign that moves gets one history row saying so. Old history rows are kept as they are.
-- Posts: a post with a live date → Live, every other post → Pending.
-- Fees: the campaign's fees go on its first post (a campaign with fees but no post gets Post 1).

ALTER TABLE influencer_campaigns ADD COLUMN approval_stage TEXT NOT NULL DEFAULT 'Pending';
ALTER TABLE influencer_campaigns ADD COLUMN script_link TEXT NOT NULL DEFAULT '';
ALTER TABLE influencer_campaigns ADD COLUMN draft_link TEXT NOT NULL DEFAULT '';

ALTER TABLE campaign_posts ADD COLUMN post_status TEXT NOT NULL DEFAULT 'Pending';
ALTER TABLE campaign_posts ADD COLUMN influencer_fee REAL;
ALTER TABLE campaign_posts ADD COLUMN agency_fee REAL;
ALTER TABLE campaign_posts ADD COLUMN other_cost REAL;

ALTER TABLE approval_history ADD COLUMN stage TEXT;
ALTER TABLE approval_history ADD COLUMN post_id INTEGER REFERENCES campaign_posts(id);
ALTER TABLE approval_history ADD COLUMN details TEXT CHECK (details IS NULL OR json_valid(details));

-- Old status → new stage · status, worked out once (dropped at the end of this file).
CREATE TABLE _approval_stage_map (
  campaign_id INTEGER PRIMARY KEY,
  old_status  TEXT NOT NULL,
  new_stage   TEXT NOT NULL,
  new_status  TEXT NOT NULL
);

INSERT INTO _approval_stage_map (campaign_id, old_status, new_stage, new_status)
SELECT c.id, c.approval_status,
  CASE c.approval_status
    WHEN 'Pending'           THEN 'Pending'
    WHEN 'Sent for approval' THEN 'Soft Approval'
    WHEN 'Changes Requested' THEN 'Soft Approval'
    WHEN 'Approved'          THEN 'Negotiation'
    WHEN 'Live'              THEN 'Shoot Aligned & Draft'
    WHEN 'Rejected'          THEN 'Soft Approval'
    WHEN 'Dropped' THEN
      CASE (SELECT h.status FROM approval_history h
            WHERE h.campaign_id = c.id AND h.status <> 'Dropped'
              AND h.id < (SELECT MAX(d.id) FROM approval_history d WHERE d.campaign_id = c.id AND d.status = 'Dropped')
            ORDER BY h.id DESC LIMIT 1)
        WHEN 'Approved'          THEN 'Negotiation'
        WHEN 'Live'              THEN 'Shoot Aligned & Draft'
        WHEN 'Sent for approval' THEN 'Soft Approval'
        WHEN 'Changes Requested' THEN 'Soft Approval'
        WHEN 'Rejected'          THEN 'Soft Approval'
        ELSE 'Pending'
      END
    ELSE 'Pending'
  END,
  CASE c.approval_status
    WHEN 'Sent for approval' THEN 'Sent for approval'
    WHEN 'Changes Requested' THEN 'Changes Requested'
    WHEN 'Approved'          THEN 'Pending'
    WHEN 'Live'              THEN 'Approved'
    WHEN 'Rejected'          THEN 'Dropped'
    WHEN 'Dropped'           THEN 'Dropped'
    ELSE 'Pending'
  END
FROM influencer_campaigns c;

-- One history row per campaign that moves, so the timeline shows what happened.
INSERT INTO approval_history (campaign_id, status, stage, remarks, created_at, created_by, modified_at, modified_by)
SELECT campaign_id, new_status, new_stage,
  'Moved to the new approval flow: ' || old_status || ' → ' || new_stage || ' · ' || new_status,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL
FROM _approval_stage_map
WHERE NOT (new_stage = 'Pending' AND new_status = 'Pending' AND old_status = 'Pending');

UPDATE influencer_campaigns SET
  approval_stage  = (SELECT m.new_stage  FROM _approval_stage_map m WHERE m.campaign_id = influencer_campaigns.id),
  approval_status = (SELECT m.new_status FROM _approval_stage_map m WHERE m.campaign_id = influencer_campaigns.id)
WHERE id IN (SELECT campaign_id FROM _approval_stage_map);

DROP TABLE _approval_stage_map;

-- Posts that already went live.
UPDATE campaign_posts SET post_status = 'Live'
WHERE live_date IS NOT NULL AND TRIM(live_date) <> '';

-- A campaign with fees but no post gets Post 1, so the fees have somewhere to go.
INSERT INTO campaign_posts (campaign_id, post_no, platform, created_at, created_by, modified_at, modified_by)
SELECT c.id, 1, 'Others', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), NULL
FROM influencer_campaigns c
WHERE NOT EXISTS (SELECT 1 FROM campaign_posts p WHERE p.campaign_id = c.id)
  AND (c.influencer_fee IS NOT NULL OR c.agency_fee IS NOT NULL OR c.other_cost IS NOT NULL);

-- The campaign's fees go on its first post; its totals stay the same.
UPDATE campaign_posts SET
  influencer_fee = (SELECT c.influencer_fee FROM influencer_campaigns c WHERE c.id = campaign_posts.campaign_id),
  agency_fee     = (SELECT c.agency_fee     FROM influencer_campaigns c WHERE c.id = campaign_posts.campaign_id),
  other_cost     = (SELECT c.other_cost     FROM influencer_campaigns c WHERE c.id = campaign_posts.campaign_id)
WHERE id = (SELECT p2.id FROM campaign_posts p2 WHERE p2.campaign_id = campaign_posts.campaign_id ORDER BY p2.post_no, p2.id LIMIT 1);
