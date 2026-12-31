// 日程調整の候補を選ぶ画面の計算（候補の足し引き、カレンダーに出す週）。
import { dayKey, endOf, formatPeriod, parseWallClock } from '@/lib/wallclock'
import { endTimeProblem } from '@/features/schedule/end-time.logic'
import { buildCalendarWeeks, shiftMonth } from '@/features/shell/shell.logic'
import { MAX_OPTIONS } from './polls.logic'

/** 「何時から何時」（どちらも `13:00` 形式）。終わりは、決めないときは空文字。始まりも、欄を空にしている間は空文字 */
export type TimeRange = { start: string; end: string }

export type Candidate = TimeRange & {
  key: number
  /** `2027-01-11` 形式 */
  day: string
  /** 編集のとき、保存されている候補（periodValue の形）。時刻を変えたあとで、元に戻すために使う */
  origin?: string
}

const isSameRange = (a: TimeRange, b: TimeRange) => a.start === b.start && a.end === b.end

/** 時刻だけを比べたり書いたりするために、仮の日を付ける。空なら null（日付だけの値は、0:00 と読まれてしまう） */
const onSomeDay = (time: string) => (time ? parseWallClock(`2000-01-01T${time}`) : null)

/** `13:00〜17:00` の表記。始まりが空のときは、空文字 */
export function rangeLabel({ start, end }: TimeRange): string {
  const from = onSomeDay(start)
  return from ? formatPeriod(from, endOf(from, end), 'time') : ''
}

/** 候補に入れられない時間なら、その理由 */
export function rangeProblem({ start, end }: TimeRange): string | null {
  const from = onSomeDay(start)
  return from ? endTimeProblem(from, end) : '始まりの時刻を入れてください'
}

/** periodValue の形から、時刻だけを取り出す */
const rangeOf = (value: string): TimeRange => ({ start: value.slice(11, 16), end: value.slice(17) })
const savedItem = (value: string) => ({ day: value.slice(0, 10), ...rangeOf(value), origin: value })

/** 最近の候補（periodValue の形）で使った時間 */
export const usedRanges = (recent: string[]) => recent.map(rangeOf)

const nextKey = (list: Candidate[]) => Math.max(0, ...list.map((c) => c.key)) + 1

/** 日時の順に並べて足す */
function insert(list: Candidate[], items: Omit<Candidate, 'key'>[]): Candidate[] {
  const first = nextKey(list)
  const added = items.slice(0, Math.max(0, MAX_OPTIONS - list.length)).map((item, i) => ({ ...item, key: first + i }))
  return [...list, ...added].sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start))
}

/** @param values periodValue の形 */
export function toCandidates(values: string[]): Candidate[] {
  return insert([], values.map(savedItem))
}

const isTime = (value: unknown): value is string => typeof value === 'string' && (value === '' || onSomeDay(value) !== null)
/** 端末から読んだ値が、時間の形か（直している途中の、時刻が空のものも通す） */
export const isTimeRange = (value: unknown): value is TimeRange => typeof value === 'object' && value !== null && 'start' in value && 'end' in value && isTime(value.start) && isTime(value.end)

/** 端末から読んだ候補を確かめる。形が違えば null */
export function parseCandidates(raw: unknown): Candidate[] | null {
  if (!Array.isArray(raw) || !raw.every((item) => isTimeRange(item) && 'day' in item && typeof item.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.day) && parseWallClock(item.day))) return null
  return raw.slice(0, MAX_OPTIONS).map(({ day, start, end, origin }: Candidate, i) => ({ key: i + 1, day, start, end, ...(typeof origin === 'string' && { origin }) }))
}

export function toValues(list: Candidate[]): string[] {
  return list.map((c) => `${c.day}T${c.start}${c.end ? `/${c.end}` : ''}`)
}

/** その日に、その時間の候補があるか */
export const hasRange = (list: Candidate[], day: string, range: TimeRange) => list.some((c) => c.day === day && isSameRange(c, range))

const hasStart = (list: Candidate[], day: string, { start }: TimeRange) => list.some((c) => c.day === day && c.start === start)

/** 押すと外れるか。まとめて押すときは、1日だけ終わりを直した日があっても、残りに入っていれば外れる */
export function areChosen(list: Candidate[], days: string[], range: TimeRange): boolean {
  const has = days.length === 1 ? hasRange : hasStart
  return days.every((day) => has(list, day, range)) && days.some((day) => hasRange(list, day, range))
}

/**
 * 1つの時間を入れる・外す。その時間の候補が全部の日に入っていれば外し、足りなければ足りない日だけに足す。曜日でまとめて押すときも同じ。
 * 同じ始まりで終わりだけが違う候補があれば、2つは並べられないので足さない。足す日が無ければ終わりを直し、足す日があれば、1日だけ直してあるものをそのまま残す。
 * @param saved 編集のとき、保存されている候補。間違えて外した日を押し直しても、元に戻せるようにする
 */
export function toggleDays(list: Candidate[], days: string[], range: TimeRange, saved: string[] = []): Candidate[] {
  if (areChosen(list, days, range)) return list.filter((c) => !(days.includes(c.day) && isSameRange(c, range)))
  const missing = days.filter((day) => !hasStart(list, day, range))
  if (missing.length === 0) return list.map((c) => (days.includes(c.day) && c.start === range.start ? { ...c, end: range.end } : c))
  return insert(
    list,
    missing.map((day) => ({ day, start: range.start, end: range.end, origin: unusedOrigin(list, saved, `${day}T${range.start}`) }))
  )
}

/** 同じ日時から始まる、保存されている候補。時刻を変えただけでまだ並んでいる候補のものは、使わない（戻すときに2つとも同じ時刻になる） */
const unusedOrigin = (list: Candidate[], saved: string[], start: string) => saved.find((value) => startOf(value) === start && !list.some((c) => c.origin === value))

/** 選んでいる時間が、押す日に全部入っているか。1日だけ終わりを直した時間があっても、残りに入っていれば、入っているとみなす */
export function areAllChosen(list: Candidate[], days: string[], ranges: TimeRange[]): boolean {
  return ranges.every((range) => days.every((day) => hasStart(list, day, range))) && ranges.some((range) => days.some((day) => hasRange(list, day, range)))
}

/** その日に、まだ入っていない時間 */
const lackingRanges = (list: Candidate[], day: string, ranges: TimeRange[]) => ranges.filter((range) => !hasStart(list, day, range))

/**
 * 日を押したとき。選んでいる時間が全部入っていれば外し、足りなければ足りない時間だけを足す。
 * 足す時間があるときは、同じ始まりで終わりだけを直した候補を、そのまま残す（ほかの時間を足すついでに、終わりが変わらないようにする）。
 * 足すのは、渡された日の順（画面は、早い順に渡す）。その日に足りない時間が、上限までに全部は入らなくなったら、そこで止める（時間が欠けた日を作らない）
 */
export function toggleRanges(list: Candidate[], days: string[], ranges: TimeRange[], saved: string[] = []): Candidate[] {
  if (areAllChosen(list, days, ranges)) return list.filter((c) => !(days.includes(c.day) && ranges.some((range) => isSameRange(c, range))))
  if (days.every((day) => lackingRanges(list, day, ranges).length === 0)) return ranges.reduce((next, range) => toggleDays(next, days, range, saved), list)
  let next = list
  for (const day of days) {
    const lacking = lackingRanges(list, day, ranges)
    if (next.length + lacking.length > MAX_OPTIONS) break
    next = lacking.reduce((filled, range) => toggleDays(filled, [day], range, saved), next)
  }
  return next
}

/**
 * 日を押しても、足せないか。上限まで入っているときと、その日に足りない時間が全部は入らないとき。
 * 全部入っている日は、押すと外れるので、足せないとは言わない
 */
export function isFullFor(list: Candidate[], days: string[], ranges: TimeRange[]): boolean {
  if (areAllChosen(list, days, ranges)) return false
  const first = days.map((day) => lackingRanges(list, day, ranges).length).find((count) => count > 0) ?? 0
  return list.length + Math.max(1, first) > MAX_OPTIONS
}

/** その候補だけ、時間を変える。並びは変えない（時刻を直している途中で、行が動かないようにする） */
export function setRange(list: Candidate[], key: number, range: TimeRange): Candidate[] {
  return list.map((c) => (c.key === key ? { ...c, start: range.start, end: range.end } : c))
}

/** このままでは保存できない候補なら、その理由 */
export function candidateProblem(list: Candidate[], candidate: Candidate): string | null {
  const isRepeated = list.some((c) => c.key !== candidate.key && c.day === candidate.day && c.start === candidate.start)
  return rangeProblem(candidate) ?? (isRepeated ? '同じ時刻から始まる候補が、もう1つあります' : null)
}

type VisibleMonth = { month: string; weeks: ReturnType<typeof buildCalendarWeeks> }

/** 残りの週がこれ以下なら、来月も続けて出す（いつ開いても、1か月ほど先まで押せるようにする） */
const FEW_WEEKS = 3

/**
 * カレンダーに出す月と週。過ぎた週は出さない。
 * @param month `2027-01` 形式
 * @param today `2027-01-11` 形式
 */
export function visibleMonths(month: string, today: string): VisibleMonth[] {
  const weeks = buildCalendarWeeks(month).filter((week) => week.some((cell) => cell && cell.key >= today))
  const next = shiftMonth(month, 1)
  return weeks.length > FEW_WEEKS
    ? [{ month, weeks }]
    : [
        { month, weeks },
        { month: next, weeks: buildCalendarWeeks(next) },
      ]
}

/** 出ている月の、その曜日の日（今日から後ろ） */
export function daysOfWeekday(months: VisibleMonth[], weekday: number, today: string): string[] {
  return months.flatMap((m) => m.weeks.flatMap((week) => week[weekday]?.key ?? [])).filter((day) => day >= today)
}

export type AnsweredOption = {
  /** periodValue の形 */
  value: string
  /** 答えた人の数 */
  count: number
}

/** 始まりの日時（`2027-01-11T19:00`）。回答は、これで見分ける */
const startOf = (value: string) => value.slice(0, 16)

/** 編集で外した（始まりを変えた）候補のうち、回答が付いているもの。保存すると、その回答は消える。終わりだけを変えた候補は、回答が残る */
export function lostAnswers(answered: AnsweredOption[], list: Candidate[]): AnsweredOption[] {
  const left = new Set(toValues(list).map(startOf))
  return answered.filter((option) => option.count > 0 && !left.has(startOf(option.value)))
}

/** 戻せるか。外した候補は、上限まであると戻せない */
export function canRestore(list: Candidate[], value: string): boolean {
  return list.length < MAX_OPTIONS || list.some((c) => c.origin === value)
}

/** 時刻を変えた候補は元の時刻に、外した候補は元の場所に戻す */
export function restore(list: Candidate[], value: string): Candidate[] {
  const item = savedItem(value)
  if (list.some((c) => c.origin === value)) return list.map((c) => (c.origin === value ? { ...c, start: item.start, end: item.end } : c))
  return insert(list, [item])
}

/** 予定のある日（`2027-01-11` → 「13:00〜17:00 定期練習」の一覧）。候補を選ぶときに、重なりに気づくために出す */
export function busyDays(schedules: { title: string; date: Date | null; endsAt: Date | null }[]): Record<string, string[]> {
  const days: Record<string, string[]> = {}
  for (const { title, date, endsAt } of schedules) {
    if (date) (days[dayKey(date)] ??= []).push(`${formatPeriod(date, endsAt, 'time')} ${title}`)
  }
  return days
}
