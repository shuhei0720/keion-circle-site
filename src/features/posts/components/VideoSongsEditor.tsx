'use client'

import type { VideoSong } from '../post-songs.types'

/** 直している途中の曲。text は、始まりの欄に入っている文字（start は、読めなければ -1） */
export type DraftSong = VideoSong & { key: string; text: string }

type Props = {
  label: string
  /** 付けられる曲 */
  titles: string[]
  songs: DraftSong[]
  /** 保存している間は、触れないようにする（送ったあとに足した曲は、保存されない） */
  saving: boolean
  onAdd: (title: string) => void
  onChange: (key: string, text: string) => void
  onRemove: (key: string) => void
  onPlay: (seconds: number) => void
}

/** 動画1本に曲を付ける欄。曲名を押すと、いまの再生位置で付く */
export function VideoSongsEditor({ label, titles, songs, saving, onAdd, onChange, onRemove, onPlay }: Props) {
  return (
    <fieldset className="video-songs-editor" disabled={saving} aria-label={`${label} の曲`}>
      {titles.length > 0 && (
        <>
          <p className="meta">再生して、曲が始まったら曲名を押す。</p>
          <div className="button-row">
            {titles.map((title) => (
              <button key={title} type="button" className="btn btn-small" onClick={() => onAdd(title)}>
                {title}
              </button>
            ))}
          </div>
        </>
      )}
      {songs.length > 0 && (
        <ul>
          {songs.map(({ key, title, text, start }) => (
            <li key={key}>
              <input type="text" size={7} value={text} onChange={(event) => onChange(key, event.target.value)} aria-label={`「${title}」の始まり`} aria-invalid={start < 0} />
              <span>{title}</span>
              <button type="button" className="linklike" disabled={start < 0} onClick={() => onPlay(start)} aria-label={`「${title}」を再生して確かめる`}>
                再生
              </button>
              <button type="button" className="linklike danger" onClick={() => onRemove(key)} aria-label={`「${title}」を外す`}>
                外す
              </button>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}
