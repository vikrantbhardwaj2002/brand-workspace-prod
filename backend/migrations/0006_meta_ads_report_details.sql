-- Meta Ads performance can now be stored per reporting period, so one ad can be compared
-- month by month (e.g. October vs December): one row per ad per report_date.
--   report_date — the date (YYYY-MM-DD) the numbers in this row are for; month = substr(report_date, 1, 7)
--   funnel, location, ad_format — how the ad was run (text, blank when not given)
ALTER TABLE meta_ads_performance ADD COLUMN report_date TEXT;
ALTER TABLE meta_ads_performance ADD COLUMN funnel      TEXT NOT NULL DEFAULT '';
ALTER TABLE meta_ads_performance ADD COLUMN location    TEXT NOT NULL DEFAULT '';
ALTER TABLE meta_ads_performance ADD COLUMN ad_format   TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_meta_ads_report_date ON meta_ads_performance(report_date);
