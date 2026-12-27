'use client'

import { useState } from 'react'
import type { Song } from '../schedule.types'
import { SongFields } from './SongFields'

type Row = Song & { key: number }

/** 課題曲の入力欄（ライブ用）。内容は JSON にして hidden で送る */
export function SongsEditor({ name, defaultSongs, members }: { name: string; defaultSongs: Song[]; members: string[] }) {
  const [songs, setSongs] = useState<Row[]>(() => defaultSongs.map((song, index) => ({ ...song, key: index })))
  const [nextKey, setNextKey] = useState(defaultSongs.length)

  function addSong() {
    setSongs((current) => [...current, { key: nextKey, title: '', sheetUrl: '', youtubeUrl: '', parts: [] }])
    setNextKey((n) => n + 1)
  }

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(songs.map(({ title, sheetUrl, youtubeUrl, parts }) => ({ title, sheetUrl, youtubeUrl, parts })))} />
      {songs.map((song, index) => (
        <SongFields
          key={song.key}
          number={index + 1}
          song={song}
          previousParts={songs[index - 1]?.parts ?? []}
          members={members}
          onChange={(patch) => setSongs((current) => current.map((s) => (s.key === song.key ? { ...s, ...patch } : s)))}
          onRemove={() => setSongs((current) => current.filter((s) => s.key !== song.key))}
        />
      ))}
      <button type="button" className="btn btn-small" onClick={addSong}>
        課題曲を追加
      </button>
    </div>
  )
}
