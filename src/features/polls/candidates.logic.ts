// 日程調整の候補を選ぶ画面の計算（候補の足し引き、カレンダーに出す週）。
import { dayKey, formatWallClock } from '@/lib/wallclock'
import { buildCalendarWeeks, shiftMonth } from '@/features/shell/shell.logic'
import { MAX_OPTIONS } from './polls.logic'

export type Candidate = {
  key: number
  /** `2027-01-11` 形式 */
  day: string
  /** `19:00` 形式。欄を空にしている間は空文字 */
  time: string
  /** 編集のとき、保存されている日時（`2027-01-11T19:00` 形式）。時刻を変えたあとで、元に戻すために使う */
  origin?: string
}

/** 最初に入れておく開始時刻 */
export const DEFAULT_TIME = '19:00'

const nextKey = (list: Candidate[]) => Math.max(0, ...list.map((c) => c.key)) + 1

/** 日付の順に並べて足す。同じ日の中の並びは変えない（時刻を直している途中で、行が動かないようにする） */
function insert(list: Candidate[], items: Omit<Candidate, 'key'>[]): Candidate[] {
  const first = nextKey(list)
  const added = items.slice(0, Math.max(0, MAX_OPTIONS - list.length)).map((item, i) => ({ ...item, key: first + i }))
  return [...list, ...added].sort((a, b) => a.day.localeCompare(b.day))
}

const savedItem = (value: string) => ({ day: value.slice(0, 10), time: value.slice(11, 16), origin: value })

/** @param values `2027-01-11T19:00` 形式 */
export function toCandidates(values: string[]): Candidate[] {
  return insert([], values.map(savedItem))
}

/** 画面の準備が終わる前に、欄で直された時刻を取り込む */
export function adoptTimes(list: Candidate[], times: string[]): Candidate[] {
  return list.map((c, i) => ({ ...c, time: times[i] ?? c.time }))
}

export function toValues(list: Candidate[]): string[] {
  return list.map((c) => `${c.day}T${c.time}`)
}

/**
 * 日を押したとき。全部入っていれば外し、足りなければ足りない日だけを足す。曜日でまとめて押すときも同じ。
 * @param saved 編集のとき、保存されている候補。間違えて外した日を押し直したら、元の時刻で入れる（回答が消えない）
 */
export function toggleDays(list: Candidate[], days: string[], time: string, saved: string[] = []): Candidate[] {
  const chosen = new Set(list.map((c) => c.day))
  const missing = days.filter((day) => !chosen.has(day))
  if (missing.length === 0) return list.filter((c) => !days.includes(c.day))
  return insert(
    list,
    missing.flatMap((day) => {
      const before = saved.filter((value) => value.startsWith(day)).map(savedItem)
      return before.length > 0 ? before : [{ day, time }]
    })
  )
}

/** 1時間あと（その日にもう入っている時刻は飛ばす）。日をまたぐときは空にして、選んでもらう */
function hourLater(time: string, used: string[]): string {
  const [hour, minute] = time.split(':')
  if (!time || Number(hour) >= 23) return ''
  const next = `${String(Number(hour) + 1).padStart(2, '0')}:${minute}`
  return used.includes(next) ? hourLater(next, used) : next
}

/** 同じ日に、もう1つ時刻を足す */
export function addTime(list: Candidate[], key: number): Candidate[] {
  const at = list.findIndex((c) => c.key === key)
  if (at < 0 || list.length >= MAX_OPTIONS) return list
  const { day, time } = list[at]
  const used = list.filter((c) => c.day === day).map((c) => c.time)
  return [...list.slice(0, at + 1), { key: nextKey(list), day, time: hourLater(time, used) }, ...list.slice(at + 1)]
}

export function setTime(list: Candidate[], key: number, time: string): Candidate[] {
  return list.map((c) => (c.key === key ? { ...c, time } : c))
}

/** 時刻をそろえる候補か。1日に2つある日は、そろえると1つになってしまうので対象にしない */
function isUnaligned(list: Candidate[], candidate: Candidate, time: string): boolean {
  return candidate.time !== time && list.filter((c) => c.day === candidate.day).length === 1
}

export function countUnaligned(list: Candidate[], time: string): number {
  return list.filter((c) => isUnaligned(list, c, time)).length
}

/** 選んだ日の時刻を、全部そろえる */
export function alignTimes(list: Candidate[], time: string): Candidate[] {
  return list.map((c) => (isUnaligned(list, c, time) ? { ...c, time } : c))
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
  /** `2027-01-11T19:00` 形式 */
  value: string
  /** 答えた人の数 */
  count: number
}

/** 編集で外した（時刻を変えた）候補のうち、回答が付いているもの。保存すると、その回答は消える */
export function lostAnswers(answered: AnsweredOption[], list: Candidate[]): AnsweredOption[] {
  const left = new Set(toValues(list))
  return answered.filter((option) => option.count > 0 && !left.has(option.value))
}

/** 戻せるか。外した候補は、上限まであると戻せない */
export function canRestore(list: Candidate[], value: string): boolean {
  return list.length < MAX_OPTIONS || list.some((c) => c.origin === value)
}

/** 時刻を変えた候補は元の時刻に、外した候補は元の場所に戻す */
export function restore(list: Candidate[], value: string): Candidate[] {
  const item = savedItem(value)
  if (list.some((c) => c.origin === value)) return list.map((c) => (c.origin === value ? { ...c, time: item.time } : c))
  return insert(list, [item])
}

/** 予定のある日（`2027-01-11` → 「13:00 定期練習」の一覧）。候補を選ぶときに、重なりに気づくために出す */
export function busyDays(schedules: { title: string; date: Date | null }[]): Record<string, string[]> {
  const days: Record<string, string[]> = {}
  for (const { title, date } of schedules) {
    if (date) (days[dayKey(date)] ??= []).push(`${formatWallClock(date, 'time')} ${title}`)
  }
  return days
}
