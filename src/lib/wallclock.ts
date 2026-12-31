/**
 * 予定の日時（壁時計時刻）を扱う。
 *
 * ActivitySchedule.date / Event.date / PollOption.startsAt / それぞれの endsAt / Poll.deadline は、
 * 「日本時刻の数字を、そのまま UTC として保存」している（19:00 開始の予定は 19:00Z で入っている）。
 * 本番の既存データがこの形なので、意味を変えずに使い続ける。
 *
 * そのため、これらの値は必ずこのファイルの関数で読み書きする。
 * `new Date(入力文字列)` や `toLocaleString()` を直接使うと、実行環境のタイムゾーンによって 9 時間ずれる。
 *
 * 作成日時（createdAt など）は本来の時刻で保存されている。表示するときは `instantToWallClock` で変換してから整形する。
 *
 * 現在時刻の決まり: 関数に渡す `now` は、どこでも「本来の時刻」（`new Date()`）にする。
 * 予定の日時との比較は、このファイルの isPastDay / daysUntil / hasPassed / happenedWithinDays で行う（中で日本時刻に直す）。
 * 呼び出し側で `instantToWallClock(new Date())` を作って渡すと、二重に 9 時間進んでしまう。
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
export const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const

type WallClockStyle = 'full' | 'date' | 'short' | 'shortDate' | 'slash' | 'slashDate' | 'dots' | 'time'

const pad = (n: number) => String(n).padStart(2, '0')

/** 入力欄の値（`2027-01-11T18:00`）を保存用の値にする。読めない文字列は null */
export function parseWallClock(input: string | null | undefined): Date | null {
  if (!input) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(input.trim())
  if (!m) return null
  const [year, month, day, hour, minute, second] = m.slice(1).map((v) => (v === undefined ? 0 : Number(v)))
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  // 2月30日のような存在しない日付は、繰り上がって別の日になるので弾く
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  if (hour > 23 || minute > 59 || second > 59) return null
  return date
}

/** 保存されている値を、入力欄（datetime-local）の値にする */
export function toWallClockInput(date: Date): string {
  return `${dayKey(date)}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
}

/** 保存されている値を、入力欄（time）の値にする。無ければ空 */
export const toTimeInput = (date: Date | null): string => (date ? toWallClockInput(date).slice(11) : '')

/** `2027-01-11` 形式の日付 */
export function dayKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

/** `2027-01` 形式の年月 */
export function monthKey(date: Date): string {
  return dayKey(date).slice(0, 7)
}

/** 日本語の表記にする */
export function formatWallClock(date: Date, style: WallClockStyle = 'full'): string {
  const y = date.getUTCFullYear()
  const mo = date.getUTCMonth() + 1
  const d = date.getUTCDate()
  const w = WEEKDAYS[date.getUTCDay()]
  const time = `${date.getUTCHours()}:${pad(date.getUTCMinutes())}`
  switch (style) {
    case 'full':
      return `${y}年${mo}月${d}日(${w}) ${time}`
    case 'date':
      return `${y}年${mo}月${d}日(${w})`
    case 'short':
      return `${mo}月${d}日(${w}) ${time}`
    case 'shortDate':
      return `${mo}月${d}日(${w})`
    // 幅の狭い表に並べるとき
    case 'slash':
      return `${mo}/${d}(${w}) ${time}`
    case 'slashDate':
      return `${mo}/${d}(${w})`
    // 画像の中など、数字だけで短く書くとき
    case 'dots':
      return `${y}.${mo}.${d}`
    case 'time':
      return time
  }
}

/**
 * 「何時から何時」の表記にする。終わりが無ければ、始まりだけ。次の日に終わるなら「22:00〜翌1:00」
 * @param style 始まりの表記
 */
export function formatPeriod(start: Date, end: Date | null, style: 'full' | 'short' | 'slash' | 'time' = 'full'): string {
  const from = formatWallClock(start, style)
  if (!end) return from
  return `${from}〜${dayKey(end) === dayKey(start) ? '' : '翌'}${formatWallClock(end, 'time')}`
}

/** 始まりの日時と、終わりの時刻（`17:00`）から、終わりの日時を作る。始まりより早い時刻は、次の日とみなす。読めない時刻は null */
export function endOf(start: Date, time: string): Date | null {
  const end = /^\d{2}:\d{2}(:\d{2})?$/.test(time) ? parseWallClock(`${dayKey(start)}T${time.slice(0, 5)}`) : null
  return end && end.getTime() < start.getTime() ? addDays(end, 1) : end
}

/** 本来の時刻（createdAt、現在時刻など）を、壁時計時刻に直す */
export function instantToWallClock(instant: Date): Date {
  return new Date(instant.getTime() + JST_OFFSET_MS)
}

/** 壁時計時刻を、本来の時刻に直す（カレンダー連携など、外部へ渡すとき） */
export function wallClockToInstant(date: Date): Date {
  return new Date(date.getTime() - JST_OFFSET_MS)
}

/** 本来の時刻（createdAt など）を日本語の表記にする */
export function formatInstant(instant: Date, style: WallClockStyle = 'full'): string {
  return formatWallClock(instantToWallClock(instant), style)
}

/** その日の 0:00（壁時計時刻） */
export function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

/** days 日後の同じ時刻 */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS)
}

/**
 * 予定の日が、今日より前か（日付単位。当日は false）。
 * @param date 予定の日時（壁時計時刻）
 * @param now 現在の本来の時刻
 */
export function isPastDay(date: Date, now: Date): boolean {
  // 日付の文字（dayKey）では比べない。年が4桁でない日付（打ち違えた「0227年」）で、順番が狂う
  return startOfDay(date).getTime() < startOfDay(instantToWallClock(now)).getTime()
}

/** 予定の年が、今年より前か */
export function isPastYear(date: Date, now: Date): boolean {
  return date.getUTCFullYear() < instantToWallClock(now).getUTCFullYear()
}

/** 今日から数えて何日後の予定か（日付単位。当日は 0、過ぎていれば負の数） */
export function daysUntil(date: Date, now: Date): number {
  return Math.round((startOfDay(date).getTime() - startOfDay(instantToWallClock(now)).getTime()) / DAY_MS)
}

/**
 * 予定の時刻を過ぎたか。
 * @param date 予定の日時（壁時計時刻）
 * @param now 現在の本来の時刻
 */
export function hasPassed(date: Date, now: Date): boolean {
  return date.getTime() <= instantToWallClock(now).getTime()
}

/**
 * 予定の日時が、いまから days 日前より新しいか（ちょうど days 日前は含む）。
 * @param date 予定の日時（壁時計時刻）
 * @param now 現在の本来の時刻
 */
export function happenedWithinDays(date: Date, now: Date, days: number): boolean {
  return date.getTime() >= instantToWallClock(now).getTime() - days * DAY_MS
}
