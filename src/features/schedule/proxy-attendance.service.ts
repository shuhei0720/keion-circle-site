// 管理者が、ほかの人の出欠をまとめて代わりに入れるユースケース。
import { assertAdmin } from '@/lib/authorize'
import { ValidationError } from '@/lib/errors'
import { log } from '@/lib/logging/logger'
import type { Actor } from '@/lib/session'
import { isPastDay } from '@/lib/wallclock'
import { listActiveMembers } from '@/features/members/members.service'
import type { ProxyResult } from './proxy-attendance.logic'
import { changeAttendance } from './proxy-attendance.repository'
import { isAttendanceStatus, isScheduleKind } from './schedule.logic'
import { getSchedule } from './schedule.service'
import type { AttendanceStatus } from './schedule.types'

type Change = { userId: string; from: string; to: string }

/** 画面の値を、出欠の値にする。未回答は null */
function readStatus(value: string): AttendanceStatus | null {
  if (value !== 'clear' && !isAttendanceStatus(value)) throw new ValidationError('出欠の値が正しくありません')
  return value === 'clear' ? null : value
}

/**
 * 変えたところだけを保存する。画面を開いたあとに本人が答えたなど、もとの答え（from）が違う人は、上書きせずに返す。
 * 書き込みに「もとの答えのままなら」の条件を付けるので、保存している途中に本人が答えても消えない
 */
export async function answerAttendanceForMany(actor: Actor, { kind, id, changes }: { kind: unknown; id: string; changes: Change[] }, now: Date): Promise<ProxyResult> {
  assertAdmin(actor)
  if (!isScheduleKind(kind)) throw new ValidationError('予定の種類が正しくありません')
  const schedule = await getSchedule(actor, kind, id)
  if (schedule.date && isPastDay(schedule.date, now)) throw new ValidationError('終わった予定の出欠は変更できません')
  const changed = new Map(changes.filter(({ from, to }) => from !== to).map(({ userId, from, to }) => [userId, { from: readStatus(from), to: readStatus(to) }]))
  if (changed.size === 0) throw new ValidationError('変えたところがありません')
  const people = (await listActiveMembers()).filter((member) => changed.has(member.id))
  const result: ProxyResult = { saved: [], skipped: [], gone: changed.size - people.length }
  for (const person of people) {
    const change = changed.get(person.id)!
    const saved = await changeAttendance({ kind, scheduleId: id, userId: person.id }, change)
    result[saved ? 'saved' : 'skipped'].push(person)
    if (saved) log.info('schedule.attendance.proxy', { userId: actor.id, memberId: person.id, kind, scheduleId: id, before: change.from, after: change.to })
  }
  return result
}
