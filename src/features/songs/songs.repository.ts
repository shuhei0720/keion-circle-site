// 曲の投票のデータベースの読み書き。
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { PERSON_SELECT } from '@/features/members/members.types'
import { chosenByRank, isVoteValue, songLabel, toSongPollStatus } from './songs.logic'
import type { CandidateInput, CreatedCandidate, SongPollDetail, SongPollInput, SongPollSummary, VoteValue } from './songs.types'

/** トランザクションの中でも外でも使えるようにする */
type SongTx = Prisma.TransactionClient

const EVENT_SELECT = { id: true, title: true, date: true } as const

export async function findSongPolls(viewerId: string, limit = 100): Promise<SongPollSummary[]> {
  const rows = await prisma.songPoll.findMany({
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      title: true,
      status: true,
      deadline: true,
      createdAt: true,
      event: { select: EVENT_SELECT },
      candidates: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { title: true, artist: true, chosen: true, votes: { select: { userId: true, value: true } } } },
    },
  })
  return rows.map(({ candidates, ...row }) => {
    const voters = new Set(candidates.flatMap((candidate) => candidate.votes.map((vote) => vote.userId)))
    return {
      ...row,
      status: toSongPollStatus(row.status),
      candidateCount: candidates.length,
      voterCount: voters.size,
      votedByViewer: voters.has(viewerId),
      // 個別ページの「N曲に決定」と同じ、点の多い順
      chosenTitles: chosenByRank(candidates.map((candidate) => ({ ...candidate, votes: candidate.votes.flatMap(({ value }) => (isVoteValue(value) ? [{ value }] : [])) }))).map(songLabel),
    }
  })
}

/** 締切が期間内の、受付中の曲の投票と、投票した人（before は含まない） */
export async function findOpenSongPollVoters({ from, before }: { from: Date; before: Date }) {
  const rows = await prisma.songPoll.findMany({
    where: { status: 'open', deadline: { gte: from, lt: before } },
    orderBy: { deadline: 'asc' },
    select: { id: true, title: true, deadline: true, createdAt: true, event: { select: { date: true } }, candidates: { select: { votes: { select: { userId: true } } } } },
  })
  return rows.map(({ event, candidates, ...row }) => ({
    ...row,
    deadline: row.deadline!,
    eventDate: event?.date ?? null,
    candidateCount: candidates.length,
    voterIds: new Set(candidates.flatMap((candidate) => candidate.votes.map((vote) => vote.userId))),
  }))
}

const DETAIL_SELECT = {
  id: true,
  title: true,
  description: true,
  deadline: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  event: { select: EVENT_SELECT },
  user: { select: PERSON_SELECT },
  candidates: {
    // まとめて足した曲は、出した時刻が同じになる。id も使って、並びを毎回同じにする
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      title: true,
      artist: true,
      youtubeUrl: true,
      lyricsUrl: true,
      seconds: true,
      note: true,
      chosen: true,
      user: { select: PERSON_SELECT },
      votes: { select: { value: true, user: { select: PERSON_SELECT } }, orderBy: { user: { createdAt: 'asc' } } },
      parts: { select: { id: true, instrument: true, player: true, userId: true }, orderBy: { createdAt: 'asc' } },
    },
  },
} satisfies Prisma.SongPollSelect

export async function findSongPollDetail(id: string, tx: SongTx = prisma): Promise<SongPollDetail | null> {
  const row = await tx.songPoll.findUnique({ where: { id }, select: DETAIL_SELECT })
  if (!row) return null
  const { updatedAt, user, candidates, ...poll } = row
  return {
    ...poll,
    status: toSongPollStatus(row.status),
    version: updatedAt.toISOString(),
    createdBy: user,
    candidates: candidates.map(({ user: createdBy, votes, parts, ...candidate }) => ({
      ...candidate,
      createdBy,
      votes: votes.flatMap(({ user: voter, value }) => (isVoteValue(value) ? [{ user: voter, value }] : [])),
      parts: parts.map(({ userId, ...part }) => ({ ...part, addedBy: userId })),
    })),
  }
}

export async function createSongPoll(input: SongPollInput, userId: string, candidates: (CandidateInput & { userId: string | null })[]): Promise<string> {
  const start = Date.now()
  const { id } = await prisma.songPoll.create({
    data: { ...input, userId, candidates: { create: candidates.map((song, i) => ({ ...song, createdAt: new Date(start + i) })) } },
    select: { id: true },
  })
  return id
}

/** expectedUpdatedAt のあとに更新されていたら、何も変えずに false を返す */
export async function updateSongPoll(id: string, input: SongPollInput, expectedUpdatedAt: Date): Promise<boolean> {
  const { count } = await prisma.songPoll.updateMany({ where: { id, updatedAt: expectedUpdatedAt }, data: input })
  return count > 0
}

export async function deleteSongPoll(id: string): Promise<void> {
  await prisma.songPoll.deleteMany({ where: { id } })
}

/**
 * 曲の投票の行を押さえてから、中身を読んで処理する。
 * 候補を出す・投票する・決めるが同時に来たときに、1つずつ順番に行うため（持ち票の数え間違いと、決めたあとの投票を防ぐ）。
 */
export function withLockedSongPoll<T>(id: string, run: (tx: SongTx, poll: SongPollDetail | null) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "SongPoll" WHERE "id" = ${id} FOR UPDATE`
    return run(tx, await findSongPollDetail(id, tx))
  })
}

export async function setSongPollStatus(tx: SongTx, id: string, status: 'open' | 'decided', eventId: string | null, chosenIds: string[]): Promise<void> {
  await tx.songPoll.update({ where: { id }, data: { status, eventId } })
  await tx.songCandidate.updateMany({ where: { songPollId: id }, data: { chosen: false } })
  await tx.songCandidate.updateMany({ where: { songPollId: id, id: { in: chosenIds } }, data: { chosen: true } })
}

export async function createCandidates(tx: SongTx, songPollId: string, songs: CandidateInput[], userId: string): Promise<CreatedCandidate[]> {
  // 出した順に並ぶように、1ミリ秒ずつずらす
  const start = Date.now()
  return tx.songCandidate.createManyAndReturn({ data: songs.map((song, i) => ({ ...song, songPollId, userId, createdAt: new Date(start + i) })), select: { id: true, title: true, artist: true } })
}

export async function updateCandidate(tx: SongTx, id: string, input: CandidateInput): Promise<void> {
  await tx.songCandidate.update({ where: { id }, data: input })
}

export async function deleteCandidate(tx: SongTx, id: string): Promise<void> {
  await tx.songCandidate.delete({ where: { id } })
}

/** その人の票を、まるごと置き換える */
export async function replaceVotes(tx: SongTx, songPollId: string, userId: string, votes: Record<string, VoteValue>): Promise<void> {
  await tx.songVote.deleteMany({ where: { userId, candidate: { songPollId } } })
  await tx.songVote.createMany({ data: Object.entries(votes).map(([candidateId, value]) => ({ candidateId, userId, value })) })
}

export async function createPart(tx: SongTx, part: { candidateId: string; instrument: string; player: string; userId: string }): Promise<void> {
  await tx.songPart.create({ data: part })
}

/** この人が曲の投票に入れた担当の名前を変える */
export async function renameParts(tx: SongTx, userId: string, from: string, to: string): Promise<number> {
  return (await tx.songPart.updateMany({ where: { userId, player: from }, data: { player: to } })).count
}

export async function deletePart(tx: SongTx, id: string): Promise<void> {
  await tx.songPart.delete({ where: { id } })
}
