// ホームの「やること」を組み立てる純粋関数。
import type { PollSummary } from '@/features/polls/polls.types'
import { isAwaitingReport, splitUpcomingPast } from '@/features/schedule/schedule.logic'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'

export type HomeTodo = {
  /** 出欠をまだ答えていない、これからの予定（近い順） */
  schedulesToAnswer: ScheduleSummary[]
  /** まだ答えていない、受付中の日程調整 */
  pollsToAnswer: PollSummary[]
  /** 活動報告がまだの、終わった予定（管理者だけ） */
  reportsToWrite: ScheduleSummary[]
}

export type HomeView = {
  todo: HomeTodo
  /** 次の予定（近い順に数件） */
  upcoming: ScheduleSummary[]
}

/** 報告を催促する期間（日）。これより前に終わった予定は、ホームには出さない */
export const REPORT_REMINDER_DAYS = 60
const UPCOMING_LIMIT = 3

/**
 * @param now いまの壁時計時刻（src/lib/wallclock.ts の instantToWallClock で作る）
 */
export function buildHomeView(schedules: ScheduleSummary[], polls: PollSummary[], isAdmin: boolean, now: Date): HomeView {
  const { upcoming } = splitUpcomingPast(schedules, now)
  const oldest = now.getTime() - REPORT_REMINDER_DAYS * 24 * 60 * 60 * 1000
  // 今日の予定でも、始まる時刻を過ぎていれば報告を書ける（その日のうちに書きたいことが多いため）
  const finished = schedules.filter((item) => isAwaitingReport(item, now) && item.date!.getTime() >= oldest).sort((a, b) => b.date!.getTime() - a.date!.getTime())
  return {
    todo: {
      schedulesToAnswer: upcoming.filter((item) => item.myStatus === null && (item.date === null || item.date.getTime() >= now.getTime())),
      pollsToAnswer: polls.filter((poll) => poll.status === 'open' && !poll.answeredByViewer),
      reportsToWrite: isAdmin ? finished : [],
    },
    upcoming: upcoming.slice(0, UPCOMING_LIMIT),
  }
}

export function todoCount(todo: HomeTodo): number {
  return todo.schedulesToAnswer.length + todo.pollsToAnswer.length + todo.reportsToWrite.length
}
