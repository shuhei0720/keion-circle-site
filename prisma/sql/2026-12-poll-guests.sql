-- 日程調整に、サイトへ登録していない人が答えるための、列とテーブルの追加（.claude/plans/036-poll-without-login.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

-- 回答用のリンクの鍵。既定値は行ごとに計算されるので、いまある日程調整にも、それぞれ別の鍵が入る
ALTER TABLE "Poll" ADD COLUMN IF NOT EXISTS "shareKey" TEXT NOT NULL DEFAULT replace((gen_random_uuid())::text, '-'::text, ''::text);
CREATE UNIQUE INDEX IF NOT EXISTS "Poll_shareKey_key" ON "Poll"("shareKey");

CREATE TABLE IF NOT EXISTS "PollGuest" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PollGuest_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PollGuest_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "Poll"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PollGuestAnswer" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "PollGuestAnswer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PollGuestAnswer_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "PollGuest"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PollGuestAnswer_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PollGuest_pollId_name_key" ON "PollGuest"("pollId", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "PollGuestAnswer_guestId_optionId_key" ON "PollGuestAnswer"("guestId", "optionId");

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "PollGuest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PollGuestAnswer" ENABLE ROW LEVEL SECURITY;

COMMIT;
