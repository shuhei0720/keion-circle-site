-- YouTube の限定公開に動画を置くための、テーブルの追加（.claude/plans/008-youtube-videos.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

-- 動画を上げる先のチャンネル（1行だけ）
CREATE TABLE IF NOT EXISTS "YouTubeConnection" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "channelId" TEXT NOT NULL,
    "channelTitle" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiredAt" TIMESTAMP(3),

    CONSTRAINT "YouTubeConnection_pkey" PRIMARY KEY ("id")
);

-- このサイトから上げた動画
CREATE TABLE IF NOT EXISTS "YouTubeVideo" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "link" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "YouTubeVideo_pkey" PRIMARY KEY ("id")
);

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "YouTubeConnection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "YouTubeVideo" ENABLE ROW LEVEL SECURITY;

COMMIT;
