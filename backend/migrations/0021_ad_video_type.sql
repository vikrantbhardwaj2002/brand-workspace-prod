-- Ad video type, chosen when the ad video is added and never changed:
--   perf_cut  the editor makes a performance cut (Pending → WIP → … → Live). Every existing video is one.
--   direct    the influencer's own Instagram post runs as the ad by its Meta Ads Code (partnership ad code):
--             no editing, it starts at "Sent for performance".
ALTER TABLE ad_videos ADD COLUMN video_type TEXT NOT NULL DEFAULT 'perf_cut' CHECK (video_type IN ('perf_cut', 'direct'));
