// 日程調整の候補に付ける時間を選ぶ計算。先に何時間やるかを決め、その長さの「何時から何時」をボタンで選ぶ。
import { endOf, parseWallClock, toTimeInput } from '@/lib/wallclock'
import type { TimeRange } from './candidates.logic'

/** 「ほか」「ほかの時間」を選んだときの、ボタンの値 */
export const OTHER = 'other'

export type TimePick = {
  /** 何時間やるか（分。`240` の形）。「ほか」なら OTHER で、始まりと終わりを手で入れる */
  length: string
  /** 始まり（`13:00`）。「ほかの時間」なら OTHER で、始まりだけを手で入れる */
  start: string
  /** 手で入れる欄の中身 */
  other: TimeRange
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

/** はじめに選んでおく時間。編集ならいまの候補、作るときは最後に使った時間（終わりの無いものは飛ばす） */
const firstRange = (own: TimeRange[], recent: TimeRange[]) => own[0] ?? recent.find((range) => lengthOf(range) !== null) ?? DEFAULT_RANGE

/** 長さのボタンに出すもの（分。短い順）。はじめに選ぶ長さがいつものものに無ければ足す */
export function lengthChoices(own: TimeRange[], recent: TimeRange[]): number[] {
  const first = lengthOf(firstRange(own, recent))
  return [...new Set([...LENGTHS, ...(first ? [first] : [])])].sort((a, b) => a - b)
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

/** いま選んでいる「何時から何時」 */
export function pickedRange({ length, start, other }: TimePick): TimeRange {
  if (length === OTHER) return other
  return withLength(start === OTHER ? other.start : start, Number(length))
}

export function firstPick(own: TimeRange[], recent: TimeRange[]): TimePick {
  const range = firstRange(own, recent)
  const minutes = lengthOf(range)
  return { length: minutes ? String(minutes) : OTHER, start: range.start, other: range }
}

/** 長さを選び直す。始まりは、いまの始まりが入る区切りに合わせる。入る区切りが無いときと、手で入れた始まりは変えない */
export function chooseLength(pick: TimePick, length: string, used: TimeRange[]): TimePick {
  const range = pickedRange(pick)
  if (length === OTHER) return { ...pick, length, other: range }
  const starts = startChoices(length, used).map((choice) => choice.start)
  const typed = pick.length === OTHER || pick.start === OTHER
  if (typed) return { length, start: starts.includes(range.start) ? range.start : OTHER, other: range }
  const from = minutesOf(range.start)
  return { length, start: starts.find((start) => minutesOf(start) <= from && from < minutesOf(start) + Number(length)) ?? OTHER, other: range }
}

export function chooseStart(pick: TimePick, start: string): TimePick {
  // 「ほかの時間」の欄は、いままで選んでいた時間から直し始める
  return { ...pick, start, other: start === OTHER ? pickedRange(pick) : pick.other }
}
