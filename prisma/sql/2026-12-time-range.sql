-- 日程調整の候補と予定に、終わりの日時と、懇親会のありなしを足す（プラン 065）。
-- 列を足すだけで、いまある中身は変えない。何度流しても結果は同じ。
-- 適用の手順と確認クエリは docs/release/2026-12-time-range.md。
BEGIN;

ALTER TABLE "PollOption" ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3);
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3);
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3);

ALTER TABLE "Poll" ADD COLUMN IF NOT EXISTS "afterParty" BOOLEAN;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS "afterParty" BOOLEAN;
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "afterParty" BOOLEAN;

COMMIT;
