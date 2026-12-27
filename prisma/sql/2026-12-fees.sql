-- 集金の表の、テーブルの追加（.claude/plans/027-fees.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

CREATE TABLE IF NOT EXISTS "FeeSheet" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "note" TEXT,
    "deadline" TIMESTAMP(3),
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeSheet_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeeSheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "FeeEntry" (
    "id" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "settledAt" TIMESTAMP(3),
    "settledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeeEntry_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "FeeSheet"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FeeEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "FeeEntry_settledById_fkey" FOREIGN KEY ("settledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "FeeEntry_sheetId_userId_key" ON "FeeEntry"("sheetId", "userId");

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "FeeSheet" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FeeEntry" ENABLE ROW LEVEL SECURITY;

COMMIT;
