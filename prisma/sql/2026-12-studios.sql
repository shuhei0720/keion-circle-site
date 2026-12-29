-- いつも出すスタジオの、テーブルの追加（.claude/plans/067-studios.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても表は1つ。はじめの3店は、表が空のときだけ入る。
BEGIN;

CREATE TABLE IF NOT EXISTS "UsualStudio" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsualStudio_pkey" PRIMARY KEY ("id")
);

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "UsualStudio" ENABLE ROW LEVEL SECURITY;

INSERT INTO "UsualStudio" ("id", "createdAt")
SELECT first."id", CURRENT_TIMESTAMP + first."place" * INTERVAL '1 millisecond'
FROM (VALUES ('studiol-673', 1), ('studiol-682', 2), ('246-11', 3)) AS first("id", "place")
WHERE NOT EXISTS (SELECT 1 FROM "UsualStudio");

COMMIT;
