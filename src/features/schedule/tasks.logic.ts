// 予定の準備と担当の、入力の読み方と、だれが何をできるかの判断（純粋関数）。
import { ValidationError } from '@/lib/errors'
import type { Assigned, AssigneeChange, ScheduleTask } from './tasks.types'

/** 日程を決めたときに、予約がこれからなら自動で入る準備 */
export const BOOKING_TASK = 'スタジオの予約'
/** よくある準備 */
export const USUAL_TASKS = [BOOKING_TASK, '写真の撮影', '活動報告']

const TITLE_MAX = 100
const TASKS_MAX = 20

/**
 * 足す準備を、1行に1つで読む。行頭の「・」と、同じ名前は除く
 * @param existing いまある準備の名前
 */
export function parseTaskTitles(text: string, existing: string[]): string[] {
  const titles = [...new Set(text.split('\n').map((line) => line.replace(/^[\s・]+/, '').trim()))].filter(Boolean)
  if (titles.length === 0) throw new ValidationError('準備を入力してください')
  const long = titles.find((title) => title.length > TITLE_MAX)
  if (long) throw new ValidationError(`準備は1つ${TITLE_MAX}文字以内で入力してください（1行に1つ）`)
  const added = titles.filter((title) => !existing.includes(title))
  if (added.length === 0) throw new ValidationError('同じ準備がもうあります')
  if (existing.length + added.length > TASKS_MAX) throw new ValidationError(`準備は1つの予定に${TASKS_MAX}個までです`)
  return added
}

/** 足す欄に入れておく準備。自分で足した準備がもうある予定では、何も入れない */
export function suggestedTasks(existing: string[]): string[] {
  if (existing.some((title) => title !== BOOKING_TASK)) return []
  return USUAL_TASKS.filter((title) => !existing.includes(title))
}

type Viewer = { id: string; isAdmin: boolean }

/** 済みにする・取り消すのは、担当の人と管理者 */
export function canFinishTask(viewer: Viewer, task: Pick<ScheduleTask, 'assignee'>): boolean {
  return viewer.isAdmin || task.assignee?.id === viewer.id
}

/** 担当を変えられるか。管理者のほかは、担当のいない準備に自分が入ることと、自分が外れることだけ */
export function canAssignTask(viewer: Viewer, change: Pick<AssigneeChange, 'from' | 'to'>): boolean {
  if (viewer.isAdmin) return true
  return change.from === null ? change.to === viewer.id : change.from === viewer.id && change.to === null
}

/** 新しく担当になった人ごとに、準備の名前をまとめる */
export function assignedTitles(changes: AssigneeChange[], tasks: Pick<ScheduleTask, 'id' | 'title'>[]): Assigned[] {
  const byPerson = new Map<string, string[]>()
  for (const { id, title } of tasks) {
    const to = changes.find((change) => change.taskId === id)?.to
    if (to) byPerson.set(to, [...(byPerson.get(to) ?? []), title])
  }
  return [...byPerson].map(([userId, titles]) => ({ userId, titles }))
}
