// 予定を AI に渡すときの決まり（純粋関数）。使うのは schedule.tools.ts と general.tools.ts。
import { hasPassed, isPastDay } from '@/lib/wallclock'
import type { PostSource } from '@/features/posts/posts.types'
import { instrumentName, isAwaitingReport, partMark, schedulePath, splitUpcomingPast } from '@/features/schedule/schedule.logic'
import type { ScheduleSummary, Song } from '@/features/schedule/schedule.types'

/** 「近い予定」として渡す数 */
const NEXT_LIMIT = 3

/**
 * 近い予定。出欠を答えたかに関わらず、まだ始まっていない予定を近い順に3件（ホームの「次の予定」は、答えていない予定を「やること」へ回すので、使わない）。
 * きょう、もう始まった予定と、きのう始まってまだ終わっていない予定（日をまたぐ予定）は、数に入れずに先頭へ足す
 */
export function nextSchedules<T extends { date: Date | null; endsAt?: Date | null }>(schedules: T[], now: Date): T[] {
  const { upcoming, past } = splitUpcomingPast(schedules, now)
  const hasStarted = ({ date }: T) => date !== null && hasPassed(date, now)
  const overnight = past.filter(({ date, endsAt = null }) => todayProgress({ date, endsAt }, now) !== null)
  return [...overnight, ...upcoming.filter(hasStarted), ...upcoming.filter((item) => !hasStarted(item)).slice(0, NEXT_LIMIT)]
}

/**
 * きょうの予定が、もう始まったか（AI が、次の予定や終わった予定と取り違えないように付ける）。きょうの予定でないときと、始まる前は null。
 * きのう始まって、まだ終わりの時刻が来ていない予定（日をまたぐ予定）は「開催中」と返す
 */
export function todayProgress({ date, endsAt }: Pick<ScheduleSummary, 'date' | 'endsAt'>, now: Date): string | null {
  if (!date || !hasPassed(date, now)) return null
  if (isPastDay(date, now)) return endsAt && !hasPassed(endsAt, now) ? '日をまたいで、開催中' : null
  if (!endsAt) return 'きょう、もう始まった（終わりの時刻は無い）'
  return hasPassed(endsAt, now) ? 'きょう、もう終わった' : 'きょう、開催中'
}

type ReportState = { report: string | null; report_draft?: { id: string; edit_path: string } }

/**
 * 活動報告の様子。公開した報告があれば、その path。
 * 下書きは管理者にしか見せないので、メンバーには、下書きがあっても「まだ書かれていない」のままにする
 */
export function reportState(item: Pick<ScheduleSummary, 'date' | 'reportPostId' | 'draftPostId'>, now: Date, isAdmin: boolean): ReportState {
  if (item.reportPostId) return { report: `/posts/${item.reportPostId}` }
  if (item.draftPostId && isAdmin) return { report: '下書きがある', report_draft: { id: item.draftPostId, edit_path: `/posts/${item.draftPostId}/edit` } }
  return { report: isAwaitingReport(item, now) ? 'まだ書かれていない' : null }
}

/** 活動報告を、まだ書きはじめていない予定。下書きのある予定は、下書きの一覧のほうで渡す */
export function withoutDraft<T extends Pick<ScheduleSummary, 'draftPostId'>>(schedules: T[]): T[] {
  return schedules.filter((item) => !item.draftPostId)
}

/**
 * 下書きの、もとの予定。下書きの側から引く（同じ予定に下書きが2つあっても、どちらにも付く）。
 * 一覧（種類ごとに、新しい300件まで）に無い古い予定は、題名と日付が付かない
 * @param source もとの予定。予定から書きはじめた下書きでないときと、もとの予定が削除されているときは null（削除は、listDrafts が確かめる）
 * @param dateLabel 日付の書き方
 */
export function draftSchedule(source: PostSource | null, schedules: Pick<ScheduleSummary, 'kind' | 'id' | 'title' | 'date' | 'endsAt'>[], dateLabel: (item: { date: Date | null; endsAt: Date | null }) => string) {
  if (!source) return null
  const found = schedules.find((item) => item.kind === source.kind && item.id === source.id)
  return { kind: source.kind, id: source.id, path: schedulePath(source.kind, source.id), ...(found ? { title: found.title, date: dateLabel(found) } : {}) }
}

/** 課題曲の担当。instrument は、保存した値（drums）ではなく、楽器の名前（ドラム）で渡す。mark は、返事に書く印 */
export function describePart({ instrument, player }: Song['parts'][number]) {
  return { instrument: instrumentName(instrument), mark: partMark(instrument), player }
}
