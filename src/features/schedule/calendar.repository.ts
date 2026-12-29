// カレンダーアプリに登録する URL の鍵と、そこに載せる予定の読み書き。
import { prisma } from '@/lib/prisma'
import type { ScheduleKind } from './schedule.types'

export async function findCalendarToken(userId: string): Promise<string | null> {
  return (await prisma.calendarFeed.findUnique({ where: { userId }, select: { token: true } }))?.token ?? null
}

/** 鍵がまだ無い人に、鍵を付ける。あれば何もしない（同時に2回開かれても、1つに決まる） */
export async function createCalendarToken(userId: string, token: string): Promise<void> {
  await prisma.calendarFeed.createMany({ data: [{ userId, token }], skipDuplicates: true })
}

/** 鍵を入れ替える。前の鍵は、その場で使えなくなる */
export async function replaceCalendarToken(userId: string, token: string): Promise<void> {
  await prisma.calendarFeed.upsert({ where: { userId }, update: { token, createdAt: new Date() }, create: { userId, token } })
}

export async function calendarTokenExists(token: string): Promise<boolean> {
  return (await prisma.calendarFeed.count({ where: { token } })) > 0
}

export type CalendarEntry = { kind: ScheduleKind; id: string; title: string; date: Date; endsAt: Date | null; location: string | null; updatedAt: Date }

/** 渡した日時からあとの予定。日時が未定のものは入らない */
export async function findCalendarEntries(from: Date): Promise<CalendarEntry[]> {
  const where = { date: { gte: from } }
  const select = { id: true, title: true, date: true, endsAt: true, updatedAt: true }
  const activities = await prisma.activitySchedule.findMany({ where, select: { ...select, location: true } })
  const events = await prisma.event.findMany({ where, select: { ...select, locationName: true } })
  return [
    ...activities.map((row) => ({ ...row, kind: 'activity' as const })),
    ...events.map(({ locationName, ...row }) => ({ ...row, kind: 'event' as const, location: locationName })),
  ]
    .flatMap((row) => (row.date ? [{ ...row, date: row.date }] : []))
    .sort((a, b) => a.date.getTime() - b.date.getTime())
}
