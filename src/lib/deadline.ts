// 締切・期限の日付の確かめ。日程調整・曲の投票・集金で、同じ決まりにする。
import { ValidationError } from '@/lib/errors'
import { dayKey, isPastDay, parseWallClock } from '@/lib/wallclock'

/** 過ぎた日を断るための材料 */
export type DeadlineCheck = {
  /** 現在の本来の時刻（`new Date()`） */
  now: Date
  /** 直すときの、いまの締切。同じ日のままなら、過ぎていても通す（締切のあとで、ほかの欄だけを直せるように）。作るときは null */
  current: Date | null
}

/**
 * 締切の欄の値（`2027-01-05`）を、その日の終わりの日時にする。空なら null。
 * @param label 欄の名前（「締切」「期限」）。断るときの文に使う
 * @param check 渡すと、過ぎた日を断る（選び違いのまま、全員にお知らせが届くのを止める）
 */
export function parseDeadline(raw: unknown, label: string, check?: DeadlineCheck): Date | null {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return null
  const deadline = parseWallClock(`${text.slice(0, 10)}T23:59`)
  if (!deadline) throw new ValidationError(`${label}の日付が正しくありません`)
  const isKept = check?.current ? dayKey(check.current) === dayKey(deadline) : false
  if (check && isPastDay(deadline, check.now) && !isKept) throw new ValidationError(`${label}に、過ぎた日は選べません`)
  return deadline
}
