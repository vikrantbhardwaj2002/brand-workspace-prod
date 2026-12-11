-- Post due date: the date the influencer agreed to publish a post (the deliverable's deadline).
-- With it the app can tell "2 of 3 live, 1 overdue": a post is overdue when it has a due date,
-- that date has passed and the post has no live date yet (see frontend/src/utils/postDelivery.js).
-- NULL = no due date agreed. Existing posts have none.
ALTER TABLE campaign_posts ADD COLUMN due_date TEXT; -- YYYY-MM-DD
