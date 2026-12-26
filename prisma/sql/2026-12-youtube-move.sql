-- サイトに保存した動画を YouTube へ移すための、列の追加（.claude/plans/009-move-videos-to-youtube.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

-- 移す前の動画の URL。元の動画を消したら NULL に戻す
ALTER TABLE "YouTubeVideo" ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "YouTubeVideo_sourceUrl_key" ON "YouTubeVideo"("sourceUrl");

COMMIT;
