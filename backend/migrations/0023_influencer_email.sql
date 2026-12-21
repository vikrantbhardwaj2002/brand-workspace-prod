-- The influencer's email address, entered on Add Campaign and Edit Campaign (blank when not known).

ALTER TABLE influencer_campaigns ADD COLUMN influencer_email TEXT NOT NULL DEFAULT '';
