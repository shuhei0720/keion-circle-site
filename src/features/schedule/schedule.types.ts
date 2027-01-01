// 予定（練習とライブ）の型。2つのテーブルを、画面では1つの「予定」として扱う。
import type { FormState } from '@/lib/form-state'
import type { PersonRef } from '@/features/members/members.types'

export type ScheduleKind = 'activity' | 'event'

export const ATTENDANCE_STATUSES = ['yes', 'maybe', 'no'] as const
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]

export type SongPart = {
  instrument: string
  player: string
  /** 空いている担当に入った人にだけ付く。外れたら、消さずに空きへ戻す */
  slot?: true
}
export type Song = { title: string; sheetUrl: string; youtubeUrl: string; parts: SongPart[] }

/** 課題曲に足す曲。bareTitle は、アーティストを付ける前の題名 */
export type AddedSong = Song & { bareTitle: string }

/** 課題曲の1曲の指し方（課題曲には ID が無い）。何番目かと、そのときの題名 */
export type SongRef = { index: number; title: string }

export type EventWithSongs = { id: string; title: string; date: Date; songs: Song[] }

/** 演奏した曲。同じ曲を何回か演奏していたら、times に新しい順に並ぶ */
export type PlayedSong = {
  title: string
  youtubeUrl: string
  times: { event: Omit<EventWithSongs, 'songs'>; parts: SongPart[] }[]
}

/** ある人が担当した曲（ライブごと） */
export type OwnSongs = { event: Omit<EventWithSongs, 'songs'>; songs: { title: string; instruments: string[] }[] }

export type AttendanceCounts = Record<AttendanceStatus, number>

/** 一覧に出す1件 */
export type ScheduleSummary = {
  kind: ScheduleKind
  id: string
  title: string
  /** 開催日時（壁時計時刻。src/lib/wallclock.ts） */
  date: Date | null
  /** 終わりの日時（同上）。決まっていなければ null */
  endsAt: Date | null
  location: string | null
  locationUrl: string | null
  counts: AttendanceCounts
  /** 見ている人の出欠。未回答・未ログインは null */
  myStatus: AttendanceStatus | null
  /** 見ている人の出欠が、はじめて入った日時（本来の時刻。日程調整の確定で入ったものも含む）。答えを変えても動かない */
  myAnsweredAt: Date | null
  commentCount: number
  /** この予定の活動報告（公開済み）。無ければ null */
  reportPostId: string | null
  /** 書きかけの報告。無ければ null */
  draftPostId: string | null
}

export type Attendee = { user: PersonRef; status: AttendanceStatus }

/** 前に使った場所。url は、手で入れた地図の URL（無ければ空文字） */
export type PastPlace = { name: string; url: string }

/** ほかの人の出欠を入れた結果。message は「だれを、どうしたか」 */
export type ProxyAttendanceState = FormState & { message?: string }

/** 課題曲の担当に入った結果。message は「どの曲の、何に入ったか」 */
export type JoinSongState = FormState & {
  message?: string
  /** 入った担当（ownPartKey の値） */
  joined?: string
}

export type ScheduleComment = {
  id: string
  content: string
  createdAt: Date
  user: PersonRef
}

/** 個別ページに出す内容 */
export type ScheduleDetail = ScheduleSummary & {
  /** 最後に保存された時点を表す値。編集中にほかの人が更新したことに気づくために使う */
  version: string
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  content: string | null
  songs: Song[]
  attendees: Attendee[]
  comments: ScheduleComment[]
  createdBy: PersonRef | null
}

/** 作成・編集フォームの入力 */
export type ScheduleInput = {
  kind: ScheduleKind
  title: string
  date: Date
  endsAt: Date | null
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  location: string | null
  locationUrl: string | null
  content: string | null
  songs: Song[]
}

/** 予定に書いてあることば（活動報告を探すときに使う） */
export type ScheduleWords = { title: string; location: string | null; songs: string[] }

/** 予定の、いまの題名・日時・場所・懇親会（日程調整のページに、決まった内容として出す） */
export type SchedulePlan = Pick<ScheduleDetail, 'title' | 'date' | 'endsAt' | 'location' | 'locationUrl' | 'afterParty'>
