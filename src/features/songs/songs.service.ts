// 曲の投票に関するユースケース（手順と認可）。
import { assertAdmin, assertOwnerOrAdmin } from '@/lib/authorize'
import { NotFoundError, OutdatedScreenError, UpdatedSinceOpenedError, ValidationError } from '@/lib/errors'
import { sendNotice } from '@/lib/notifications'
import { isAdminRole } from '@/lib/roles'
import type { Actor } from '@/lib/session'
import { oneLine } from '@/lib/text'
import { formatWallClock } from '@/lib/wallclock'
import { listNotificationRecipients } from '@/features/members/members.service'
import { addSongsToEvent, listUpcomingEvents } from '@/features/schedule/event-songs.service'
import { schedulePath, songInstrument } from '@/features/schedule/schedule.logic'
import { parseSongLines } from './song-lines.logic'
import { assertCandidateCount, chosenByRank, isSameSong, mergeVotes, parseCandidateInput, parseSongPollInput, songLabel, toEventSong, withoutKnownSongs } from './songs.logic'
import {
  createCandidates,
  createPart,
  createSongPoll,
  deleteCandidate,
  deletePart,
  deleteSongPoll,
  findSongPollDetail,
  findSongPolls,
  renameParts,
  replaceVotes,
  setSongPollStatus,
  updateCandidate,
  updateSongPoll,
  withLockedSongPoll,
} from './songs.repository'
import type { CandidateInput, CreatedCandidate, SongCandidate, SongPollDetail, SongPollInput, SongPollSummary } from './songs.types'

type RawSongPoll = Parameters<typeof parseSongPollInput>[0]
type RawCandidate = Parameters<typeof parseCandidateInput>[0]

const CLOSED = 'この投票は終わりました'
const MISSING_SONG = 'この候補は消されました。ページを読み込み直してください'

export function listSongPolls(viewer: Actor): Promise<SongPollSummary[]> {
  return findSongPolls(viewer.id)
}

function present(poll: SongPollDetail | null): SongPollDetail {
  if (!poll) throw new NotFoundError('曲の投票が見つかりませんでした')
  return poll
}

export async function getSongPoll(_viewer: Actor, id: string): Promise<SongPollDetail> {
  return present(await findSongPollDetail(id))
}

/** 受付中の投票を押さえて、処理する */
function changeOpenPoll<T>(id: string, run: (tx: Parameters<Parameters<typeof withLockedSongPoll>[1]>[0], poll: SongPollDetail) => Promise<T>): Promise<T> {
  return withLockedSongPoll(id, (tx, found) => {
    const poll = present(found)
    if (poll.status !== 'open') throw new ValidationError(CLOSED)
    return run(tx, poll)
  })
}

function candidateOf(poll: SongPollDetail, candidateId: string): SongCandidate {
  const candidate = poll.candidates.find((c) => c.id === candidateId)
  if (!candidate) throw new NotFoundError(MISSING_SONG)
  return candidate
}

/** 入れる先のライブが、これからのもの（か、前から選んであったもの）かを確かめる */
async function assertEvent(eventId: string | null, current: string | null, now: Date): Promise<void> {
  if (!eventId || eventId === current) return
  if (!(await listUpcomingEvents(now)).some((event) => event.id === eventId)) throw new ValidationError('ライブを選び直してください')
}

// ---------- 投票を作る・決める（管理者） ----------

/** 引き継ぐ相手: 決まった投票のうち、いちばんあとに作ったものの、選ばれなかった候補 */
export async function getCarryOver(actor: Actor): Promise<{ title: string; candidates: SongCandidate[] } | null> {
  const last = (await findSongPolls(actor.id)).find((poll) => poll.status === 'decided')
  const detail = last && (await findSongPollDetail(last.id))
  const candidates = detail?.candidates.filter((candidate) => !candidate.chosen) ?? []
  return detail && candidates.length > 0 ? { title: detail.title, candidates } : null
}

/**
 * @param first 最初から入れておく候補。carryOver は、前回選ばれなかった候補を引き継ぐ（票と担当は引き継がない）。songs は、parseCandidateInput で確かめた曲
 */
export async function createSongPollAsAdmin(actor: Actor, raw: RawSongPoll, first: { carryOver: boolean; songs?: CandidateInput[] }, now: Date): Promise<string> {
  assertAdmin(actor)
  const input = parseSongPollInput(raw, { now, current: null })
  await assertEvent(input.eventId, null, now)
  const carried = first.carryOver ? ((await getCarryOver(actor))?.candidates ?? []) : []
  const candidates = [
    ...carried.map(({ title, artist, youtubeUrl, lyricsUrl, seconds, note, createdBy }) => ({ title, artist, youtubeUrl, lyricsUrl, seconds, note, userId: createdBy?.id ?? null })),
    ...withoutKnownSongs(first.songs ?? [], carried).map((song) => ({ ...song, userId: actor.id })),
  ]
  assertCandidateCount(candidates.length)
  return createSongPoll(input, actor.id, candidates)
}

/** @param baseVersion 編集画面を開いたときの version。その後にほかの人が更新していたら、保存しない */
export async function updateSongPollAsAdmin(actor: Actor, id: string, raw: RawSongPoll, baseVersion: string, now: Date): Promise<SongPollInput> {
  assertAdmin(actor)
  const poll = await getSongPoll(actor, id)
  if (poll.status !== 'open') throw new ValidationError(CLOSED)
  const input = parseSongPollInput(raw, { now, current: poll.deadline })
  await assertEvent(input.eventId, poll.event?.id ?? null, now)
  if (poll.version !== baseVersion || !(await updateSongPoll(id, input, new Date(poll.version)))) throw new UpdatedSinceOpenedError('曲の投票')
  return input
}

export async function deleteSongPollAsAdmin(actor: Actor, id: string): Promise<void> {
  assertAdmin(actor)
  await getSongPoll(actor, id)
  await deleteSongPoll(id)
}

/**
 * 演奏する曲を決める。ライブを選んであれば、その課題曲に足す（動画と担当も移す）。
 * 「決定」への切り替えと課題曲の追加は、1つのトランザクションで行う（片方だけ済むことがない）。
 */
export async function decideSongPoll(actor: Actor, id: string, raw: { candidateIds: string[]; eventId: string }, now: Date): Promise<{ eventId: string | null }> {
  assertAdmin(actor)
  const eventId = raw.eventId || null
  // 接続は1本なので、トランザクションの外で調べておく
  await assertEvent(eventId, (await getSongPoll(actor, id)).event?.id ?? null, now)
  return changeOpenPoll(id, async (tx, poll) => {
    const chosen = [...new Set(raw.candidateIds)].map((candidateId) => candidateOf(poll, candidateId))
    if (chosen.length === 0) throw new ValidationError('曲を選んでください')
    if (eventId) await addSongsToEvent(actor, tx, eventId, chosen.map(toEventSong))
    await setSongPollStatus(tx, id, 'decided', eventId, chosen.map((candidate) => candidate.id))
    return { eventId }
  })
}

/** 受付を再開する。ライブに入れた課題曲は、そのまま残る */
export async function reopenSongPoll(actor: Actor, id: string): Promise<void> {
  assertAdmin(actor)
  return withLockedSongPoll(id, async (tx, found) => {
    const poll = present(found)
    if (poll.status !== 'decided') throw new ValidationError('決定した投票だけ再開できます')
    await setSongPollStatus(tx, id, 'open', poll.event?.id ?? null, [])
  })
}

// ---------- 候補（メンバー） ----------

export async function addCandidate(actor: Actor, pollId: string, raw: RawCandidate): Promise<CandidateInput> {
  const input = parseCandidateInput(raw)
  await changeOpenPoll(pollId, async (tx, poll) => {
    if (poll.candidates.some((candidate) => isSameSong(candidate, input))) throw new OutdatedScreenError(`「${songLabel(input)}」はもう候補にあります`)
    assertCandidateCount(poll.candidates.length + 1)
    await createCandidates(tx, pollId, [input], actor.id)
  })
  return input
}

/** 貼り付けた文字から、まとめて出す。もう候補にある曲はとばす */
export async function addCandidatesFromText(actor: Actor, pollId: string, text: string): Promise<{ added: number; skipped: number }> {
  if (text.length > 50_000) throw new ValidationError('文字が多すぎます。分けて貼ってください')
  const songs = parseSongLines(text)
  if (songs.length === 0) throw new ValidationError('曲名が見つかりません。1行に1曲ずつ貼ってください')
  return addCandidates(actor, pollId, songs)
}

/** @returns created は、足した候補 */
export function addCandidates(actor: Actor, pollId: string, songs: CandidateInput[]): Promise<{ added: number; skipped: number; created: CreatedCandidate[] }> {
  return changeOpenPoll(pollId, async (tx, poll) => {
    const fresh = withoutKnownSongs(songs, poll.candidates)
    assertCandidateCount(poll.candidates.length + fresh.length)
    const created = fresh.length > 0 ? await createCandidates(tx, pollId, fresh, actor.id) : []
    return { added: fresh.length, skipped: songs.length - fresh.length, created }
  })
}

export async function updateCandidateAsOwner(actor: Actor, pollId: string, candidateId: string, raw: RawCandidate): Promise<void> {
  const input = parseCandidateInput(raw)
  return changeOpenPoll(pollId, async (tx, poll) => {
    const candidate = candidateOf(poll, candidateId)
    assertOwnerOrAdmin(actor, candidate.createdBy?.id ?? null)
    // ほかの人の票や担当が付いたまま、別の曲に入れ替えられるのを防ぐ
    const joined = candidate.votes.some((vote) => vote.user.id !== actor.id) || candidate.parts.some((part) => part.addedBy !== actor.id)
    if (joined && !isAdminRole(actor.role) && !isSameSong(candidate, input)) throw new ValidationError('ほかの人の票か担当が入っています。曲名とアーティストの変更は、管理者に頼んでください')
    if (poll.candidates.some((other) => other.id !== candidateId && isSameSong(other, input))) throw new ValidationError(`「${songLabel(input)}」はもう候補にあります`)
    await updateCandidate(tx, candidateId, input)
  })
}

export function deleteCandidateAsOwner(actor: Actor, pollId: string, candidateId: string): Promise<void> {
  return changeOpenPoll(pollId, async (tx, poll) => {
    assertOwnerOrAdmin(actor, candidateOf(poll, candidateId).createdBy?.id ?? null)
    await deleteCandidate(tx, candidateId)
  })
}

/**
 * 自分の票を入れる（入れ直せる）。
 * @param sent 候補の ID → best / good / fair / none。入っていない候補の票は、いまのまま残す
 * @param seen 画面を開いたときの、自分の票。変えた候補だけを保存するため（別の画面で入れた票を消さない）
 */
export function voteSongs(actor: Actor, pollId: string, sent: Record<string, unknown>, seen: Record<string, unknown> = {}): Promise<void> {
  return changeOpenPoll(pollId, async (tx, poll) => {
    const current = Object.fromEntries(poll.candidates.flatMap((c) => c.votes.filter((vote) => vote.user.id === actor.id).map((vote) => [c.id, vote.value])))
    await replaceVotes(tx, pollId, actor.id, mergeVotes(current, sent, poll.candidates.map((candidate) => candidate.id), seen))
  })
}

/** 担当に入る。名前は、サイトに登録していない人のものでもよい */
export async function addSongPart(actor: Actor, pollId: string, candidateId: string, raw: { instrument: unknown; player: unknown }): Promise<void> {
  const instrument = songInstrument(raw.instrument)
  const player = oneLine(raw.player)
  if (!player) throw new ValidationError('名前を入力してください')
  if (player.length > 40) throw new ValidationError('名前は40文字以内で入力してください')
  return changeOpenPoll(pollId, async (tx, poll) => {
    const { parts } = candidateOf(poll, candidateId)
    if (parts.some((part) => part.instrument === instrument && part.player === player)) throw new OutdatedScreenError('もう担当に入っています')
    if (parts.length >= 30) throw new ValidationError('担当は1曲に30人までです')
    await createPart(tx, { candidateId, instrument, player, userId: actor.id })
  })
}

export function removeSongPart(actor: Actor, pollId: string, partId: string): Promise<void> {
  return changeOpenPoll(pollId, async (tx, poll) => {
    const part = poll.candidates.flatMap((candidate) => candidate.parts).find((p) => p.id === partId)
    if (!part) throw new NotFoundError('この担当は外れています')
    assertOwnerOrAdmin(actor, part.addedBy)
    await deletePart(tx, partId)
  })
}

/**
 * 名前を変えた本人が、曲の投票に自分で入れた担当を、新しい名前にする。ほかの人が入れた担当は変えない。
 * 決まった投票も変える（前の名前が残ると、受付を再開して決め直したときに、前の名前の担当がライブに増える）
 * @returns 変えた担当の数
 */
export function renameOwnSongParts(actor: Actor, tx: Parameters<typeof renameParts>[0], from: string, to: string): Promise<number> {
  return renameParts(tx, actor.id, from, to)
}

// ---------- お知らせメール ----------

/** 新しい投票のお知らせ。作った本人には送らない */
export async function notifySongPollCreated(actorId: string, pollId: string): Promise<void> {
  const poll = await findSongPollDetail(pollId)
  if (!poll || poll.status !== 'open') return
  await sendNotice(await listNotificationRecipients(actorId), {
    subject: `【BOLD軽音】「${poll.title}」の候補と投票のお願い`,
    lines: ['演奏する曲を投票で決めます。候補を出して、投票をお願いします。', [poll.title, ...(poll.deadline ? [`締切: ${formatWallClock(poll.deadline, 'shortDate')}`] : [])].join('\n')],
    linkLabel: '候補を出す・投票する',
    path: `/songs/${poll.id}`,
  })
}

/** 曲が決まったお知らせ。決めた本人には送らない */
export async function notifySongPollDecided(actorId: string, pollId: string): Promise<void> {
  const poll = await findSongPollDetail(pollId)
  if (!poll || poll.status !== 'decided') return
  await sendNotice(await listNotificationRecipients(actorId), {
    subject: `【BOLD軽音】「${poll.title}」の曲が決まりました`,
    lines: [`${poll.event ? `「${poll.event.title}」で` : ''}演奏する曲が決まりました。`, chosenByRank(poll.candidates).map((c) => `・${songLabel(c)}`).join('\n')],
    linkLabel: poll.event ? 'ライブを見る' : '投票の結果を見る',
    path: poll.event ? schedulePath('event', poll.event.id) : `/songs/${poll.id}`,
  })
}
