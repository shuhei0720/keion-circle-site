// スタジオを探す計算と、選んだ時間の空きの見せ方。
import { dayKey, startOfDay } from '@/lib/wallclock'
import { STUDIOS } from './studio-list'
import type { Opening, Studio, WantedTime } from './studios.types'

/** いつもの店の上限。並ぶほど、予約サイトを読む回数が増える */
export const MAX_USUAL = 6

const DAY = 24 * 60
/** 予約サイトから読むのは、翌日の朝6時まで（openings.logic.ts） */
const LAST = DAY + 6 * 60
/** 選んだ時間の前後に、何時間分を見せるか */
const AROUND = 2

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
const plain = (text: string) => toKatakana(text.normalize('NFKC').toLowerCase()).replace(/[\s・'’]/g, '')
const searchKey = (text: string) => SPELLINGS.reduce((key, [from, to]) => key.replaceAll(plain(from), plain(to)), plain(text)).replace(/駅$/, '')

export const findStudio = (id: unknown): Studio | null => STUDIOS.find((studio) => studio.id === id) ?? null

/** 駅名か店の名前で探す。打ったとおりの駅（「大阪」なら、新大阪より大阪）が先で、あとは駅に近い順（距離の分からない店は後ろ） */
export function searchStudios(query: string): Studio[] {
  const words = query.split(/[\s　]+/).map(searchKey).filter(Boolean)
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
  const words = query.split(/[\s　]+/).map(searchKey).filter(Boolean)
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

/** `13時`、`13:30`、`翌1時` の表記 */
function hourLabel(minutes: number): string {
  const [hour, rest] = [Math.floor((minutes % DAY) / 60), minutes % 60]
  return `${minutes >= DAY ? '翌' : ''}${rest === 0 ? `${hour}時` : `${hour}:${String(rest).padStart(2, '0')}`}`
}

/** 予約サイトの1日が始まる時刻。スタジオ246 は朝7時からで、それより前は前の日の続きに入っている */
const opensAt = (studio: Studio) => (studio.site === '246' ? 7 * 60 : 0)

/** その時間の空きが、その日の分を読めば分かるか */
export const canTell = (studio: Studio, wanted: WantedTime) => wanted.from >= opensAt(studio)

/** 終わりが決まっていないときは、カレンダーに入れる長さと同じ2時間として調べる */
const UNKNOWN_LENGTH = 120

/** 日時の候補を、空きを調べる時間にする */
export function wantedTime(startsAt: Date, endsAt: Date | null): WantedTime {
  const from = (startsAt.getTime() - startOfDay(startsAt).getTime()) / 60_000
  return { day: dayKey(startsAt), from, to: from + (endsAt ? (endsAt.getTime() - startsAt.getTime()) / 60_000 : UNKNOWN_LENGTH) }
}

const covers = (openings: Opening[], from: number, to: number) => openings.some((opening) => opening.from <= from && opening.to >= to)

export type HourMark = { label: string; open: boolean; wanted: boolean }

/** 選んだ時間と、その前後2時間の、1時間ごとの空き。前後のうち、その日の分に入っていない時間は出さない */
export function hourMarks(studio: Studio, openings: Opening[], { from, to }: WantedTime): HourMark[] {
  const hours = Math.ceil((to - from) / 60)
  return Array.from({ length: hours + AROUND * 2 }, (_, i) => i - AROUND)
    .map((i) => ({ start: from + i * 60, wanted: i >= 0 && i < hours }))
    .filter(({ start, wanted }) => wanted || (start >= opensAt(studio) && start + 60 <= LAST))
    // 1時間30分などのときは、終わりまで空いていればよい
    .map(({ start, wanted }) => ({ label: hourLabel(start), wanted, open: covers(openings, start, wanted ? Math.min(start + 60, to) : start + 60) }))
}

export type StudioStatus = { tone: 'yes' | 'maybe' | 'no'; label: string }

/** 店の名前の横に出す札 */
export function studioStatus(openings: Opening[], { from, to }: WantedTime): StudioStatus {
  if (openings.length === 0) return { tone: 'no', label: '受付前か満室' }
  const exact = openings.find((opening) => opening.from === from)
  const until = exact?.to
  if (exact && until && until >= to) {
    // 1時間か3時間だけ、のように、間の長さでは予約できないことがある
    const end = exact.ends?.find((time) => time >= to) ?? to
    return end - to < 60 ? { tone: 'yes', label: '空き' } : { tone: 'maybe', label: `${(end - from) / 60}時間なら空き` }
  }
  const earlier = openings.findLast((opening) => opening.from < from && opening.to >= to)
  if (earlier) return { tone: 'maybe', label: `${hourLabel(earlier.from)}からなら空き` }
  // 始まりちょうどには予約できなくても、少し前から借りれば使えることがある
  const longest = until ?? Math.max(0, ...openings.filter((opening) => opening.from < from).map((opening) => opening.to))
  return longest >= from + 60 ? { tone: 'maybe', label: `${hourLabel(longest)}まで` } : { tone: 'no', label: '×' }
}
