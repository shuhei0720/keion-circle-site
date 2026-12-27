-- 予定の準備と担当の、テーブルの追加（.claude/plans/034-schedule-tasks.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

CREATE TABLE IF NOT EXISTS "ScheduleTask" (
    "id" TEXT NOT NULL,
    "activityScheduleId" TEXT,
    "eventId" TEXT,
    "title" TEXT NOT NULL,
    "userId" TEXT,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleTask_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ScheduleTask_activityScheduleId_fkey" FOREIGN KEY ("activityScheduleId") REFERENCES "ActivitySchedule"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScheduleTask_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ScheduleTask_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ScheduleTask_activityScheduleId_title_key" ON "ScheduleTask"("activityScheduleId", "title");
CREATE UNIQUE INDEX IF NOT EXISTS "ScheduleTask_eventId_title_key" ON "ScheduleTask"("eventId", "title");

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "ScheduleTask" ENABLE ROW LEVEL SECURITY;

COMMIT;
