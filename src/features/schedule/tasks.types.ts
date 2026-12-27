// 予定の準備（スタジオの予約・写真など）と担当の型。
import type { PersonRef } from '@/features/members/members.types'
import type { ScheduleKind } from './schedule.types'

/** どの予定か */
export type ScheduleTarget = { kind: ScheduleKind; id: string }

export type ScheduleTask = {
  id: string
  title: string
  /** 担当。決まっていなければ null */
  assignee: PersonRef | null
  doneAt: Date | null
}

/** まだ済んでいない準備と、その予定 */
export type OpenTask = {
  id: string
  title: string
  assigneeId: string | null
  schedule: ScheduleTarget & { title: string; date: Date | null }
}

/** 担当の変更。from は、画面を開いたときの担当（いなければ null） */
export type AssigneeChange = { taskId: string; from: string | null; to: string | null }

/** 担当が決まった人と、その人の準備の名前 */
export type Assigned = { userId: string; titles: string[] }
