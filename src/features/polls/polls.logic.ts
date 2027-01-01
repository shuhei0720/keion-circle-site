// 日程調整の純粋関数（入力の検証・集計・文面づくり）。
import { parseDeadline } from '@/lib/deadline'
import { ValidationError } from '@/lib/errors'
import { isAdminRole } from '@/lib/roles'
import { oneLine } from '@/lib/text'
import { dayKey, formatPeriod, formatWallClock, hasPassed, isPastDay, parseWallClock, toTimeInput, toWallClockInput } from '@/lib/wallclock'
import { displayName } from '@/features/members/members.types'
import { afterPartyLabel, parseAfterParty } from '@/features/schedule/after-party.logic'
import { endTimeProblem, parseEndsAt } from '@/features/schedule/end-time.logic'
import { isAttendanceStatus, isScheduleKind, parseLocation, parseMapUrl } from '@/features/schedule/schedule.logic'
import type { AttendanceStatus, SchedulePlan } from '@/features/schedule/schedule.types'
import { guestsAsMembers, ownAnswer, type NamedMember } from './guests.logic'
import type { AnswerValue, OptionTally, PollDetail, PollGuestRow, PollInput, PollOptionRef, PollPeriod, PollResponseRow, PollStatus, PollSummary } from './polls.types'

/** 土日祝が13日ある月に、1日3つの時刻を入れても収まる数 */
export const MAX_OPTIONS = 50
export const OPTIONS_CHANGED = '候補の日時が変更されました。ページを読み込み直して回答してください。'
export const POLL_STATUS_LABEL: Record<PollStatus, string> = { open: '回答受付中', decided: '決定', canceled: '中止' }

export function toPollStatus(value: string | null | undefined): PollStatus {
  return value === 'decided' || value === 'canceled' ? value : 'open'
}

/** 候補を1つの文字にする（`2027-01-11T13:00/17:00`。終わりが無ければ `2027-01-11T13:00`）。フォームと AI は、この形で候補を渡す */
export const periodValue = ({ startsAt, endsAt }: PollPeriod): string => `${toWallClockInput(startsAt)}${endsAt ? `/${toTimeInput(endsAt)}` : ''}`

/** 候補の一覧を確かめる。まったく同じ候補は1つにまとめる */
export function parsePeriods(values: string[]): PollPeriod[] {
  const byStart = new Map<number, PollPeriod>()
  for (const value of values) {
    if (/^\d{4}-\d{2}-\d{2}(?!T\d{2}:\d{2})/.test(value)) throw new ValidationError('候補の始まりの時刻を入力してください')
    const [start, ...rest] = value.split('/')
    const end = rest.join('/')
    // 読める所だけを使うと、「13:00〜17:00」と書かれた終わりを、黙って捨ててしまう
    const startsAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(start) ? parseWallClock(start) : null
    if (!startsAt) throw new ValidationError(`候補の日時が正しくありません: ${value.slice(0, 30)}`)
    const label = formatWallClock(startsAt, 'short')
    const problem = endTimeProblem(startsAt, end)
    if (problem) throw new ValidationError(`${label} の候補: ${problem}`)
    const period = { startsAt, endsAt: parseEndsAt(startsAt, end) }
    const known = byStart.get(startsAt.getTime())
    // 回答は始まりの日時で見分けるので、終わりだけが違う候補は並べられない
    if (known && toTimeInput(known.endsAt) !== toTimeInput(period.endsAt)) throw new ValidationError(`${label} から始まる候補が2つあります。1つにしてください`)
    byStart.set(startsAt.getTime(), period)
  }
  return [...byStart.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
}

/** 過ぎた日時を断るための材料 */
export type PastCheck = {
  /** 現在の本来の時刻（`new Date()`） */
  now: Date
  /** 直すときの、いまの締切と候補。変えていない締切と、前からある候補は、過ぎていても通す。作るときは null */
  current: Pick<PollDetail, 'deadline' | 'options'> | null
}

/**
 * 作成・編集フォームの値を検証して、保存する形にする
 * @param check 渡すと、過ぎた締切と、過ぎた候補を断る。保存するときは必ず渡す（画面のカレンダーは、開いたままの画面や、きょうの過ぎた時間を止められない）
 */
export function parsePollInput(raw: { title: unknown; description: unknown; kind: unknown; location: unknown; locationUrl: unknown; deadline: unknown; options: unknown; afterParty?: unknown }, check?: PastCheck): PollInput {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const title = oneLine(raw.title)
  if (!title) throw new ValidationError('題名を入力してください')
  if (title.length > 100) throw new ValidationError('題名は100文字以内で入力してください')
  const description = text(raw.description)
  if (description.length > 5000) throw new ValidationError('説明が長すぎます（5000文字まで）')
  if (!isScheduleKind(raw.kind)) throw new ValidationError('予定の種類が正しくありません')

  const location = parseLocation(raw.location)
  const rawUrl = text(raw.locationUrl)
  const locationUrl = parseMapUrl(rawUrl, location)

  const deadline = parseDeadline(raw.deadline, '締切', check && { now: check.now, current: check.current?.deadline ?? null })

  const options = parsePeriods((Array.isArray(raw.options) ? raw.options : []).map(text).filter(Boolean))
  if (options.length === 0) throw new ValidationError('候補の日時を1つ以上入力してください')
  if (options.length > MAX_OPTIONS) throw new ValidationError(`候補は${MAX_OPTIONS}個までです`)
  if (check) {
    const known = new Set(check.current?.options.map(({ startsAt }) => startsAt.getTime()))
    const passed = options.find(({ startsAt }) => hasPassed(startsAt, check.now) && !known.has(startsAt.getTime()))
    if (passed) throw new ValidationError(`${formatWallClock(passed.startsAt, 'full')} の候補: 過ぎた日時は入れられません`)
  }

  return { title, description: description || null, kind: raw.kind, location, locationUrl, afterParty: parseAfterParty(raw.afterParty), deadline, options }
}

/** 回答フォームの値を取り出す。候補ごとの値は `answer:<候補のID>` の名前で届く */
export function answersFrom(formData: FormData): Record<string, unknown> {
  const prefix = 'answer:'
  return Object.fromEntries([...formData.entries()].filter(([name]) => name.startsWith(prefix)).map(([name, value]) => [name.slice(prefix.length), value]))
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
 * 答えた人が1人までのときは、どれにも印を付けない（1人の ○ が、全部「最多」になる）。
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
  if (top && responses.length >= 2 && top.counts.yes + top.counts.maybe > 0) {
    for (const t of tallies) t.best = t.counts.yes === top.counts.yes && t.counts.maybe === top.counts.maybe
  }
  return tallies
}

/** 候補を、日ごとにまとめる。候補は日時の順に並んでいる */
export function groupByDay<T>(rows: T[], startsAt: (row: T) => Date): { day: Date; rows: T[] }[] {
  const days = new Map<string, { day: Date; rows: T[] }>()
  for (const row of rows) {
    const day = startsAt(row)
    const known = days.get(dayKey(day))
    if (known) known.rows.push(row)
    else days.set(dayKey(day), { day, rows: [row] })
  }
  return [...days.values()]
}

const MAX_TOP = 3

/** ○ の多い候補を、多い順に3つまで。同じ数なら △ の多いほう、それも同じなら早いほうを先にする。過ぎた日と、○ が無い候補は出さない */
export function topOptions(tallies: OptionTally[], now: Date): OptionTally[] {
  return tallies
    .filter(({ option, counts }) => counts.yes > 0 && !isPastDay(option.startsAt, now))
    .sort((a, b) => b.counts.yes - a.counts.yes || b.counts.maybe - a.counts.maybe || a.option.startsAt.getTime() - b.option.startsAt.getTime())
    .slice(0, MAX_TOP)
}

/**
 * 決める画面で、はじめに選んでおく候補。過ぎた日を除いて、○ がいちばん多い候補（同じ数なら △ の多いほう、それも同じなら早いほう）。
 * だれも答えていなければ、いちばん早い候補。先の候補が無ければ null（過ぎた日を、気づかずに決めないように）
 */
export function defaultChoice(tallies: OptionTally[], now: Date): OptionTally | null {
  const upcoming = tallies.filter(({ option }) => !isPastDay(option.startsAt, now))
  return upcoming.sort((a, b) => b.counts.yes - a.counts.yes || b.counts.maybe - a.counts.maybe || a.option.startsAt.getTime() - b.option.startsAt.getTime())[0] ?? null
}

/** 登録している人と、していない人の回答を合わせたもの。集計に使う */
export const allAnswers = (poll: Pick<PollDetail, 'responses' | 'guests'>) => [...poll.responses, ...poll.guests]

/** まだ回答していないメンバー。ログインせずに自分の名前で答えた人は、入れない */
export function unansweredMembers<T extends NamedMember>(members: T[], poll: { responses: { user: { id: string } }[]; guests: PollGuestRow[] }): T[] {
  const answered = new Set([...poll.responses.map((r) => r.user.id), ...guestsAsMembers(members, poll).map(({ member }) => member.id)])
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

/** まだ答えていない人の名前。登録していない人は、あとから足された候補だけが残っている人（partly）にだけ入る */
export function waitingNames(poll: Pick<PollDetail, 'options' | 'responses' | 'guests'>, members: NamedMember[], now: Date): { unanswered: string[]; partly: string[] } {
  const partly = [...partlyAnswered(poll.options, poll.responses, now).map((response) => displayName(response.user)), ...partlyAnswered(poll.options, poll.guests, now).map((guest) => guest.name)]
  return { unanswered: unansweredMembers(members, poll).map(displayName), partly }
}

/**
 * 催促の文面に書く名前（未回答の人、一部だけ未回答の人の順）。催促を送る本人は入れない（自分あての催促にしない）。
 * 本人がログインせずに自分の名前で答えた回答も、本人の分として外す
 */
export function namesToRemind(poll: Pick<PollDetail, 'options' | 'responses' | 'guests'>, members: NamedMember[], now: Date, senderId: string): string[] {
  const ownGuestId = ownAnswer(poll, members, senderId)?.guest?.id
  return [
    ...unansweredMembers(members, poll).filter((member) => member.id !== senderId).map(displayName),
    ...partlyAnswered(poll.options, poll.responses, now).filter(({ user }) => user.id !== senderId).map(({ user }) => displayName(user)),
    ...partlyAnswered(poll.options, poll.guests, now).filter((guest) => guest.id !== ownGuestId).map((guest) => guest.name),
  ]
}

/** 編集・確定・中止ができるのは、作った本人と管理者 */
export function canManagePoll(actor: { id: string; role: string }, poll: { createdBy: { id: string } | null }): boolean {
  return isAdminRole(actor.role) || (poll.createdBy !== null && poll.createdBy.id === actor.id)
}

/** 確定した候補への回答を、予定の出欠にする（その候補に答えていない人は入れない）。ログインせずに自分の名前で答えたメンバーも入れる */
export function attendanceFromAnswers(poll: { responses: Pick<PollResponseRow, 'user' | 'answers'>[]; guests: PollGuestRow[] }, members: NamedMember[], optionId: string): { userId: string; status: AttendanceStatus }[] {
  const people = [
    ...poll.responses.map(({ user, answers }) => ({ userId: user.id, answers })),
    ...guestsAsMembers(members, poll).map(({ member, guest }) => ({ userId: member.id, answers: guest.answers })),
  ]
  return people.flatMap(({ userId, answers }) => {
    const value = answers[optionId]
    return value ? [{ userId, status: value }] : []
  })
}

type Decided = Pick<PollSummary, 'title' | 'decided' | 'schedule' | 'scheduleDeleted'>

/**
 * 決まった日程調整（一覧の1件）を、作った予定のいまの内容に合わせる。予定が正（決めるときに直した題名も、あとで直した日時も、予定に入っている）。
 * 予定の日時が未定に直されていたら、選んだ候補の日時のままにする。
 * @param plan 予定のいまの内容。予定が削除されていれば null（予定へのリンクを外す。押した先が「見つかりません」にならないように）
 */
export function followScheduleInList<T extends Decided>(poll: T, plan: SchedulePlan | null): T {
  if (!poll.schedule) return poll
  if (!plan) return { ...poll, schedule: null, scheduleDeleted: true }
  return { ...poll, title: plan.title, decided: plan.date ? { startsAt: plan.date, endsAt: plan.endsAt } : poll.decided }
}

/** 決まった日程調整（個別ページ）を、作った予定のいまの内容に合わせる。場所・地図・懇親会も、予定のものにする */
export function followSchedule(poll: PollDetail, plan: SchedulePlan | null): PollDetail {
  const followed = followScheduleInList(poll, plan)
  return followed.schedule && plan ? { ...followed, location: plan.location, locationUrl: plan.locationUrl, afterParty: plan.afterParty } : followed
}

/** メンバーが24時間に作れる日程調整の数（作るたびに全員へお知らせメールが届くため） */
export const MAX_POLLS_PER_DAY = 5

/** 画面に何も出ないコメントか（空白・幅の無い空白・制御文字だけ）。AI の道具が、コメントを消す頼みを見分けるのに使う */
export const isBlankComment = (text: string) => text.replace(/[\s\u2800\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}]/gu, '') === ''

/**
 * 締切を過ぎているか（締切の日のうちは過ぎていない）。
 * @param now 現在の本来の時刻（`new Date()`）
 */
export function isPastDeadline(deadline: Date | null, now: Date): boolean {
  return deadline !== null && isPastDay(deadline, now)
}

/** 部のチャットなどに貼る、回答のお願いの文面 */
export function buildPollCopyText(poll: Pick<PollDetail, 'title' | 'description' | 'location' | 'afterParty' | 'deadline' | 'options'>, url: string): string {
  const lines = [`【日程調整】${poll.title}`, '']
  if (poll.description) lines.push(poll.description, '')
  if (poll.location) lines.push(`■ 場所: ${poll.location}`)
  if (poll.afterParty !== null) lines.push(`■ 懇親会: ${afterPartyLabel(poll.afterParty)}`)
  lines.push('■ 候補')
  for (const option of poll.options) lines.push(`・${formatPeriod(option.startsAt, option.endsAt, 'short')}`)
  if (poll.deadline) lines.push('', `■ 締切: ${formatWallClock(poll.deadline, 'shortDate')}`)
  lines.push('', '回答はこちらから', url)
  return lines.join('\n')
}

/** まだ答えていない人への、催促の文面 */
export function buildReminderText(poll: Pick<PollDetail, 'title' | 'deadline'>, names: string[], url: string): string {
  const lines = [`【日程調整】${poll.title}`, '', '未回答の方は回答をお願いします。']
  if (names.length > 0) lines.push(names.map((name) => `${name}さん`).join('、'))
  if (poll.deadline) lines.push('', `締切: ${formatWallClock(poll.deadline, 'shortDate')}`)
  lines.push('', url)
  return lines.join('\n')
}
