// ライブの課題曲に曲や担当を足すとき・演奏した曲をまとめるときの決まり（純粋関数）。
import { ValidationError } from '@/lib/errors'
import { evenWidth, searchText, searchWords } from '@/lib/text'
import type { PersonRef } from '@/features/members/members.types'
import type { AddedSong, EventWithSongs, PlayedSong, Song, SongRef } from './schedule.types'

const MAX_PARTS = 30

/** 担当を足すときに、はじめから選んでおく楽器。よくあるバンドの編成のうち、まだ無いもの */
export function nextInstrument(parts: { instrument: string }[]): string {
  return ['vocal', 'lead_guitar', 'backing_guitar', 'bass', 'drums', 'keyboard'].find((key) => !parts.some((part) => part.instrument === key)) ?? 'other'
}

/** もとの曲の空いている所だけを埋める。人が直した内容は、上書きしない */
function fillSong(song: Song, added: Song): Song {
  const parts = [...song.parts]
  for (const part of added.parts) {
    if (parts.some((p) => p.instrument === part.instrument && p.player === part.player)) continue
    const vacant = parts.findIndex((p) => p.instrument === part.instrument && !p.player)
    if (vacant === -1) parts.push(part)
    else parts[vacant] = part
  }
  return { ...song, title: added.title, youtubeUrl: song.youtubeUrl || added.youtubeUrl, parts }
}

/**
 * いまの課題曲のうしろに足す。もうある曲は増やさず、無かった動画と担当だけを足す。
 * 同じ曲とみなすのは、題名が同じとき。アーティストの無い題名（bareTitle）だけの曲も、当てはまるのが1曲ずつで、動画が違わなければ同じ曲とみなす。
 * 別の曲とまとめると、曲が消えたり、担当が別の曲に付いたりするので、迷うときは別の曲として足す
 */
export function mergeSongs(songs: Song[], added: AddedSong[]): Song[] {
  const merged = [...songs]
  const only = (matches: (song: Song) => boolean) => {
    const index = songs.findIndex(matches)
    return index !== -1 && index === songs.findLastIndex(matches) ? index : -1
  }
  for (const { bareTitle, ...song } of added) {
    const bareIsClear = !added.some((other) => other.title !== song.title && (other.title === bareTitle || other.bareTitle === bareTitle))
    let index = songs.findIndex((other) => other.title === song.title)
    if (index === -1 && bareIsClear) index = only((other) => other.title === bareTitle && (!other.youtubeUrl || !song.youtubeUrl || other.youtubeUrl === song.youtubeUrl))
    if (index === -1) merged.push(song)
    else merged[index] = fillSong(merged[index], song)
  }
  return merged
}

/** 担当を変える曲を探す。課題曲には ID が無いので、順番と題名の両方が、画面を開いたときと同じものだけを使う */
function songAt(songs: Song[], ref: SongRef): Song {
  if (ref?.index === -1) throw new ValidationError('曲を選んでください')
  // 番号と題名は、利用者が書き換えて送れる。数字でないものを、配列の名前（length など）として読まない
  const song = Number.isInteger(ref?.index) ? songs[ref.index] : undefined
  if (!song || song.title !== ref.title) throw new ValidationError('課題曲が変わっています。ページを読み込み直してください')
  return song
}

/** 自分の担当を見分ける印。「入りました」の知らせを、外れたあとも出したままにしないために使う */
export const ownPartKey = ({ index, title }: SongRef, instrument: string) => `${index}:${instrument}:${title}`

/** 担当に入れる。名前の入っていない同じ楽器の担当があれば、そこに入れる */
export function joinPart(songs: Song[], ref: SongRef, instrument: string, player: string): Song[] {
  const { parts } = songAt(songs, ref)
  if (parts.some((part) => part.instrument === instrument && part.player === player)) throw new ValidationError('もう担当に入っています')
  const vacant = parts.findIndex((part) => part.instrument === instrument && !part.player)
  if (vacant === -1 && parts.length >= MAX_PARTS) throw new ValidationError(`担当は1曲に${MAX_PARTS}人までです`)
  const next = vacant === -1 ? [...parts, { instrument, player }] : parts.with(vacant, { instrument, player })
  return songs.map((song, index) => (index === ref.index ? { ...song, parts: next } : song))
}

/** 担当から外す */
export function leavePart(songs: Song[], ref: SongRef, instrument: string, player: string): Song[] {
  const { parts } = songAt(songs, ref)
  const next = parts.filter((part) => !(part.instrument === instrument && part.player === player))
  if (next.length === parts.length) throw new ValidationError('この担当は外れています')
  return songs.map((song, index) => (index === ref.index ? { ...song, parts: next } : song))
}

/** 同じ曲かどうかを見比べる形。全角と半角、大文字と小文字、空白の違いを無視する（ひらがなとカタカナは、別の曲のことがあるので区別する） */
const plain = (text: string) => evenWidth(text).toLowerCase().replace(/\s+/g, '')

/**
 * 演奏した曲を、曲ごとにまとめる。新しく演奏した順に並べる。題名の無い曲はとばす。
 * @param events 新しい順のライブ
 */
export function groupPlayedSongs(events: EventWithSongs[]): PlayedSong[] {
  const songs = new Map<string, PlayedSong>()
  for (const { songs: played, ...event } of events) {
    for (const song of played) {
      if (!song.title) continue
      const parts = song.parts.filter((part) => part.player)
      const known = songs.get(plain(song.title))
      if (known) {
        known.youtubeUrl ||= song.youtubeUrl
        known.times.push({ event, parts })
      } else {
        songs.set(plain(song.title), { title: song.title, youtubeUrl: song.youtubeUrl, times: [{ event, parts }] })
      }
    }
  }
  return [...songs.values()]
}

/** 担当に選べる名前。担当は名前で見分けるので、名前が未設定の人は選べない。同じ名前は1つにする */
export const playerNames = (members: PersonRef[]): string[] => [...new Set(members.flatMap(({ name }) => (name?.trim() ? [name.trim()] : [])))]

/** 曲名・担当した人・ライブの名前で絞り込む。空白で区切ると、すべてを含むものだけにする */
export function filterPlayedSongs(songs: PlayedSong[], query: string): PlayedSong[] {
  const words = searchWords(query)
  const textOf = (song: PlayedSong) => [song.title, ...song.times.flatMap(({ event, parts }) => [event.title, ...parts.map((part) => part.player)])].map((text) => searchText(text).replace(/\s+/g, ''))
  return songs.filter((song) => words.every((word) => textOf(song).some((text) => text.includes(word))))
}
