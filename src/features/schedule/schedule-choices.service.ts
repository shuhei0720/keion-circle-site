// 入力の画面で選べるもの（前に使った場所・報告や集金のもとにする予定）を集めるユースケース。
import type { Actor } from '@/lib/session'
import { addDays, instantToWallClock } from '@/lib/wallclock'
import { recentPlaces } from './places.logic'
import { isAwaitingReport } from './schedule.logic'
import { findSchedules, findUsedPlaces } from './schedule.repository'
import type { PastPlace, ScheduleSummary } from './schedule.types'

/** 報告や集金のもとにする予定を、今日の前後何日まで出すか */
const RANGE_DAYS = 60
const MAX_CHOICES = 6

/** 終わっていて、報告がまだの予定（新しい順） */
export async function listAwaitingReports(viewer: Actor, now: Date): Promise<ScheduleSummary[]> {
  const schedules = await findSchedules(viewer.id, { from: addDays(instantToWallClock(now), -RANGE_DAYS), before: instantToWallClock(now) })
  return schedules.filter((item) => isAwaitingReport(item, now)).sort((a, b) => b.date!.getTime() - a.date!.getTime()).slice(0, MAX_CHOICES)
}

/** 参加する人がいる予定（いまに近い順） */
export async function listAttendedSchedules(viewer: Actor, now: Date): Promise<ScheduleSummary[]> {
  const today = instantToWallClock(now)
  const schedules = await findSchedules(viewer.id, { from: addDays(today, -RANGE_DAYS), before: addDays(today, RANGE_DAYS) })
  const distance = (item: ScheduleSummary) => Math.abs((item.date?.getTime() ?? 0) - today.getTime())
  return schedules.filter((item) => item.counts.yes > 0).sort((a, b) => distance(a) - distance(b)).slice(0, MAX_CHOICES)
}

/** 前に使った場所（新しい順） */
export async function listRecentPlaces(): Promise<PastPlace[]> {
  return recentPlaces(await findUsedPlaces())
}
