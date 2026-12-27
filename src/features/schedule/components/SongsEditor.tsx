'use client'

import { useState } from 'react'
import { canRenameInVideos } from '../event-songs.logic'
import type { Song } from '../schedule.types'
import { SongFields } from './SongFields'

type Row = Song & {
  key: number
  /** 画面を開いたときの題名。足した行には無い */
  was?: string
  /** 題名を直しても、動画に付いた曲はそのままにする */
  keepsVideos?: boolean
}

type Props = {
  name: string
  defaultSongs: Song[]
  members: string[]
  /** このライブの、動画に付いた曲名 */
  videoTitles: string[]
}

/** 課題曲の入力欄（ライブ用）。内容は JSON にして hidden で送る */
export function SongsEditor({ name, defaultSongs, members, videoTitles }: Props) {
  const [songs, setSongs] = useState<Row[]>(() => defaultSongs.map((song, index) => ({ ...song, key: index, was: song.title })))
  const [nextKey, setNextKey] = useState(defaultSongs.length)

  function addSong() {
    setSongs((current) => [...current, { key: nextKey, title: '', sheetUrl: '', youtubeUrl: '', parts: [] }])
    setNextKey((n) => n + 1)
  }

  const change = (key: number, patch: Partial<Row>) => setSongs((current) => current.map((s) => (s.key === key ? { ...s, ...patch } : s)))
  const sent = songs.map((song) => {
    const { title, sheetUrl, youtubeUrl, parts, was, keepsVideos } = song
    return { title, sheetUrl, youtubeUrl, parts, ...(!keepsVideos && canRenameInVideos(song, songs, videoTitles) && { was }) }
  })

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(sent)} />
      {songs.map((song, index) => (
        <SongFields
          key={song.key}
          number={index + 1}
          song={song}
          previousParts={songs[index - 1]?.parts ?? []}
          members={members}
          onChange={(patch) => change(song.key, patch)}
          onRemove={() => setSongs((current) => current.filter((s) => s.key !== song.key))}
        >
          {canRenameInVideos(song, songs, videoTitles) && (
            <label className="hint" style={{ marginTop: 6 }}>
              <input type="checkbox" checked={!song.keepsVideos} onChange={(event) => change(song.key, { keepsVideos: !event.target.checked })} /> 動画に付いた「{song.was}」の曲名も直す
            </label>
          )}
        </SongFields>
      ))}
      <button type="button" className="btn btn-small" onClick={addSong}>
        課題曲を追加
      </button>
    </div>
  )
}
