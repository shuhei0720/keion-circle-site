import { formatLength } from '../songs.logic'
import type { SongCandidate } from '../songs.types'

/** 曲の長さと、動画・歌詞へのリンク */
export function SongLinks({ song }: { song: Pick<SongCandidate, 'seconds' | 'youtubeUrl' | 'lyricsUrl'> }) {
  return (
    <>
      {song.seconds !== null && <span>{formatLength(song.seconds)}</span>}
      {song.youtubeUrl && (
        <a href={song.youtubeUrl} target="_blank" rel="noopener noreferrer">
          動画
        </a>
      )}
      {song.lyricsUrl && (
        <a href={song.lyricsUrl} target="_blank" rel="noopener noreferrer">
          歌詞
        </a>
      )}
    </>
  )
}
