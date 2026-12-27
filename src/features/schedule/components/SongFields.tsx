'use client'

import { useId } from 'react'
import { useVideoSearch } from '@/features/youtube/components/useVideoSearch'
import { VideoUrlInput } from '@/features/youtube/components/VideoUrlInput'
import { SONG_INSTRUMENTS, instrumentLabel } from '../schedule.logic'
import type { Song } from '../schedule.types'
import { SongTitleInput } from './SongTitleInput'

type Props = {
  /** 何曲目か（1から） */
  number: number
  song: Song
  onChange: (patch: Partial<Song>) => void
  onRemove: () => void
}

/** 課題曲の1曲分の欄 */
export function SongFields({ number, song, onChange, onRemove }: Props) {
  const id = useId()
  const video = useVideoSearch((youtubeUrl) => onChange({ youtubeUrl }))
  return (
    <fieldset style={{ border: '1px solid var(--rule)', borderRadius: 10, padding: '8px 10px', marginBottom: 10 }}>
      <legend style={{ padding: '0 6px', fontWeight: 'bold' }}>課題曲 {number}</legend>
      <label className="hint" htmlFor={`song-title-${id}`}>
        曲名
      </label>
      <SongTitleInput
        id={`song-title-${id}`}
        value={song.title}
        maxLength={100}
        onChange={(e) => {
          video.stop()
          onChange({ title: e.target.value })
        }}
        onPick={({ title, artist }) => {
          // 前の曲の動画が残らないように、空にしてから探す
          onChange({ title, youtubeUrl: '' })
          void video.find(`${title} ${artist}`)
        }}
      />
      <label className="hint" htmlFor={`song-youtube-${id}`} style={{ marginTop: 6 }}>
        YouTube の URL
      </label>
      <VideoUrlInput id={`song-youtube-${id}`} value={song.youtubeUrl} onChange={(e) => onChange({ youtubeUrl: e.target.value })} video={video} query={() => song.title} />
      <label className="hint" htmlFor={`song-sheet-${id}`} style={{ marginTop: 6 }}>
        楽譜の URL
      </label>
      <input id={`song-sheet-${id}`} type="url" value={song.sheetUrl} onChange={(e) => onChange({ sheetUrl: e.target.value })} />

      <p className="hint" style={{ marginTop: 8 }}>
        担当
      </p>
      {song.parts.map((part, partIndex) => (
        <div key={partIndex} style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          <select
            aria-label={`課題曲 ${number} の担当 ${partIndex + 1} の楽器`}
            value={part.instrument}
            onChange={(e) => onChange({ parts: song.parts.map((p, i) => (i === partIndex ? { ...p, instrument: e.target.value } : p)) })}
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
            aria-label={`課題曲 ${number} の担当 ${partIndex + 1} の名前`}
            placeholder="名前"
            value={part.player}
            maxLength={40}
            onChange={(e) => onChange({ parts: song.parts.map((p, i) => (i === partIndex ? { ...p, player: e.target.value } : p)) })}
            style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }}
          />
          <button type="button" className="btn btn-small" onClick={() => onChange({ parts: song.parts.filter((_, i) => i !== partIndex) })} aria-label={`担当 ${partIndex + 1} を外す`}>
            外す
          </button>
        </div>
      ))}
      <div className="button-row">
        <button type="button" className="btn btn-small" onClick={() => onChange({ parts: [...song.parts, { instrument: 'vocal', player: '' }] })}>
          担当を追加
        </button>
        <button type="button" className="linklike danger" onClick={onRemove}>
          この曲を外す
        </button>
      </div>
    </fieldset>
  )
}
