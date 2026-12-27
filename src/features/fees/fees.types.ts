// 集金の表の型。
import type { PersonRef } from '@/features/members/members.types'

export const FEE_DIRECTIONS = ['collect', 'pay'] as const
/** collect = メンバーから集める、pay = メンバーへ渡す */
export type FeeDirection = (typeof FEE_DIRECTIONS)[number]

/** 表に入れる人。サイトに登録していない人は userId が null */
export type FeePerson = { userId: string | null; name: string }

/** 表の1行 */
export type FeeEntry = FeePerson & {
  id: string
  /** 円 */
  amount: number
  /** 受け取った時刻（本来の時刻）。まだなら null */
  settledAt: Date | null
  /** 「受け取った」を押した人 */
  settledBy: PersonRef | null
}

/** 一覧に出す1件。人数が少ないので、行もそのまま持つ */
export type FeeSheetSummary = {
  id: string
  title: string
  direction: FeeDirection
  /** 期限（壁時計時刻。src/lib/wallclock.ts） */
  deadline: Date | null
  createdAt: Date
  entries: Pick<FeeEntry, 'id' | 'userId' | 'name' | 'amount' | 'settledAt'>[]
}

export type FeeSheetDetail = Omit<FeeSheetSummary, 'entries'> & {
  /** 編集画面を開いた時点の版（ほかの人の更新に気づくため） */
  version: string
  note: string | null
  createdBy: PersonRef | null
  entries: FeeEntry[]
}

export type FeeSheetInput = {
  title: string
  direction: FeeDirection
  note: string | null
  deadline: Date | null
  entries: (FeePerson & { amount: number })[]
}

/** 直すときの、行の変え方 */
export type FeeEntryChanges = {
  add: FeeSheetInput['entries']
  /** 金額か名前が変わる行 */
  update: { id: string; name: string; amount: number }[]
  removeIds: string[]
}
