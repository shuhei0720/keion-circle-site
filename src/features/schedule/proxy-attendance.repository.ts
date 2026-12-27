// まとめて代わりに入れる出欠の、データベースの書き込み。
import { prisma } from '@/lib/prisma'
import type { AttendanceStatus, ScheduleKind } from './schedule.types'

/**
 * もとの答えのままの人だけ、出欠を変える（null は未回答）。
 * @returns 変えたか、もう変えたい答えになっていれば true。別の答えになっていれば、何もせずに false
 */
export async function changeAttendance({ kind, scheduleId, userId }: { kind: ScheduleKind; scheduleId: string; userId: string }, { from, to }: { from: AttendanceStatus | null; to: AttendanceStatus | null }): Promise<boolean> {
  // 予定の種類で表が違うだけで、することは同じ
  const table = (kind === 'activity' ? prisma.activityParticipant : prisma.eventParticipant) as typeof prisma.activityParticipant
  const key = (kind === 'activity' ? { activityScheduleId: scheduleId, userId } : { eventId: scheduleId, userId }) as { activityScheduleId: string; userId: string }
  const { count } =
    from === null ? await table.createMany({ data: { ...key, status: to! }, skipDuplicates: true }) : to === null ? await table.deleteMany({ where: { ...key, status: from } }) : await table.updateMany({ where: { ...key, status: from }, data: { status: to } })
  if (count > 0) return true
  const current = await table.findFirst({ where: key, select: { status: true } })
  return (current?.status ?? null) === to
}
