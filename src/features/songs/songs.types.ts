// 曲の投票の型。
import type { FormState } from '@/lib/form-state'
import type { PersonRef } from '@/features/members/members.types'

export type SongPollStatus = 'open' | 'decided'

export const VOTE_VALUES = ['best', 'good', 'fair'] as const
/** 候補への票。◎ ○ △ */
export type VoteValue = (typeof VOTE_VALUES)[number]

export type VoteCounts = Record<VoteValue, number>

/** 一覧に出す1件 */
export type SongPollSummary = {
  id: string
  title: string
  status: SongPollStatus
  /** 投票の締切（壁時計時刻。src/lib/wallclock.ts） */
  deadline: Date | null
  createdAt: Date
  candidateCount: number
  /** 1票でも入れた人の数 */
  voterCount: number
  /** 見ている人が1票でも入れたか */
  votedByViewer: boolean
  /** 決まった曲の題名 */
  chosenTitles: string[]
  event: EventRef | null
}

export type EventRef = { id: string; title: string; date: Date | null }

export type CandidatePart = {
  id: string
  /** 楽器（schedule.logic.ts の instrumentLabel で表示名にする） */
  instrument: string
  player: string
  addedBy: string | null
}

export type SongCandidate = {
  id: string
  title: string
  artist: string | null
  youtubeUrl: string | null
  lyricsUrl: string | null
  /** 曲の長さ（秒） */
  seconds: number | null
  note: string | null
  chosen: boolean
  createdBy: PersonRef | null
  votes: { user: PersonRef; value: VoteValue }[]
  parts: CandidatePart[]
}

/** 個別ページに出す内容 */
export type SongPollDetail = {
  id: string
  /** 最後に保存された時点を表す値。編集中にほかの人が更新したことに気づくために使う */
  version: string
  title: string
  description: string | null
  deadline: Date | null
  status: SongPollStatus
  event: EventRef | null
  createdBy: PersonRef | null
  createdAt: Date
  /** 出した順 */
  candidates: SongCandidate[]
}

/** 作成・編集フォームの入力 */
export type SongPollInput = { title: string; description: string | null; deadline: Date | null; eventId: string | null }

/** 候補の入力 */
export type CandidateInput = Pick<SongCandidate, 'title' | 'artist' | 'youtubeUrl' | 'lyricsUrl' | 'seconds' | 'note'>

/** 点を数えた候補 */
export type RankedCandidate = {
  candidate: SongCandidate
  counts: VoteCounts
  points: number
  /** 順位。同じ点は同じ順位。0点は null */
  rank: number | null
}

/** 候補を出す・担当に入るフォームへ返す結果。message は、できたことの知らせ */
export type SongFormState = FormState & { message?: string }

/** 出したばかりの候補 */
export type CreatedCandidate = Pick<SongCandidate, 'id' | 'title' | 'artist'>
