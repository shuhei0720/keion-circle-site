// 曲の投票の純粋関数（入力の検証・持ち票・点と順位・文面づくり）。
import { parseDeadline, type DeadlineCheck } from '@/lib/deadline'
import { ValidationError } from '@/lib/errors'
import { evenWidth, oneLine } from '@/lib/text'
import { formatWallClock } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import type { AddedSong } from '@/features/schedule/schedule.types'
import {
  VOTE_VALUES,
  type CandidateInput,
  type RankedCandidate,
  type SongCandidate,
  type SongPollInput,
  type SongPollStatus,
  type VoteCounts,
  type VoteValue,
} from './songs.types'

export const SONG_POLL_STATUS_LABEL: Record<SongPollStatus, string> = { open: '投票受付中', decided: '決定' }
export const VOTE_MARK: Record<VoteValue, string> = { best: '◎', good: '○', fair: '△' }
export const VOTE_POINTS: VoteCounts = { best: 3, good: 2, fair: 1 }
/** 票を送るフォームの id。票の欄は、このフォームの外にある */
export const VOTE_FORM_ID = 'song-vote'
/** 1人の持ち票 */
export const VOTE_LIMITS: VoteCounts = { best: 2, good: 3, fair: 4 }
/** この順位までを、決めるときに最初から選んでおく */
export const TOP_RANK = 5
/** 1つの投票に出せる候補の数 */
export const MAX_CANDIDATES = 200

export function assertCandidateCount(count: number): void {
  if (count > MAX_CANDIDATES) throw new ValidationError(`候補は${MAX_CANDIDATES}曲までです`)
}

/** 持ち票の説明（◎ 3点・2票 …） */
export const VOTE_RULE = VOTE_VALUES.map((value) => `${VOTE_MARK[value]} ${VOTE_POINTS[value]}点・${VOTE_LIMITS[value]}票`).join('、')

export function toSongPollStatus(value: string | null | undefined): SongPollStatus {
  return value === 'decided' ? value : 'open'
}

export function isVoteValue(value: unknown): value is VoteValue {
  return VOTE_VALUES.some((v) => v === value)
}

export function countVotes(values: Iterable<VoteValue>): VoteCounts {
  const counts: VoteCounts = { best: 0, good: 0, fair: 0 }
  for (const value of values) counts[value]++
  return counts
}

/** 持ち票を超えているときの知らせ。超えていなければ null */
export function overLimitMessage(counts: VoteCounts): string | null {
  const over = VOTE_VALUES.filter((value) => counts[value] > VOTE_LIMITS[value])
  if (over.length === 0) return null
  return `${over.map((value) => `${VOTE_MARK[value]}は${VOTE_LIMITS[value]}票まで（いま${counts[value]}票）`).join('、')}です`
}

/** 候補ごとの点と順位。点の多い順に並べ、同じ点なら ◎ の多い順、出した順にする */
export function rankCandidates<T extends { votes: { value: VoteValue }[] }>(candidates: T[]): (Omit<RankedCandidate, 'candidate'> & { candidate: T })[] {
  const scored = candidates.map((candidate) => {
    const counts = countVotes(candidate.votes.map((vote) => vote.value))
    return { candidate, counts, points: VOTE_VALUES.reduce((sum, value) => sum + counts[value] * VOTE_POINTS[value], 0) }
  })
  return scored
    .map((item) => ({ ...item, rank: item.points > 0 ? scored.filter((other) => other.points > item.points).length + 1 : null }))
    .sort((a, b) => b.points - a.points || b.counts.best - a.counts.best)
}

/** 決まった曲を、点の多い順に並べる。個別ページ・一覧・お知らせメールで、同じ並びにする */
export function chosenByRank<T extends { chosen: boolean; votes: { value: VoteValue }[] }>(candidates: T[]): T[] {
  return rankCandidates(candidates).flatMap(({ candidate }) => (candidate.chosen ? [candidate] : []))
}

/** まだ1票も入れていない人 */
export function notVoted<T extends { id: string }>(members: T[], candidates: Pick<SongCandidate, 'votes'>[]): T[] {
  const voters = new Set(candidates.flatMap((candidate) => candidate.votes.map((vote) => vote.user.id)))
  return members.filter((member) => !voters.has(member.id))
}

/** 催促する相手の名前（まだ1票も入れていない人）。催促は、送る人がほかの人へ出すものなので、本人は入れない。本人しか残っていなければ空 */
export function votersToRemind(members: { id: string; name: string | null }[], candidates: Pick<SongCandidate, 'votes'>[], senderId: string): string[] {
  return notVoted(members, candidates)
    .filter((member) => member.id !== senderId)
    .map(displayName)
}

// ---------- 曲の長さ ----------
/**
 * 「4:30」のような長さを秒にする。空なら null、読めなければ undefined。
 * 表計算ソフトから写した「04:30:00」（4分30秒のつもり）と「0:04:30」も読む
 */
export function parseLength(value: string): number | null | undefined {
  const text = evenWidth(value).trim()
  if (!text) return null
  const match = /^0?0:(\d{2}):([0-5]\d)$/.exec(text) ?? /^(\d{1,2}):([0-5]\d)(?::00)?$/.exec(text)
  const seconds = match ? Number(match[1]) * 60 + Number(match[2]) : 0
  return seconds > 0 ? seconds : undefined
}

export function formatLength(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// ---------- 入力の検証 ----------
function httpUrl(value: unknown, label: string): string | null {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return null
  // 長さを先に見る（長いまま URL として読ませると、時間がかかる文字がある）。「https://youtube.com@別のサイト」のように、行き先を見間違える URL も断る
  if (text.length > 1000 || !/^https?:\/\/[^\s]+$/i.test(text) || !URL.canParse(text) || new URL(text).username) throw new ValidationError(`${label}の URL が正しくありません`)
  return text
}

function shortText(value: unknown, label: string, max: number): string | null {
  const text = oneLine(value)
  if (text.length > max) throw new ValidationError(`${label}は${max}文字以内で入力してください`)
  return text || null
}

/** @param check 渡すと、過ぎた締切を断る（直すときに、変えていない締切は通す）。保存するときは必ず渡す */
export function parseSongPollInput(raw: { title: unknown; description: unknown; deadline: unknown; eventId: unknown }, check?: DeadlineCheck): SongPollInput {
  const title = shortText(raw.title, '題名', 100)
  if (!title) throw new ValidationError('題名を入力してください')
  const description = typeof raw.description === 'string' ? raw.description.trim() : ''
  if (description.length > 2000) throw new ValidationError('説明は2000文字以内で入力してください')
  const deadline = parseDeadline(raw.deadline, '締切', check)
  return { title, description: description || null, deadline, eventId: typeof raw.eventId === 'string' && raw.eventId ? raw.eventId : null }
}

export function parseCandidateInput(raw: { title: unknown; artist: unknown; youtubeUrl: unknown; lyricsUrl: unknown; length: unknown; note: unknown }): CandidateInput {
  const title = shortText(raw.title, '曲名', 100)
  if (!title) throw new ValidationError('曲名を入力してください')
  const seconds = parseLength(typeof raw.length === 'string' ? raw.length : '')
  if (seconds === undefined) throw new ValidationError('曲の長さは 4:30 の形で入力してください')
  return {
    title,
    artist: shortText(raw.artist, 'アーティスト', 100),
    youtubeUrl: httpUrl(raw.youtubeUrl, '動画'),
    lyricsUrl: httpUrl(raw.lyricsUrl, '歌詞'),
    seconds,
    note: shortText(raw.note, 'ひとこと', 200),
  }
}

type SongName = Pick<CandidateInput, 'title' | 'artist'>

const plain = (value: string | null) => evenWidth(value ?? '').toLowerCase().replace(/[\s'’"“”・.,!！?？~〜-]/g, '')
// 記号だけの題名は、そのまま比べる
const songKey = ({ title, artist }: SongName) => ({ title: plain(title) || title, artist: plain(artist) })
const isSameKey = (a: ReturnType<typeof songKey>, b: ReturnType<typeof songKey>) => a.title === b.title && (!a.artist || !b.artist || a.artist === b.artist)

/** 同じ曲か。題名が同じで、アーティストも同じか、どちらかが空のとき */
export function isSameSong(a: SongName, b: SongName): boolean {
  return isSameKey(songKey(a), songKey(b))
}

/** もう出ている曲を除く。貼り付けた中での重なりも除く */
export function withoutKnownSongs(songs: CandidateInput[], known: SongName[]): CandidateInput[] {
  const keys = known.map(songKey)
  return songs.filter((song) => {
    const key = songKey(song)
    if (keys.some((other) => isSameKey(key, other))) return false
    keys.push(key)
    return true
  })
}

const voteAt = (votes: Record<string, unknown>, id: string) => (Object.hasOwn(votes, id) ? votes[id] : undefined)

/**
 * 投票を、いまの票に重ねる。変えた候補だけを送られた値にし、ほかの票は残す（別の画面で入れた票や、あとから増えた候補の票）。
 * 'none' は票を取り消す。消えた候補への票は、捨てる
 * @param seen 画面を開いたときの票。これと同じ値は、変えていないとみなす
 */
export function mergeVotes(current: Record<string, VoteValue>, sent: Record<string, unknown>, candidateIds: string[], seen: Record<string, unknown> = {}): Record<string, VoteValue> {
  const votes: Record<string, VoteValue> = {}
  let elsewhere = false
  for (const id of candidateIds) {
    const [before, now] = [voteAt(seen, id), voteAt(current, id)]
    if (Object.keys(seen).length > 0 && (now ?? 'none') !== (before ?? 'none')) elsewhere = true
    const next = voteAt(sent, id)
    const value = next === undefined || next === before ? now : next
    if (isVoteValue(value)) votes[id] = value
    else if (value !== undefined && value !== 'none') throw new ValidationError('票の値が正しくありません')
  }
  const over = overLimitMessage(countVotes(Object.values(votes)))
  // 画面に出ていない票があると、数が合わずに直せない
  if (over) throw new ValidationError(elsewhere ? `${over}。別の画面で入れた票があります。ページを読み込み直してください` : `${over}。減らして保存してください`)
  return votes
}

export const songLabel = (song: Pick<CandidateInput, 'title' | 'artist'>): string => (song.artist ? `${song.title}（${song.artist}）` : song.title)

/**
 * まとめて貼ったあとの知らせ
 * @param added 足した曲の数
 * @param skipped もう出ていたので、足さなかった曲の数
 */
export function pasteResultText(added: number, skipped: number): string {
  if (added === 0) return skipped > 0 ? `足した曲はありません。${skipped}曲は、もう出ています。` : '足した曲はありません。'
  return `${added}曲を足しました。${skipped > 0 ? `${skipped}曲は、もう出ているのでとばしました。` : ''}`
}

/** 決まった候補を、ライブの課題曲の形にする */
export function toEventSong(candidate: SongCandidate): AddedSong {
  return {
    bareTitle: candidate.title,
    title: songLabel(candidate),
    sheetUrl: '',
    youtubeUrl: candidate.youtubeUrl ?? '',
    parts: candidate.parts.map(({ instrument, player }) => ({ instrument, player })),
  }
}

/** 投票のお願いの文面 */
export function buildSongPollText(poll: { title: string; deadline: Date | null }, url: string): string {
  return [`【曲の投票】${poll.title}`, url, '候補を出して、投票をお願いします。', ...(poll.deadline ? [`締切: ${formatWallClock(poll.deadline, 'shortDate')}`] : [])].join('\n')
}

/** まだ投票していない人への、催促の文面 */
export function buildSongReminderText(poll: { title: string; deadline: Date | null }, names: string[], url: string): string {
  return [
    `【曲の投票】${poll.title}`,
    '',
    'まだの方は投票をお願いします。',
    names.map((name) => `${name}さん`).join('、'),
    ...(poll.deadline ? ['', `締切: ${formatWallClock(poll.deadline, 'shortDate')}`] : []),
    '',
    url,
  ].join('\n')
}
