'use client'

import { useEffect, useRef, useState } from 'react'
import { VideoSearchNotice } from '@/features/youtube/components/VideoSearchNotice'
import { searchVideo, type VideoSearchResult } from '@/features/youtube/search.client'
import { SONG_INSTRUMENTS, instrumentLabel } from '../schedule.logic'
import type { Song } from '../schedule.types'

type Row = Song & { key: number }

/** 課題曲の入力欄（イベント用）。内容は JSON にして hidden で送る */
export function SongsEditor({ name, defaultSongs }: { name: string; defaultSongs: Song[] }) {
  const [songs, setSongs] = useState<Row[]>(() => defaultSongs.map((song, index) => ({ ...song, key: index })))
  const [nextKey, setNextKey] = useState(defaultSongs.length)
  const [searching, setSearching] = useState<number | null>(null)
  // 曲が並ぶと画面に収まらないので、知らせは押した曲のところに出す
  const [notice, setNotice] = useState<{ key: number; result: VideoSearchResult } | null>(null)
  const noticeLine = useRef<HTMLParagraphElement>(null)
  useEffect(() => noticeLine.current?.scrollIntoView({ block: 'nearest' }), [notice])

  const change = (key: number, patch: Partial<Song>) => setSongs((current) => current.map((song) => (song.key === key ? { ...song, ...patch } : song)))

  function addSong() {
    setSongs((current) => [...current, { key: nextKey, title: '', sheetUrl: '', youtubeUrl: '', parts: [] }])
    setNextKey((n) => n + 1)
  }

  // 曲名から YouTube の動画を探して、URL 欄に入れる
  async function searchYouTube(song: Row) {
    setSearching(song.key)
    setNotice(null)
    const result = await searchVideo(song.title)
    if ('url' in result) change(song.key, { youtubeUrl: result.url })
    else setNotice({ key: song.key, result })
    setSearching(null)
  }

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(songs.map(({ title, sheetUrl, youtubeUrl, parts }) => ({ title, sheetUrl, youtubeUrl, parts })))} />
      {songs.map((song, index) => (
        <fieldset key={song.key} style={{ border: '1px solid var(--rule)', borderRadius: 10, padding: '8px 10px', marginBottom: 10 }}>
          <legend style={{ padding: '0 6px', fontWeight: 'bold' }}>課題曲 {index + 1}</legend>
          <label className="hint" htmlFor={`song-title-${song.key}`}>
            曲名
          </label>
          <input id={`song-title-${song.key}`} type="text" value={song.title} maxLength={100} onChange={(e) => change(song.key, { title: e.target.value })} />
          <label className="hint" htmlFor={`song-youtube-${song.key}`} style={{ marginTop: 6 }}>
            YouTube の URL
          </label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input id={`song-youtube-${song.key}`} type="url" value={song.youtubeUrl} onChange={(e) => change(song.key, { youtubeUrl: e.target.value })} style={{ flex: 1, minWidth: 0 }} />
            <button type="button" className="btn btn-small" onClick={() => searchYouTube(song)} disabled={searching !== null}>
              {searching === song.key ? '検索中…' : '曲名で探す'}
            </button>
          </div>
          {notice?.key === song.key && (
            <p ref={noticeLine} className="note-error" role="alert">
              <VideoSearchNotice result={notice.result} />
            </p>
          )}
          <label className="hint" htmlFor={`song-sheet-${song.key}`} style={{ marginTop: 6 }}>
            楽譜の URL
          </label>
          <input id={`song-sheet-${song.key}`} type="url" value={song.sheetUrl} onChange={(e) => change(song.key, { sheetUrl: e.target.value })} />

          <p className="hint" style={{ marginTop: 8 }}>
            担当
          </p>
          {song.parts.map((part, partIndex) => (
            <div key={partIndex} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <select
                aria-label={`課題曲 ${index + 1} の担当 ${partIndex + 1} の楽器`}
                value={part.instrument}
                onChange={(e) => change(song.key, { parts: song.parts.map((p, i) => (i === partIndex ? { ...p, instrument: e.target.value } : p)) })}
                style={{ width: 'auto' }}
              >
                {/* 以前のデータに残っている値（「ギター」など）は、選択肢に足して、そのまま保てるようにする */}
                {(SONG_INSTRUMENTS.includes(part.instrument) ? SONG_INSTRUMENTS : [part.instrument, ...SONG_INSTRUMENTS]).map((key) => (
                  <option key={key} value={key}>
                    {instrumentLabel(key)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={`課題曲 ${index + 1} の担当 ${partIndex + 1} の名前`}
                placeholder="名前"
                value={part.player}
                maxLength={40}
                onChange={(e) => change(song.key, { parts: song.parts.map((p, i) => (i === partIndex ? { ...p, player: e.target.value } : p)) })}
                style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}
              />
              <button type="button" className="btn btn-small" onClick={() => change(song.key, { parts: song.parts.filter((_, i) => i !== partIndex) })} aria-label={`担当 ${partIndex + 1} を外す`}>
                外す
              </button>
            </div>
          ))}
          <div className="button-row">
            <button type="button" className="btn btn-small" onClick={() => change(song.key, { parts: [...song.parts, { instrument: 'vocal', player: '' }] })}>
              担当を追加
            </button>
            <button type="button" className="linklike danger" onClick={() => setSongs((current) => current.filter((s) => s.key !== song.key))}>
              この曲を外す
            </button>
          </div>
        </fieldset>
      ))}
      <button type="button" className="btn btn-small" onClick={addSong}>
        課題曲を追加
      </button>
    </div>
  )
}
