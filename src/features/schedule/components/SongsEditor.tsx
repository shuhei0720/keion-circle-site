'use client'

import { useState } from 'react'
import { useKeptState } from '@/components/useKeptState'
import { canRenameInVideos, parseSongRows, type SongRow } from '../event-songs.logic'
import type { Song } from '../schedule.types'
import { SongFields } from './SongFields'

type Props = {
  name: string
  defaultSongs: Song[]
  members: string[]
  /** このライブの、動画に付いた曲名 */
  videoTitles: string[]
}

/** 課題曲の入力欄（ライブ用）。内容は JSON にして hidden で送る */
export function SongsEditor({ name, defaultSongs, members, videoTitles }: Props) {
  // opened は、開いたときの順番・課題曲の数・担当。保存のときに、そのあとでメンバーが入った・外れた分を見分けるために送る
  const [songs, setSongs] = useState<SongRow[]>(() => defaultSongs.map((song, index) => ({ ...song, key: index, was: song.title, opened: { index, total: defaultSongs.length, parts: song.parts } })))
  const [nextKey, setNextKey] = useState(defaultSongs.length)

  const kept = useKeptState('songs', songs, (raw) => {
    const rows = parseSongRows(raw)
    if (!rows) return
    // 画面の準備が終わる前に打った分があれば（SongFields が先に読んでいる）、そちらを残す
    setSongs((current) => (current === songs ? rows : current))
    setNextKey((n) => Math.max(n, rows.length))
  })

  function addSong() {
    setSongs((current) => [...current, { key: nextKey, title: '', sheetUrl: '', youtubeUrl: '', parts: [] }])
    setNextKey((n) => n + 1)
  }

  /** 隣の曲と入れ替える。開いたときの順番（opened）は行に付いたままなので、保存のときの見分けは変わらない */
  const move = (from: number, to: number) => setSongs((current) => current.map((song, index) => (index === from ? current[to] : index === to ? current[from] : song)))
  const change = (key: number, patch: Partial<SongRow>) => setSongs((current) => current.map((s) => (s.key === key ? { ...s, ...patch } : s)))
  const sent = songs.map((song) => {
    const { title, sheetUrl, youtubeUrl, parts, was, keepsVideos, opened } = song
    return { title, sheetUrl, youtubeUrl, parts, ...(opened && { opened }), ...(!keepsVideos && canRenameInVideos(song, songs, videoTitles) && { was }) }
  })

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(sent)} />
      <input {...kept} />
      {songs.map((song, index) => (
        <SongFields
          key={song.key}
          number={index + 1}
          song={song}
          previousParts={songs[index - 1]?.parts ?? []}
          members={members}
          onChange={(patch) => change(song.key, patch)}
          onRemove={() => setSongs((current) => current.filter((s) => s.key !== song.key))}
          onMoveUp={index > 0 ? () => move(index, index - 1) : undefined}
          onMoveDown={index < songs.length - 1 ? () => move(index, index + 1) : undefined}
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
