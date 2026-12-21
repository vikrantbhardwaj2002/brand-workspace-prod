-- Email log: one row per email the app tried to send (services/mail.js → sendMail).
-- First use: the "Request to Live" email when an ad video's editor status becomes Closed
-- (services/adVideos.js → addAdVideoActivity).
--
-- The app writes every column except `note`, once, and never changes the row afterwards.
--   status   'sent'      Gmail accepted it
--            'failed'    Gmail refused it or did not answer: `error` says why
--            'not sent'  nothing to send to (To empty) or Gmail is not set up: `error` says which
-- `subject` and `body` are the email exactly as sent, so a failed one can be sent again by hand
-- (copy to_emails / cc_emails / subject / body into Gmail), and the result written in `note`.
-- To-do list: status 'failed' or 'not sent' with an empty note.
CREATE TABLE email_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_video_id  INTEGER REFERENCES ad_videos(id),             -- the email is about this ad video (NULL: not about one)
  campaign_id  INTEGER REFERENCES influencer_campaigns(id),  -- and its campaign
  to_emails    TEXT    NOT NULL DEFAULT '',                  -- comma separated
  cc_emails    TEXT    NOT NULL DEFAULT '',                  -- comma separated, '' = none
  subject      TEXT    NOT NULL DEFAULT '',
  body         TEXT    NOT NULL DEFAULT '',
  status       TEXT    NOT NULL CHECK (status IN ('sent', 'failed', 'not sent')),
  error        TEXT    NOT NULL DEFAULT '',                  -- '' when sent
  sent_by      INTEGER REFERENCES users(id),                 -- whose action sent it (the influencer lead who closed it)
  created_at   TEXT    NOT NULL,                             -- ISO date-time of the attempt
  note         TEXT    NOT NULL DEFAULT ''                   -- filled in by hand, e.g. "Sent manually from Gmail by …"
);

CREATE INDEX idx_email_log_ad_video ON email_log(ad_video_id);
CREATE INDEX idx_email_log_status ON email_log(status, created_at);
