// 日程調整の候補に付ける時間を選ぶ計算。先に何時間やるかを決め、その長さの「何時から何時」をボタンで選ぶ（いくつでも選べる）。
import { endOf, parseWallClock, toTimeInput } from '@/lib/wallclock'
import { isTimeRange, rangeProblem, type TimeRange } from './candidates.logic'

/** 「ほか」を選んだときの、ボタンの値 */
export const OTHER = 'other'

/** 手で入れる時間の1行 */
export type TypedRange = TimeRange & {
  key: number
  /** 「ほか」を押しただけで出た、まだ触っていない行 */
  isSuggested?: boolean
}

/** これから押す日に付ける時間。いくつでも選べて、日を押すと全部が入る */
export type TimePick = {
  /** 何時間やるか（分。`240` の形）。「ほか」なら OTHER で、始まりと終わりを手で入れる */
  length: string
  /** 押してあるボタンの始まり（`13:00`）。「ほか」のときは空 */
  starts: string[]
  /** 手で入れる行。長さを選んでいるときは始まりだけを使い、終わりは長さから決まる */
  typed: TypedRange[]
}

const MINUTE = 60_000
/** 長さのボタンに、いつも出すもの（分） */
const LENGTHS = [120, 180, 240, 300]
/** 始まりのボタンは、この間を時間幅で区切る（分） */
const DAY = { from: 9 * 60, to: 23 * 60 }
/** 区切る位置。同じ長さで使った時間があれば、それに合わせる */
const DEFAULT_START = '10:00'
/** 2時間で区切っても収まる数。1時間などの短い長さで、ボタンが並びすぎないようにする */
const MAX_STARTS = 7
const DEFAULT_RANGE: TimeRange = { start: '14:00', end: '18:00' }

const onSomeDay = (time: string) => (time ? parseWallClock(`2000-01-01T${time}`) : null)

/** 何分あるか。始まりか終わりが無ければ null */
function lengthOf({ start, end }: TimeRange): number | null {
  const from = onSomeDay(start)
  const to = from && endOf(from, end)
  return from && to ? (to.getTime() - from.getTime()) / MINUTE : null
}

/** `4時間`、`1時間30分` の表記 */
export function lengthLabel(minutes: number): string {
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60]
  return `${hours > 0 ? `${hours}時間` : ''}${rest > 0 ? `${rest}分` : ''}`
}

function withLength(start: string, minutes: number): TimeRange {
  const from = onSomeDay(start)
  return { start, end: from ? toTimeInput(new Date(from.getTime() + minutes * MINUTE)) : '' }
}

/** はじめに出す長さのもと。編集ならいまの候補、作るときは最後に使った時間（終わりの無いものは、長さが分からないので飛ばす） */
const firstRange = (own: TimeRange[], recent: TimeRange[]) => [...own, ...recent].find((range) => (lengthOf(range) ?? 0) > 0) ?? DEFAULT_RANGE

/** 長さのボタンに出すもの（分。短い順）。はじめに選ぶ長さがいつものものに無ければ足す */
export function lengthChoices(own: TimeRange[], recent: TimeRange[]): number[] {
  return [...new Set([...LENGTHS, lengthOf(firstRange(own, recent))!])].sort((a, b) => a - b)
}

/** はじめの形。長さだけを選んでおく（時間も選んでおくと、外し忘れたまま日を押して、余分な候補が入る） */
export function firstPick(own: TimeRange[], recent: TimeRange[]): TimePick {
  return { length: String(lengthOf(firstRange(own, recent))), starts: [], typed: [] }
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const timeOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** その長さの「何時から何時」のボタンに出すもの（早い順）。1日を時間幅で区切るので、すき間も重なりも無い（2時間なら 10〜12時、12〜14時…） */
export function startChoices(length: string, used: TimeRange[]): TimeRange[] {
  const minutes = Number(length)
  const base = minutesOf(used.find((range) => lengthOf(range) === minutes)?.start ?? DEFAULT_START)
  const before = Math.max(0, Math.floor((base - DAY.from) / minutes))
  const after = Math.max(0, Math.floor((DAY.to - base) / minutes) - 1)
  const starts = Array.from({ length: before + 1 + after }, (_, i) => base + (i - before) * minutes)
  // 多すぎるときは、使った時間から後ろを先に残す
  const from = Math.max(0, Math.min(before, starts.length - MAX_STARTS))
  return starts.slice(from, from + MAX_STARTS).map((start) => withLength(timeOf(start), minutes))
}

/** その行の時間。長さを選んでいるときは、終わりが長さから決まる */
export function typedRange(pick: TimePick, { start, end }: TypedRange): TimeRange {
  return pick.length === OTHER ? { start, end } : withLength(start, Number(pick.length))
}

/** いま選んでいる「何時から何時」（早い順）。ボタンと同じ時間を手で入れても、1つに数える。始まりが空の行は数えない */
export function pickedRanges(pick: TimePick): TimeRange[] {
  const typed = pick.typed.filter((row) => row.start !== '').map((row) => typedRange(pick, row))
  const ranges = [...pick.starts.map((start) => withLength(start, Number(pick.length))), ...typed]
  return ranges.filter((range, i) => ranges.findIndex((other) => other.start === range.start && other.end === range.end) === i).sort((a, b) => a.start.localeCompare(b.start))
}

/** 手で入れた行が、このままでは候補に入れられないなら、その理由 */
export function typedProblem(pick: TimePick, row: TypedRange): string | null {
  // 始まりが同じで終わりだけが違う候補は、同じ日に2つ入れられない
  const isRepeated = pick.typed.some((other) => other.key !== row.key && other.start === row.start && typedRange(pick, other).end !== typedRange(pick, row).end)
  return rangeProblem(typedRange(pick, row)) ?? (isRepeated ? '同じ時刻から始まる時間が、もう1つあります' : null)
}

/** 日を押せるか。時間を1つも選んでいないときと、直す所が残っているときは押せない */
export const isReady = (pick: TimePick) => pickedRanges(pick).length > 0 && pick.typed.every((row) => typedProblem(pick, row) === null)

/** ボタンを押す。もう一度押すと外れる */
export function toggleStart(pick: TimePick, start: string): TimePick {
  return { ...pick, starts: pick.starts.includes(start) ? pick.starts.filter((other) => other !== start) : [...pick.starts, start] }
}

const withKeys = (ranges: TimeRange[]): TypedRange[] => ranges.map(({ start, end }, key) => ({ key, start, end }))

/**
 * 長さを選び直す。ボタンで選んだ時間は、その始まりが入る区切りに変わる。入る区切りが無いものと、手で入れた始まりは変えない。
 * 「ほか」にすると、いま選んでいる時間が、始まりと終わりを直せる行になる。何も選んでいなければ見本を1行出し、触らずに長さへ戻したら無かったことにする
 */
export function chooseLength(pick: TimePick, length: string, used: TimeRange[]): TimePick {
  if (length === OTHER) {
    const chosen = pickedRanges(pick)
    const suggested = withKeys(startChoices(pick.length, used).slice(0, 1)).map((row) => ({ ...row, isSuggested: true }))
    return { length, starts: [], typed: chosen.length > 0 ? withKeys(chosen) : suggested }
  }
  const buttons = startChoices(length, used).map((choice) => choice.start)
  const sectionOf = (start: string) => buttons.find((button) => button <= start && minutesOf(start) < minutesOf(button) + Number(length))
  const moved = [
    ...pick.starts.map((start) => ({ start, button: sectionOf(start) })),
    ...pick.typed.filter((row) => !row.isSuggested).map(({ start }) => ({ start, button: buttons.find((button) => button === start) })),
  ]
  return {
    length,
    starts: [...new Set(moved.flatMap(({ button }) => button ?? []))],
    typed: withKeys(moved.filter(({ button }) => button === undefined).map(({ start }) => withLength(start, Number(length)))),
  }
}

/** 手で入れる行を足す。はじめの時刻は、いま選んでいるいちばん遅いものの1時間あとから、まだ無い時刻 */
export function addTyped(pick: TimePick, used: TimeRange[]): TimePick {
  const buttons = pick.length === OTHER ? [] : startChoices(pick.length, used)
  const chosen = pickedRanges(pick)
  const last = chosen.at(-1) ?? buttons[0] ?? DEFAULT_RANGE
  const taken = [...buttons, ...chosen].map((range) => range.start)
  const later = Array.from({ length: 24 }, (_, i) => withLength(last.start, (i + 1) * 60).end)
  const start = later.find((time) => !taken.includes(time)) ?? last.start
  // 直している途中の行からは、長さを写さない
  const minutes = rangeProblem(last) === null ? lengthOf(last) : null
  const key = Math.max(-1, ...pick.typed.map((row) => row.key)) + 1
  return { ...pick, typed: [...pick.typed.map((row) => ({ ...row, isSuggested: false })), { key, ...(minutes === null ? { start, end: '' } : withLength(start, minutes)) }] }
}

export function changeTyped(pick: TimePick, key: number, range: TimeRange): TimePick {
  return { ...pick, typed: pick.typed.map((row) => (row.key === key ? { key, start: range.start, end: range.end } : row)) }
}

export function removeTyped(pick: TimePick, key: number): TimePick {
  return { ...pick, typed: pick.typed.filter((row) => row.key !== key) }
}

/** 端末から読んだ、選んでいる時間を確かめる。形が違えば null */
export function parsePick(raw: unknown): TimePick | null {
  const { length, starts, typed } = (raw ?? {}) as Partial<Record<keyof TimePick, unknown>>
  if (typeof length !== 'string' || !(length === OTHER || /^[1-9]\d{0,3}$/.test(length))) return null
  if (!Array.isArray(starts) || !starts.every((start) => start !== '' && isTimeRange({ start, end: '' }))) return null
  if (!Array.isArray(typed) || !typed.every(isTimeRange)) return null
  return { length, starts, typed: (typed as TypedRange[]).map(({ start, end, isSuggested }, key) => ({ key, start, end, ...(isSuggested === true && { isSuggested }) })) }
}
