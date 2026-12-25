-- リニューアル（2026年12月）で追加するテーブルと列。
--
-- ・追加のみ（テーブル・列・索引・外部キー）。既存の行・列・テーブルは変更しない（既存の行には既定値が入る）
-- ・何度実行しても同じ結果になる
-- ・適用後も、適用前のアプリはそのまま動く
-- ・手順と確認方法は docs/release/2026-12-renewal.md
--
-- 生成元: prisma migrate diff（本番の実際の定義 → 変更後の schema.prisma）。IF NOT EXISTS を足して再実行できる形にしている。
-- 本番の実際の定義は、2026-12-25 に Supabase から読み取って確かめた（変更前の schema.prisma とは一致していなかった）。
-- 差分のうち、動作に関わらないもの（余分な索引・既定値・使っていない列とテーブル）は、そのまま残す。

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

-- 本番に欠けていた制約（変更前の schema.prisma にも書いてあるが、本番のデータベースには無かったもの）。
-- 新しいコードは、これらがある前提で動く（出欠の上書き保存、予定を消したときの出欠・コメントの連動削除）。
-- 重複する行や、行き先の無い行があると、ここで失敗して全体が取り消される（先に確かめる手順は docs/release/2026-12-renewal.md）。

-- 同じ人の出欠は、1つの予定につき1行だけ
CREATE UNIQUE INDEX IF NOT EXISTS "ActivityParticipant_activityScheduleId_userId_key" ON "ActivityParticipant"("activityScheduleId", "userId");
CREATE UNIQUE INDEX IF NOT EXISTS "EventParticipant_eventId_userId_key" ON "EventParticipant"("eventId", "userId");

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

  -- 本番に欠けていた外部キー
  -- 予定・イベントを消したら、その出欠とコメントも消える
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivityParticipant_activityScheduleId_fkey') THEN
    ALTER TABLE "ActivityParticipant" ADD CONSTRAINT "ActivityParticipant_activityScheduleId_fkey" FOREIGN KEY ("activityScheduleId") REFERENCES "ActivitySchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Comment_activityScheduleId_fkey') THEN
    ALTER TABLE "Comment" ADD CONSTRAINT "Comment_activityScheduleId_fkey" FOREIGN KEY ("activityScheduleId") REFERENCES "ActivitySchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Comment_eventId_fkey') THEN
    ALTER TABLE "Comment" ADD CONSTRAINT "Comment_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  -- イベントを消しても、その報告は残す（報告元だけを空にする）
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Post_eventId_fkey') THEN
    ALTER TABLE "Post" ADD CONSTRAINT "Post_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  -- 作った人が退会しても、予定・イベントは残す（作成者だけを空にする）
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ActivitySchedule_userId_fkey') THEN
    ALTER TABLE "ActivitySchedule" ADD CONSTRAINT "ActivitySchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Event_userId_fkey') THEN
    ALTER TABLE "Event" ADD CONSTRAINT "Event_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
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
