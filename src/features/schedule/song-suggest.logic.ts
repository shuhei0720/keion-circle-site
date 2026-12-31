// Apple の曲の検索の答えから、候補に出す曲を選ぶ（純粋関数）。
import { evenWidth } from '@/lib/text'

export type SongSuggestion = { title: string; artist: string; seconds: number | null }

/** 一度に出す候補の数 */
const MAX = 6
/** 演奏する曲を選ぶのに要らないもの（カラオケ・オルゴール・練習用の伴奏など） */
const NOT_ORIGINAL = /カラオケ|オルゴール|原曲歌手|歌っちゃ王|オフボーカル|ピアノ(?:カバー|ソロ|伴奏)|BGM|karaoke|off ?vocal|instrumental|originally performed|music box|tribute to|\bcover(?:ed by| ver| band|\s*[)\]）】〕]|\s*$)/i
/** 長さの欄に入るのは 99:59 まで */
const LONGEST_MS = 99 * 60 * 1000
const BRACKETS = /\s*[([（［【〔].*$/
/** 「 - Live」「 -札幌 version-」のような、版の違い */
const VERSION = /\s+[-–—~〜].*$/

const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const plain = (value: string) => evenWidth(value).toLowerCase().replace(/\s/g, '')
const baseTitle = (title: string) => title.replace(BRACKETS, '').replace(VERSION, '').trim() || title

/** @param results 検索の答え（外から来るので、形を確かめながら読む） */
export function pickSuggestions(results: unknown): SongSuggestion[] {
  const songs = new Map<string, SongSuggestion>()
  for (const row of Array.isArray(results) ? results : []) {
    const { trackName, artistName, collectionName, trackTimeMillis } = (row ?? {}) as Record<string, unknown>
    const [title, artist] = [text(trackName), text(artistName)]
    if (!title || !artist || title.length > 100 || artist.length > 100) continue
    if ([title, artist, text(collectionName)].some((value) => NOT_ORIGINAL.test(value))) continue
    const seconds = typeof trackTimeMillis === 'number' && trackTimeMillis > 0 && trackTimeMillis < LONGEST_MS ? Math.round(trackTimeMillis / 1000) : null
    // 同じ曲は1つにまとめる。先に出てきたものを残すが、版の名前が付かないものがあれば、そちらを使う
    const key = `${plain(baseTitle(title))}\n${plain(artist)}`
    const known = songs.get(key)
    if (!known || (baseTitle(known.title) !== known.title && baseTitle(title) === title)) songs.set(key, { title, artist, seconds })
  }
  return [...songs.values()].slice(0, MAX)
}
