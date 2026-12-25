-- リニューアル（2026年12月）で追加するテーブルと列。
--
-- ・追加のみ。既存の行・列・テーブルは変更しない（既存の行には既定値が入る）
-- ・何度実行しても同じ結果になる
-- ・適用後も、適用前のアプリはそのまま動く
-- ・手順と確認方法は docs/release/2026-12-renewal.md
--
-- 生成元: prisma migrate diff（変更前の schema.prisma → 変更後）。IF NOT EXISTS を足して再実行できる形にしている。

BEGIN;

-- 既存テーブルへの列追加（既定値つき）
ALTER TABLE "Post" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'published';
ALTER TABLE "ActivityParticipant" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'yes';
ALTER TABLE "EventParticipant" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'yes';
-- パスワードを変えたら、それより前のログインを無効にするための列（既存の行は NULL のまま＝いまのログインは切れない）
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP(3);

-- 回数制限（ログインの連続失敗など）
CREATE TABLE IF NOT EXISTS "RateLimit" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

-- 日程調整
CREATE TABLE IF NOT EXISTS "Poll" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'activity',
    "location" TEXT,
    "locationUrl" TEXT,
    "deadline" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'open',
    "decidedOptionId" TEXT,
    "activityScheduleId" TEXT,
    "eventId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Poll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PollOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PollResponse" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PollResponse_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PollAnswer" (
    "id" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "PollAnswer_pkey" PRIMARY KEY ("id")
);

-- 保存した動画の付帯情報
CREATE TABLE IF NOT EXISTS "VideoAsset" (
    "url" TEXT NOT NULL,
    "playUrl" TEXT,
    "posterUrl" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "duration" DOUBLE PRECISION,
    "bytes" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VideoAsset_pkey" PRIMARY KEY ("url")
);

CREATE INDEX IF NOT EXISTS "Poll_status_idx" ON "Poll"("status");
CREATE UNIQUE INDEX IF NOT EXISTS "PollOption_pollId_startsAt_key" ON "PollOption"("pollId", "startsAt");
CREATE UNIQUE INDEX IF NOT EXISTS "PollResponse_pollId_userId_key" ON "PollResponse"("pollId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "PollAnswer_responseId_optionId_key" ON "PollAnswer"("responseId", "optionId");

-- 外部キー（ADD CONSTRAINT には IF NOT EXISTS が無いため、存在を確かめてから追加する）
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Poll_userId_fkey') THEN
    ALTER TABLE "Poll" ADD CONSTRAINT "Poll_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PollOption_pollId_fkey') THEN
    ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PollResponse_pollId_fkey') THEN
    ALTER TABLE "PollResponse" ADD CONSTRAINT "PollResponse_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PollResponse_userId_fkey') THEN
    ALTER TABLE "PollResponse" ADD CONSTRAINT "PollResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PollAnswer_responseId_fkey') THEN
    ALTER TABLE "PollAnswer" ADD CONSTRAINT "PollAnswer_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "PollResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PollAnswer_optionId_fkey') THEN
    ALTER TABLE "PollAnswer" ADD CONSTRAINT "PollAnswer_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- 新しいテーブルは、Supabase の公開 API（匿名キー）からは読み書きできないようにする。
-- 行レベルセキュリティを有効にして、ポリシーを1つも作らない＝アプリ（テーブルの所有者として接続する Prisma）だけが使える。
-- 既存のテーブルの設定は変えない（確認の手順は docs/release/2026-12-renewal.md）。
ALTER TABLE "Poll" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PollOption" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PollResponse" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PollAnswer" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VideoAsset" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RateLimit" ENABLE ROW LEVEL SECURITY;

COMMIT;
