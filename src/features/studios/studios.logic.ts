// スタジオを探す計算と、選んだ時間の空きの見せ方。
import { evenWidth } from '@/lib/text'
import { dayKey, startOfDay } from '@/lib/wallclock'
import { STUDIOS } from './studio-list'
import type { Opening, Studio, WantedTime } from './studios.types'

/** いつもの店の上限。並ぶほど、予約サイトを読む回数が増える */
export const MAX_USUAL = 6

const DAY = 24 * 60
/** 予約サイトから読むのは、翌日の朝6時まで（openings.logic.ts） */
const LAST = DAY + 6 * 60
/** 前かあとに空きが無いとき、短い空きを探す幅 */
const AROUND = 2 * 60
/** これより前は前の日の夜。朝からの練習に「0:00〜2:00」を並べない */
const MORNING = 6 * 60
/** 札に「ずらせば空き」と出すのは、このずれまで */
const SHIFT = 60

/** 表記のゆれ。左の言葉でも、右の店が見つかる */
const SPELLINGS: [string, string][] = [
  ['難波', 'なんば'],
  ['三ノ宮', '三宮'],
  ['四つ橋', '四ツ橋'],
  ['アメリカ村', 'アメ村'],
  ['天六', '天神橋筋六丁目'],
  ['中百舌鳥', 'なかもず'],
  ['しんさいばし', '心斎橋'],
  ['うめだ', '梅田'],
  ['じゅうそう', '十三'],
  ['てんのうじ', '天王寺'],
  ['えさか', '江坂'],
  ['さんのみや', '三宮'],
  ['きょうばし', '京橋'],
  ['ベーオン', 'ベースオントップ'],
]

const toKatakana = (text: string) => text.replace(/[ぁ-ゖ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) + 0x60))
/** 全角と半角、大文字と小文字、ひらがなとカタカナ、空白の違いを無くす */
const plain = (text: string) => toKatakana(evenWidth(text).toLowerCase()).replace(/[\s・'’]/g, '')
/** 言い換えの表を、比べる形にしたもの（探すたびに作り直さない） */
const PLAIN_SPELLINGS = SPELLINGS.map(([from, to]) => [plain(from), plain(to)] as const)
const searchKey = (text: string) => PLAIN_SPELLINGS.reduce((key, [from, to]) => key.replaceAll(from, to), plain(text)).replace(/駅$/, '')

/** 探す言葉は、ここまでを読む。駅名と店の名前には十分で、何万語も送られても時間を使わない */
const MAX_QUERY = 100
const MAX_WORDS = 10
/** 探す言葉を、空白で分けて、比べる形にする（同じ言葉は1つにする） */
const studioWords = (query: string) => [...new Set(query.trim().slice(0, MAX_QUERY).split(/[\s　]+/).map(searchKey).filter(Boolean))].slice(0, MAX_WORDS)

export const findStudio = (id: unknown): Studio | null => STUDIOS.find((studio) => studio.id === id) ?? null

/** 駅名か店の名前で探す。打ったとおりの駅（「大阪」なら、新大阪より大阪）が先で、あとは駅に近い順（距離の分からない店は後ろ） */
export function searchStudios(query: string): Studio[] {
  const words = studioWords(query)
  if (words.length === 0) return []
  const found = STUDIOS.filter((studio) => {
    const text = [studio.name, ...studio.near.map(({ station }) => station)].map(plain).join('\n')
    return words.every((word) => text.includes(word))
  })
  /** 小さいほど先。打ったとおりの駅でなければ、どの距離よりも後ろにする */
  const order = (studio: Studio) => {
    const near = nearestStation(studio, query)
    return (near && words.includes(plain(near.station)) ? 0 : 1000) + (near?.minutes ?? 999)
  }
  return found.map((studio) => ({ studio, order: order(studio) })).sort((a, b) => a.order - b.order).map(({ studio }) => studio)
}

/** 探した駅。駅名で探していなければ、いちばん近い駅 */
export function nearestStation(studio: Studio, query: string): Studio['near'][number] | null {
  const words = studioWords(query)
  const named = (matches: (station: string, word: string) => boolean) => studio.near.find(({ station }) => words.some((word) => matches(plain(station), word)))
  return named((station, word) => station === word) ?? named((station, word) => station.includes(word)) ?? studio.near[0] ?? null
}

/** 場所の欄に書いた名前が、この店を指しているか（「ベースオントップ 心斎橋」「ベースオントップ 心斎橋店 3st」など） */
export const isSameStudio = (place: string, studio: Pick<Studio, 'name'>) => searchKey(place).startsWith(searchKey(studio.name).replace(/店$/, ''))

/** 前に付けた、その店の地図の URL。無ければ空 */
export const mapUrlOf = (places: readonly { name: string; url: string | null }[], studioName: string) => places.find(({ name, url }) => url && isSameStudio(name, { name: studioName }))?.url ?? ''

/** 予約ページ。日を開けるサイトでは、その日で開く */
export function bookingUrl(studio: Studio, day: string): string {
  return studio.site === '246' ? `https://www.studio246.net/reserve/?si=${studio.no}&ymd=${day}` : `https://studi-ol.com/shop/${studio.no}`
}

/** 一覧にある店の、予約ページの URL か。AI の返事で、リンクにしてよいかを決める */
export function isBookingUrl(href: string): boolean {
  const day = /&ymd=(\d{4}-\d{2}-\d{2})$/.exec(href)?.[1] ?? '（日付なし）'
  return STUDIOS.some((studio) => bookingUrl(studio, day) === href)
}

/** `13:00`、`翌1:00` の表記 */
const clock = (minutes: number) => `${minutes >= DAY ? '翌' : ''}${Math.floor((minutes % DAY) / 60)}:${String(minutes % 60).padStart(2, '0')}`
/** `13:00〜16:00` の表記。始まりが翌日なら、終わりの「翌」は略す */
const period = (from: number, to: number) => `${clock(from)}〜${from >= DAY ? clock(to).slice(1) : clock(to)}`

/** 予約サイトの1日が始まる時刻。スタジオ246 は朝7時からで、それより前は前の日の続きに入っている */
const opensAt = (studio: Studio) => (studio.site === '246' ? 7 * 60 : 0)

/** その時間の空きが、その日の分を読めば分かるか */
export const canTell = (studio: Studio, wanted: WantedTime) => wanted.from >= opensAt(studio) && wanted.to <= LAST

/** 終わりが決まっていないときは、カレンダーに入れる長さと同じ2時間として調べる */
const UNKNOWN_LENGTH = 120

/** 日時の候補を、空きを調べる時間にする */
export function wantedTime(startsAt: Date, endsAt: Date | null): WantedTime {
  const from = (startsAt.getTime() - startOfDay(startsAt).getTime()) / 60_000
  return { day: dayKey(startsAt), from, to: from + (endsAt ? (endsAt.getTime() - startsAt.getTime()) / 60_000 : UNKNOWN_LENGTH) }
}

/** `from` から `length` 分、ちょうど借りられるか。予約は1時間ごとなので、半端な分は切り上げる */
const canBook = ({ from, to, ends }: Opening, length: number) => to >= from + length && (ends ?? [from + length]).some((end) => end >= from + length && end < from + length + 60)

/** 選んだ時間か、その前後の近い時間。`open` は、始まりから終わりまで同じ部屋を使えるか */
export type TimeMark = { place: 'before' | 'wanted' | 'after'; label: string; open: boolean }

export type Availability = {
  /** 店の名前の横に出す札 */
  status: { tone: 'yes' | 'maybe' | 'no'; label: string }
  /** 前の近い空き・選んだ時間・あとの近い空き。その日の分を読んでも分からない側は入れない */
  times: TimeMark[]
  /** 選んだ時間に借りられないときの、理由と短い空き */
  notes: string[]
}

/** 選んだ時間に借りられるかと、同じ長さで借りられる前後の近い時間 */
export function availabilityOf(studio: Studio, openings: Opening[], { from, to }: WantedTime): Availability {
  // 枠が1つも無い日は、受付前と満室を見分けられない。× を並べない
  if (openings.length === 0) return { status: { tone: 'no', label: '受付前か満室' }, times: [], notes: [] }
  const length = to - from
  const exact = openings.find((opening) => opening.from === from)
  const open = Boolean(exact && canBook(exact, length))
  const earliest = Math.max(opensAt(studio), from >= MORNING ? MORNING : 0)
  const before = openings.findLast((opening) => opening.from < from && opening.from >= earliest && canBook(opening, length))?.from
  const after = openings.find((opening) => opening.from > from && canBook(opening, length))?.from
  const near = (place: 'before' | 'after', start: number | undefined): TimeMark => ({ place, open: start !== undefined, label: start === undefined ? (place === 'before' ? '前の時間' : 'あとの時間') : period(start, start + length) })
  return {
    status: open ? { tone: 'yes', label: '空き' } : closedStatus({ from, to, exact, before, after }),
    times: [
      ...(before !== undefined || from > earliest ? [near('before', before)] : []),
      { place: 'wanted', label: period(from, to), open },
      ...(after !== undefined || to < LAST ? [near('after', after)] : []),
    ],
    notes: open ? [] : closedNotes(openings.filter((opening) => opening.from >= earliest), { from, to, exact, before, after }),
  }
}

type Closed = { from: number; to: number; exact?: Opening; before?: number; after?: number }

/** 選んだ時間に借りられないときの札 */
function closedStatus({ from, to, exact, before = -Infinity, after = Infinity }: Closed): Availability['status'] {
  const shift = Math.min(from - before, after - from)
  if (shift <= SHIFT) return { tone: 'maybe', label: `${shift === 60 ? '1時間' : `${shift}分`}ずらせば空き` }
  if (!exact) return { tone: 'no', label: '×' }
  // 1時間か3時間だけ、のように、間の長さでは予約できないことがある
  if (exact.to >= to) return { tone: 'maybe', label: `${(exact.ends!.find((end) => end >= to)! - from) / 60}時間なら空き` }
  return { tone: 'maybe', label: `${clock(exact.to)}まで` }
}

/** 選んだ時間に借りられない理由と、前後の空きの間にある短い空き */
function closedNotes(openings: Opening[], { from, to, exact, before, after }: Closed): string[] {
  const length = to - from
  const [start, end] = [before === undefined ? from - AROUND : before + length, after ?? to + AROUND]
  // 1時間か9時間だけ、のような部屋は、短いほうの長さで見る
  const until = (opening: Opening) => (opening.ends ?? [opening.to]).findLast((time) => time - opening.from < length) ?? 0
  const short = longestApart(
    openings
      .filter((opening) => opening.from !== from && opening.from > (before ?? -1))
      .map((opening) => ({ from: opening.from, to: until(opening) }))
      .filter((opening) => Math.min(opening.to, end) - Math.max(opening.from, start) >= 60)
      // 途中まで使える部屋の残りは、理由の文で足りる
      .filter((opening) => !(exact && opening.from > from && opening.to <= until(exact))),
  )
  const between = before !== undefined && after !== undefined
  const gaps = short.map((opening) => period(opening.from, opening.to)).join('、')
  const reason = exact && (exact.to >= to ? `${clock(from)}に始まる部屋は、${exact.ends!.map((time) => (time - from) / 60).join('・')}時間でしか借りられません。` : `${clock(from)}に始まる部屋は、${clock(exact.to)}までしか使えません。`)
  if (gaps) return [...(reason ? [reason] : []), `${between ? '間の空き' : '短い空き'}: ${gaps}`]
  if (reason) return [reason]
  return [between && start < end ? '間の空き: なし' : `${clock(from)}に始められる部屋はありません。`]
}

/** 重なる空きは、長いほうだけを残す（早い順） */
function longestApart(openings: Opening[]): Opening[] {
  const kept: Opening[] = []
  for (const opening of [...openings].sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from)) if (kept.every((other) => opening.to <= other.from || opening.from >= other.to)) kept.push(opening)
  return kept.sort((a, b) => a.from - b.from)
}
