-- Emails are now sent as text + HTML (services/mail.js). email_log.body keeps the plain-text version
-- (the one to copy into Gmail when sending a failed email by hand); body_html keeps the HTML version
-- exactly as sent. '' = the email had no HTML part.
ALTER TABLE email_log ADD COLUMN body_html TEXT NOT NULL DEFAULT '';
