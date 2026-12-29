// ホームの「やること」を組み立てる純粋関数。
import { isPastDeadline } from '@/features/polls/polls.logic'
import type { PollSummary } from '@/features/polls/polls.types'
import { happenedWithinDays, hasPassed, isPastDay } from '@/lib/wallclock'
import { isAwaitingReport, splitUpcomingPast } from '@/features/schedule/schedule.logic'
import type { ScheduleSummary } from '@/features/schedule/schedule.types'
import { BOOKING_TASK } from '@/features/schedule/tasks.logic'
import type { OpenTask } from '@/features/schedule/tasks.types'
import type { SongPollSummary } from '@/features/songs/songs.types'
import { isOverdue, ownUnsettled } from '@/features/fees/fees.logic'
import type { FeeSheetSummary } from '@/features/fees/fees.types'

export type HomeTodo = {
  /** 出欠をまだ答えていない、これからの予定（近い順）。ほかに未回答が残っている間は、いま答えたばかりの予定も同じ場所に残す */
  schedulesToAnswer: ScheduleSummary[]
  /** まだ答えていない、受付中の日程調整（候補の日がすべて過ぎたものは除く） */
  pollsToAnswer: PollSummary[]
  /** 締切を過ぎたのに、まだ決めていない日程調整（決められる人＝作成者と管理者だけ） */
  pollsToDecide: PollSummary[]
  /** まだ1票も入れていない、受付中の曲の投票 */
  songPollsToVote: SongPollSummary[]
  /** 締切を過ぎたのに、まだ決めていない曲の投票（管理者だけ） */
  songPollsToDecide: SongPollSummary[]
  /** 自分がまだ払っていない集金・受け取っていないお金の表 */
  feesToPay: FeeSheetSummary[]
  feesToReceive: FeeSheetSummary[]
  /** 期限を過ぎても、払っていない人がいる集金（管理者だけ） */
  feesOverdue: FeeSheetSummary[]
  /** 自分が担当の、残っている準備 */
  tasksToDo: OpenTask[]
  /** 担当が決まっていない準備のある、これからの予定（管理者だけ） */
  tasksToAssign: { schedule: OpenTask['schedule']; titles: string[] }[]
  /** 活動報告がまだの、終わった予定（管理者だけ） */
  reportsToWrite: ScheduleSummary[]
}

type HomeView = {
  todo: HomeTodo
  /** 次の予定（近い順に数件）。「やること」に出した予定は含めない */
  next: ScheduleSummary[]
}

/** 報告と準備を催促する期間（日）。これより前に終わった予定は、ホームには出さない */
const REPORT_REMINDER_DAYS = 60
const UPCOMING_LIMIT = 3
/** 答えたばかりの予定を、その場に残す時間（分）。消すと下の行がせり上がり、続けて押したときに次の予定に答えてしまう */
const KEEP_ANSWERED_MINUTES = 10

const isUnanswered = (item: ScheduleSummary) => item.myStatus === null
const isJustAnswered = (item: ScheduleSummary, now: Date) =>
  item.myAnsweredAt !== null && now.getTime() - item.myAnsweredAt.getTime() < KEEP_ANSWERED_MINUTES * 60 * 1000

/** 日時の近い順。日時が未定のものは最後 */
const byScheduleDate = (a: OpenTask, b: OpenTask) => (a.schedule.date?.getTime() ?? Infinity) - (b.schedule.date?.getTime() ?? Infinity) || 0

/** 担当のいない準備を、予定ごとにまとめる。終わった予定の分は、もう決めなくてよい */
function unassignedTasks(tasks: OpenTask[], now: Date): HomeTodo['tasksToAssign'] {
  const groups = new Map<string, HomeTodo['tasksToAssign'][number]>()
  for (const { assigneeId, schedule, title } of tasks) {
    if (assigneeId !== null || (schedule.date && isPastDay(schedule.date, now))) continue
    const key = `${schedule.kind}:${schedule.id}`
    const group = groups.get(key) ?? { schedule, titles: [] }
    groups.set(key, { ...group, titles: [...group.titles, title] })
  }
  return [...groups.values()]
}

/**
 * @param now 現在の本来の時刻（`new Date()`）。壁時計時刻に直したものを渡さない
 */
export function buildHomeView(schedules: ScheduleSummary[], polls: PollSummary[], viewer: { id: string; isAdmin: boolean }, now: Date, songPolls: SongPollSummary[] = [], fees: FeeSheetSummary[] = [], openTasks: OpenTask[] = []): HomeView {
  const { isAdmin } = viewer
  // 演奏するライブが終わっていれば、もう決めなくてよい
  const openSongPolls = songPolls.filter((poll) => poll.status === 'open' && !(poll.event?.date && isPastDay(poll.event.date, now)))
  const { upcoming } = splitUpcomingPast(schedules, now)
  // 今日の予定でも、始まる時刻を過ぎていれば報告を書ける（その日のうちに書きたいことが多いため）
  const finished = schedules
    .filter((item) => isAwaitingReport(item, now) && happenedWithinDays(item.date!, now, REPORT_REMINDER_DAYS))
    .sort((a, b) => b.date!.getTime() - a.date!.getTime())
  // 始まった予定の出欠は催促しない（その日のうちは「次の予定」から答えられる）
  const answerable = upcoming.filter((item) => item.date === null || !hasPassed(item.date, now))
  const schedulesToAnswer = answerable.some(isUnanswered) ? answerable.filter((item) => isUnanswered(item) || isJustAnswered(item, now)) : []
  const asked = new Set(schedulesToAnswer)
  // 過ぎた日のスタジオの予約は、もうすることが無い（写真や報告は、終わったあとにすることがある）
  const tasks = openTasks.filter((task) => !(task.title === BOOKING_TASK && task.schedule.date && isPastDay(task.schedule.date, now))).sort(byScheduleDate)
  const ownFees = fees.filter((sheet) => ownUnsettled(sheet, viewer.id))
  return {
    todo: {
      schedulesToAnswer,
      pollsToAnswer: polls.filter((poll) => poll.status === 'open' && !poll.answeredByViewer && !(poll.lastOptionAt && isPastDay(poll.lastOptionAt, now))),
      pollsToDecide: polls.filter((poll) => poll.status === 'open' && (isAdmin || poll.createdBy?.id === viewer.id) && isPastDeadline(poll.deadline, now)),
      songPollsToVote: openSongPolls.filter((poll) => !poll.votedByViewer),
      songPollsToDecide: isAdmin ? openSongPolls.filter((poll) => isPastDeadline(poll.deadline, now)) : [],
      feesToPay: ownFees.filter((sheet) => sheet.direction === 'collect'),
      feesToReceive: ownFees.filter((sheet) => sheet.direction === 'pay'),
      feesOverdue: isAdmin ? fees.filter((sheet) => isOverdue(sheet, now)) : [],
      tasksToDo: tasks.filter((task) => task.assigneeId === viewer.id && (!task.schedule.date || happenedWithinDays(task.schedule.date, now, REPORT_REMINDER_DAYS))),
      tasksToAssign: isAdmin ? unassignedTasks(tasks, now) : [],
      reportsToWrite: isAdmin ? finished : [],
    },
    next: upcoming.filter((item) => !asked.has(item)).slice(0, UPCOMING_LIMIT),
  }
}

export function todoCount(todo: HomeTodo): number {
  const { schedulesToAnswer, ...rest } = todo
  return schedulesToAnswer.filter(isUnanswered).length + Object.values(rest).flat().length
}
