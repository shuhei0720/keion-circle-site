// イベントの課題曲に、曲を足すときの決まり（純粋関数）。
import type { AddedSong, Song } from './schedule.types'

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
