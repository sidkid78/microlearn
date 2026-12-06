-- ============================================================================
-- Let members read the slides of lessons delivered to them.
--
-- A lesson stopped being one rendered MP4 and became narration + slides:
--   narration/<profession>/<video id>.wav          -> generated_videos.video_storage_path
--   slides/<profession>/<video id>/<n>.(png|jpg)   -> generated_videos.ai_metadata.slides[]
--                                                    (slide 1 is also thumbnail_storage_path)
-- The storage policy still only matched video_storage_path, so a signed-in
-- member could stream the narration but every slide signed to an empty URL:
-- the player showed a black frame and React warned about src="". It went
-- unnoticed because the dev bypass read with the service role, which skips
-- these policies.
--
-- The video id is the third folder of a slide's path, so a slide is readable
-- exactly when its lesson has been delivered to the caller.
-- ============================================================================

DROP POLICY IF EXISTS "microlearn: stream delivered videos" ON storage.objects;

CREATE POLICY "microlearn: stream delivered lessons"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'learning-videos'
        AND (
            EXISTS (
                SELECT 1
                FROM microlearn.user_feed_deliveries ufd
                JOIN microlearn.generated_videos gv ON ufd.video_id = gv.id
                WHERE ufd.user_id = (SELECT auth.uid())
                  AND (
                      gv.video_storage_path = storage.objects.name
                      OR (
                          (storage.foldername(storage.objects.name))[1] = 'slides'
                          AND (storage.foldername(storage.objects.name))[3] = gv.id::text
                      )
                  )
            )
            OR microlearn.is_admin()
        )
    );
