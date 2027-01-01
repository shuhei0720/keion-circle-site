// 日程調整の型。
import type { FormState } from '@/lib/form-state'
import type { PersonRef } from '@/features/members/members.types'
import type { AttendanceStatus, ScheduleKind } from '@/features/schedule/schedule.types'

export type PollStatus = 'open' | 'decided' | 'canceled'

/** 候補への回答。出欠と同じ3つ（○ △ ×） */
export type AnswerValue = AttendanceStatus

/** 候補の「何時から何時」（壁時計時刻。src/lib/wallclock.ts）。終わりは、決まっていなければ null */
export type PollPeriod = { startsAt: Date; endsAt: Date | null }

export type PollOptionRef = PollPeriod & { id: string }

export type PollResponseRow = {
  user: PersonRef
  comment: string | null
  /** 候補の ID → 回答。答えていない候補は入らない */
  answers: Record<string, AnswerValue>
  updatedAt: Date
}

/** サイトに登録していない人の回答 */
export type PollGuestRow = {
  id: string
  name: string
  comment: string | null
  answers: Record<string, AnswerValue>
}

/** 一覧に出す1件 */
export type PollSummary = {
  id: string
  title: string
  status: PollStatus
  deadline: Date | null
  createdAt: Date
  createdBy: PersonRef | null
  optionCount: number
  /** いちばん遅い候補の日時 */
  lastOptionAt: Date | null
  /** 答えた人の数。登録していない人も入れる */
  responseCount: number
  /** 見ている人が回答済みか */
  answeredByViewer: boolean
  /** 確定した日時。未確定なら null。予定の日時を直したら、予定のほうに合わせる */
  decided: PollPeriod | null
  /** 確定して作った予定。未確定なら null */
  schedule: { kind: ScheduleKind; id: string } | null
  /** 確定して作った予定が、そのあと削除されたか（schedule は null になる） */
  scheduleDeleted: boolean
}

/** 個別ページに出す内容 */
export type PollDetail = {
  id: string
  /** 最後に保存された時点を表す値。編集中にほかの人が更新したことに気づくために使う */
  version: string
  title: string
  description: string | null
  kind: ScheduleKind
  location: string | null
  locationUrl: string | null
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  deadline: Date | null
  status: PollStatus
  decidedOptionId: string | null
  /** 確定した日時。未確定なら null。予定の日時を直したら、予定のほうに合わせる */
  decided: PollPeriod | null
  schedule: { kind: ScheduleKind; id: string } | null
  /** 確定して作った予定が、そのあと削除されたか（schedule は null になる） */
  scheduleDeleted: boolean
  createdBy: PersonRef | null
  createdAt: Date
  options: PollOptionRef[]
  responses: PollResponseRow[]
  /** 回答用のリンクの鍵。知っている人は、ログインせずに見て答えられる */
  shareKey: string
  guests: PollGuestRow[]
}

/** 作成・編集フォームの入力 */
export type PollInput = {
  title: string
  description: string | null
  kind: ScheduleKind
  location: string | null
  locationUrl: string | null
  /** 懇親会があるか。決まっていなければ null */
  afterParty: boolean | null
  deadline: Date | null
  /** 候補の日時（始まりの重複なし・昇順） */
  options: PollPeriod[]
}

export type OptionTally = {
  option: PollOptionRef
  counts: Record<AnswerValue, number>
  /** いちばん都合のよい候補か */
  best: boolean
}

/** 回答のフォームへ返す結果。guest は保存した（登録していない人の）回答、takenId は同じ名前でもうある回答 */
export type AnswerState = FormState & { guest?: { id: string; name: string }; takenId?: string }
