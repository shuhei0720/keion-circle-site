// 予約サイトの答えを、空き（何時に始めれば、何時まで使えるか）にそろえる。形が変わっていたら例外を投げる。
import { addDays, dayKey, parseWallClock } from '@/lib/wallclock'
import type { Opening } from './studios.types'

const SLOT = 30
const DAY = 24 * 60
/** 翌日の朝6時までを、その日の続きとして見る */
const LAST = DAY + 6 * 60
/** どちらのサイトも、1時間から予約できる */
const SHORTEST = 60

/** 始める時刻ごとの予約できる終わりを、空きにまとめる（早い順）。同じ始まりなら、いちばん長く使えるものを残す */
function tidy(bookable: { from: number; end: number }[]): Opening[] {
  const byStart = new Map<number, Set<number>>()
  for (const { from, end } of bookable) if (end - from >= SHORTEST) byStart.set(from, (byStart.get(from) ?? new Set()).add(end))
  return [...byStart]
    .map(([from, set]) => {
      const ends = [...set].sort((a, b) => a - b)
      const skips = ends.some((end, i) => end - (ends[i - 1] ?? from) > 60)
      return { from, to: ends.at(-1)!, ...(skips ? { ends } : {}) }
    })
    .sort((a, b) => a.from - b.from)
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

export type StudiolPage = {
  /** 空きを聞くときに付ける、そのページの印 */
  token: string
  /** 部屋ごとの、始められる時刻。`0` は毎時0分だけ、`30` は毎時30分だけ、`60` はどちらでも。見ない部屋は `skip` */
  timings: Map<number, string>
}

/** スタジオルの店のページ */
export function parseStudiolPage(html: string, skipRooms: number[] = []): StudiolPage {
  const token = /'_token'\s*:\s*'([^']+)'/.exec(html)?.[1]
  const timings = new Map([...html.matchAll(/room-id="(\d+)" startTime="(\d+)"/g)].map((m) => [Number(m[1]), m[2]]))
  if (!token || timings.size === 0 || [...timings.values()].some((timing) => !['0', '30', '60'].includes(timing))) throw new Error('studiol page changed')
  for (const room of skipRooms) timings.set(room, 'skip')
  return { token, timings }
}

/**
 * スタジオルの空き。空いている30分ごとの枠が、部屋の番号と一緒に並ぶ。埋まっている枠は入っていない
 * @param rooms 見る部屋と、その始められる時刻
 */
export function parseStudiolSlots(json: unknown, day: string, rooms: Map<number, string>): Opening[] {
  if (!Array.isArray(json)) throw new Error('studiol slots changed')
  const next = dayKey(addDays(parseWallClock(`${day}T00:00`)!, 1))
  // 枠はあるのに、店のページのどの部屋とも合わない
  if (json.length > 0 && !json.some((slot) => rooms.has(slot?.roomId))) throw new Error('studiol slots changed')
  const free = new Map<number, Set<number>>()
  for (const slot of json as { roomId?: unknown; start?: unknown; className?: unknown }[]) {
    if (typeof slot?.roomId !== 'number' || typeof slot.start !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:/.test(slot.start)) throw new Error('studiol slots changed')
    // 「sche-limit」は、空いていても選べない枠
    if (!rooms.has(slot.roomId) || String(slot.className).includes('sche-limit')) continue
    const [date, time] = slot.start.split(' ')
    if (date !== day && date !== next) continue
    const at = minutesOf(time) + (date === next ? DAY : 0)
    if (at < LAST) free.set(slot.roomId, (free.get(slot.roomId) ?? new Set()).add(at))
  }
  return tidy(
    [...free].flatMap(([room, slots]) =>
      [...slots]
        .filter((at) => rooms.get(room) === '60' || String(at % 60) === rooms.get(room))
        .flatMap((from) => {
          // 予約は1時間ごと。半端な30分は使えない
          const ends = []
          for (let at = from; slots.has(at) && slots.has(at + SLOT); at += 60) ends.push({ from, end: at + 60 })
          return ends
        }),
    ),
  )
}

/** スタジオ246 の空き。始める時刻ごとに、続けて使える時間（`1,2,3`）が書いてある。「電話」の枠（`tel`。始まる直前は `past_tel`）は、サイトからは予約できないので空きに入れない */
export function parse246Table(html: string, day: string): Opening[] {
  const cells = [...html.matchAll(/data-date='([\d-]+)' data-time='(\d\d:\d\d)' data-possible_times='([\d,.]*)' state='(\w+)'/g)].filter((cell) => cell[1] === day)
  if (cells.length === 0 || cells.some((cell) => !['posi', 'full', 'tel', 'past_tel'].includes(cell[4]))) throw new Error('246 table changed')
  return tidy(
    cells
      .filter((cell) => cell[4] === 'posi' && cell[3])
      .flatMap(([, , time, hours]) => {
        const from = minutesOf(time)
        return hours.split(',').map((length) => ({ from, end: Math.min(LAST, from + Number(length) * 60) }))
      }),
  )
}
