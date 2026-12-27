-- 曲の投票の、テーブルの追加（.claude/plans/024-song-polls.md）。
-- 追加だけなので、いまのサイトはそのまま動く。何度流しても同じ結果になる。
BEGIN;

CREATE TABLE IF NOT EXISTS "SongPoll" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "deadline" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'open',
    "eventId" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongPoll_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SongPoll_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "SongPoll_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SongCandidate" (
    "id" TEXT NOT NULL,
    "songPollId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "artist" TEXT,
    "youtubeUrl" TEXT,
    "lyricsUrl" TEXT,
    "seconds" INTEGER,
    "note" TEXT,
    "chosen" BOOLEAN NOT NULL DEFAULT false,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongCandidate_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SongCandidate_songPollId_fkey" FOREIGN KEY ("songPollId") REFERENCES "SongPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SongCandidate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SongCandidate_songPollId_idx" ON "SongCandidate"("songPollId");

CREATE TABLE IF NOT EXISTS "SongVote" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "SongVote_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SongVote_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "SongCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SongVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "SongVote_candidateId_userId_key" ON "SongVote"("candidateId", "userId");

CREATE TABLE IF NOT EXISTS "SongPart" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "instrument" TEXT NOT NULL,
    "player" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongPart_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SongPart_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "SongCandidate"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SongPart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "SongPart_candidateId_idx" ON "SongPart"("candidateId");

-- Supabase の公開 API（匿名キー）からは読み書きできないようにする（ポリシーを1つも作らない）
ALTER TABLE "SongPoll" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SongCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SongVote" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SongPart" ENABLE ROW LEVEL SECURITY;

COMMIT;
