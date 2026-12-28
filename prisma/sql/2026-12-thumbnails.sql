-- 動画のサムネを自動で作るための、列の追加（.claude/plans/060-video-thumbnails.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

-- サムネに使える写真の URL（良い順）と、ずっとピンぼけの動画か
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "photoUrls" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "photoBlurred" BOOLEAN NOT NULL DEFAULT false;
-- 選び直した写真と、YouTube に付けてあるサムネの印
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "photoUrl" TEXT;
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "thumbnail" TEXT;

COMMIT;
