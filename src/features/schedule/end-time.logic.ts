// 終わりの時刻の確かめ（予定と、日程調整の候補で使う）。
import { ValidationError } from '@/lib/errors'
import { dayKey, endOf } from '@/lib/wallclock'

/** 次の日に終わるとみなす長さの上限。これより長いときは、始まりだけを直して終わりを直し忘れたものとして断る */
const MAX_OVERNIGHT_MS = 12 * 60 * 60 * 1000

/** 終わりの時刻（`17:00`）がおかしければ、その理由。空なら、終わりなしなので null */
export function endTimeProblem(startsAt: Date, time: string): string | null {
  if (!time) return null
  const end = endOf(startsAt, time)
  if (!end) return '終わりの時刻が正しくありません'
  const length = end.getTime() - startsAt.getTime()
  if (length === 0) return '終わりが、始まりと同じ時刻になっています'
  if (dayKey(end) !== dayKey(startsAt) && length > MAX_OVERNIGHT_MS) return '終わりが、始まりより前の時刻になっています'
  return null
}

/** 終わりの時刻を確かめて、日時にする。空なら null */
export function parseEndsAt(startsAt: Date, value: unknown): Date | null {
  const time = value === undefined || value === null ? '' : String(value).trim()
  const problem = endTimeProblem(startsAt, time)
  if (problem) throw new ValidationError(problem)
  return time ? endOf(startsAt, time) : null
}
