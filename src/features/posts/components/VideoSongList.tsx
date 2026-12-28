import type { ReactNode } from 'react'
import { formatDuration } from '@/features/media/media.logic'

type Props = {
  /** note は、曲名の横に小さく出すもの */
  songs: { title: string; start: number; note?: ReactNode }[]
  onPlay: (seconds: number) => void
}

/** 動画に付いた曲。押すと、そこから再生する */
export function VideoSongList({ songs, onPlay }: Props) {
  if (songs.length === 0) return null
  return (
    <ul className="video-songs">
      {songs.map(({ title, start, note }) => (
        <li key={start}>
          <button type="button" className="linklike" onClick={() => onPlay(start)}>
            ▶ {formatDuration(start)} {title}
          </button>
          {note && <small>{note}</small>}
        </li>
      ))}
    </ul>
  )
}
