-- 活動報告の動画に付けた曲の、テーブルの追加（.claude/plans/042-my-songs.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

CREATE TABLE IF NOT EXISTS "PostSong" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "eventId" TEXT,
    "title" TEXT NOT NULL,
    "videoUrl" TEXT NOT NULL,
    "startSeconds" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostSong_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PostSong_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PostSong_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PostSong_postId_videoUrl_startSeconds_key" ON "PostSong"("postId", "videoUrl", "startSeconds");
CREATE INDEX IF NOT EXISTS "PostSong_eventId_idx" ON "PostSong"("eventId");

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "PostSong" ENABLE ROW LEVEL SECURITY;

COMMIT;
