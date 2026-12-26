// 日程調整の純粋関数（入力の検証・集計・文面づくり）。
import { ValidationError } from '@/lib/errors'
import { shareUrl } from '@/lib/in-app-browser'
import { isAdminRole } from '@/lib/roles'
import { formatWallClock, isPastDay, parseWallClock } from '@/lib/wallclock'
import { isAttendanceStatus, isScheduleKind, mapSearchUrl } from '@/features/schedule/schedule.logic'
import type { AttendanceStatus } from '@/features/schedule/schedule.types'
import type { AnswerValue, OptionTally, PollDetail, PollInput, PollOptionRef, PollResponseRow, PollStatus } from './polls.types'

export const MAX_OPTIONS = 30
export const OPTIONS_CHANGED = '候補の日時が変更されました。ページを読み込み直して回答してください。'
export const POLL_STATUS_LABEL: Record<PollStatus, string> = { open: '回答受付中', decided: '決定', canceled: '中止' }

export function toPollStatus(value: string | null | undefined): PollStatus {
  return value === 'decided' || value === 'canceled' ? value : 'open'
}

function httpUrlOrNull(value: string): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

/** 作成・編集フォームの値を検証して、保存する形にする */
export function parsePollInput(raw: { title: unknown; description: unknown; kind: unknown; location: unknown; locationUrl: unknown; deadline: unknown; options: unknown }): PollInput {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const title = text(raw.title)
  if (!title) throw new ValidationError('題名を入力してください')
  if (title.length > 100) throw new ValidationError('題名は100文字以内で入力してください')
  const description = text(raw.description)
  if (description.length > 5000) throw new ValidationError('説明が長すぎます（5000文字まで）')
  if (!isScheduleKind(raw.kind)) throw new ValidationError('予定の種類が正しくありません')

  const location = text(raw.location) || null
  const rawUrl = text(raw.locationUrl)
  const locationUrl = rawUrl ? httpUrlOrNull(rawUrl) : location ? mapSearchUrl(location) : null
  if (rawUrl && !locationUrl) throw new ValidationError('地図の URL は http:// か https:// で始まるものを入力してください')

  const rawDeadline = text(raw.deadline)
  // 締切は日付だけで受け取り、その日の終わりまで有効にする
  const deadline = rawDeadline ? parseWallClock(`${rawDeadline.slice(0, 10)}T23:59`) : null
  if (rawDeadline && !deadline) throw new ValidationError('締切の日付が正しくありません')

  const rawOptions = (Array.isArray(raw.options) ? raw.options : []).map(text).filter(Boolean)
  const byTime = new Map<number, Date>()
  for (const value of rawOptions) {
    if (/^\d{4}-\d{2}-\d{2}(?!T\d{2}:\d{2})/.test(value)) throw new ValidationError('候補の開始時刻を入力してください')
    const date = parseWallClock(value)
    if (!date) throw new ValidationError(`候補の日時が正しくありません: ${value.slice(0, 30)}`)
    byTime.set(date.getTime(), date)
  }
  const options = [...byTime.values()].sort((a, b) => a.getTime() - b.getTime())
  if (options.length === 0) throw new ValidationError('候補の日時を1つ以上入力してください')
  if (options.length > MAX_OPTIONS) throw new ValidationError(`候補は${MAX_OPTIONS}個までです`)

  return { title, description: description || null, kind: raw.kind, location, locationUrl, deadline, options }
}

/** 回答フォームの値を検証する。知らない値は捨てる。古い画面から、無くなった候補に答えていたら断る（黙って捨てると、代わりの候補に気づかない） */
export function parseAnswers(raw: Record<string, unknown>, optionIds: string[], comment: unknown): { answers: Record<string, AnswerValue>; comment: string | null } {
  const answers: Record<string, AnswerValue> = {}
  for (const id of optionIds) {
    const value = raw[id]
    if (isAttendanceStatus(value)) answers[id] = value
  }
  if (Object.keys(raw).some((id) => !optionIds.includes(id) && isAttendanceStatus(raw[id]))) throw new ValidationError(OPTIONS_CHANGED)
  if (Object.keys(answers).length === 0) throw new ValidationError('1つ以上の候補に回答してください')
  const text = typeof comment === 'string' ? comment.trim() : ''
  if (text.length > 300) throw new ValidationError('コメントは300文字以内で入力してください')
  return { answers, comment: text || null }
}

/**
 * 候補ごとの集計。いちばん都合のよい候補（○ が最多、同数なら △ が多いほう）に印を付ける。
 * 回答が1件も無いときは、どれにも印を付けない。
 */
export function tallyPoll(options: PollOptionRef[], responses: Pick<PollResponseRow, 'answers'>[]): OptionTally[] {
  const tallies = options.map((option) => {
    const counts: Record<AnswerValue, number> = { yes: 0, maybe: 0, no: 0 }
    for (const response of responses) {
      const value = response.answers[option.id]
      if (value) counts[value]++
    }
    return { option, counts, best: false }
  })
  const top = tallies.reduce<OptionTally | null>((best, t) => {
    if (!best) return t
    if (t.counts.yes !== best.counts.yes) return t.counts.yes > best.counts.yes ? t : best
    return t.counts.maybe > best.counts.maybe ? t : best
  }, null)
  if (top && top.counts.yes + top.counts.maybe > 0) {
    for (const t of tallies) t.best = t.counts.yes === top.counts.yes && t.counts.maybe === top.counts.maybe
  }
  return tallies
}

/** まだ回答していないメンバー */
export function unansweredMembers<T extends { id: string }>(members: T[], responses: { user: { id: string } }[]): T[] {
  const answered = new Set(responses.map((r) => r.user.id))
  return members.filter((member) => !answered.has(member.id))
}

/** まだ答えていない候補。過ぎた日の候補は、空いていても数えない */
export function blankOptions(options: PollOptionRef[], answers: PollResponseRow['answers'], now: Date): PollOptionRef[] {
  return options.filter((option) => !answers[option.id] && !isPastDay(option.startsAt, now))
}

/** 答えたが、まだ答えていない候補が残っている人（あとから候補が足されたときなど） */
export function partlyAnswered<T extends Pick<PollResponseRow, 'answers'>>(options: PollOptionRef[], responses: T[], now: Date): T[] {
  return responses.filter((response) => blankOptions(options, response.answers, now).length > 0)
}

/** 編集・確定・中止ができるのは、作った本人と管理者 */
export function canManagePoll(actor: { id: string; role: string }, poll: { createdBy: { id: string } | null }): boolean {
  return isAdminRole(actor.role) || (poll.createdBy !== null && poll.createdBy.id === actor.id)
}

/** 確定した候補への回答を、予定の出欠にする（その候補に答えていない人は入れない） */
export function attendanceFromAnswers(responses: Pick<PollResponseRow, 'user' | 'answers'>[], optionId: string): { userId: string; status: AttendanceStatus }[] {
  return responses.flatMap((response) => {
    const value = response.answers[optionId]
    return value ? [{ userId: response.user.id, status: value }] : []
  })
}

/** メンバーが24時間に作れる日程調整の数（作るたびに全員へお知らせメールが届くため） */
export const MAX_POLLS_PER_DAY = 5

/**
 * 締切を過ぎているか（締切の日のうちは過ぎていない）。
 * @param now 現在の本来の時刻（`new Date()`）
 */
export function isPastDeadline(deadline: Date | null, now: Date): boolean {
  return deadline !== null && isPastDay(deadline, now)
}

const LINE_DESCRIPTION_MAX = 200

/** 「LINE で送る」に入れる文面。長い説明は途中までにする（URL に入れて渡すので、長いと開けないことがある） */
export function buildPollLineText(poll: Parameters<typeof buildPollCopyText>[0], url: string): string {
  // 絵文字の途中で切らないように、1文字ずつに分けてから数える
  const letters = [...(poll.description ?? '')]
  const short = letters.length > LINE_DESCRIPTION_MAX ? `${letters.slice(0, LINE_DESCRIPTION_MAX).join('')}…` : poll.description
  return buildPollCopyText({ ...poll, description: short }, url)
}

/** LINE などに貼る、回答のお願いの文面 */
export function buildPollCopyText(poll: Pick<PollDetail, 'title' | 'description' | 'location' | 'deadline' | 'options'>, url: string): string {
  const lines = [`【日程調整】${poll.title}`, '']
  if (poll.description) lines.push(poll.description, '')
  if (poll.location) lines.push(`■ 場所: ${poll.location}`)
  lines.push('■ 候補')
  for (const option of poll.options) lines.push(`・${formatWallClock(option.startsAt, 'short')}`)
  if (poll.deadline) lines.push('', `■ 締切: ${formatWallClock(poll.deadline, 'shortDate')}`)
  lines.push('', '回答はこちらから', shareUrl(url))
  return lines.join('\n')
}

/** まだ答えていない人への、催促の文面 */
export function buildReminderText(poll: Pick<PollDetail, 'title' | 'deadline'>, names: string[], url: string): string {
  const lines = [`【日程調整】${poll.title}`, '', '未回答の方は回答をお願いします。']
  if (names.length > 0) lines.push(names.map((name) => `${name}さん`).join('、'))
  if (poll.deadline) lines.push('', `締切: ${formatWallClock(poll.deadline, 'shortDate')}`)
  lines.push('', shareUrl(url))
  return lines.join('\n')
}
