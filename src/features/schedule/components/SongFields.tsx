'use client'

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useVideoSearch } from '@/features/youtube/components/useVideoSearch'
import { VideoUrlInput } from '@/features/youtube/components/VideoUrlInput'
import { copiedParts, nextInstrument, partRowKeys } from '../event-songs.logic'
import type { Song } from '../schedule.types'
import { InstrumentInput, readInstrument } from './InstrumentInput'
import { PlayerInput, readPlayer } from './PlayerInput'
import { SongTitleInput } from './SongTitleInput'

type Props = {
  /** 何曲目か（1から） */
  number: number
  song: Song
  /** 1つ前の曲の担当 */
  previousParts: Song['parts']
  /** 担当に選べるメンバーの名前 */
  members: string[]
  onChange: (patch: Partial<Song>) => void
  onRemove: () => void
  /** 順番を1つ上・下へ。動かせない端では undefined */
  onMoveUp?: () => void
  onMoveDown?: () => void
  /** 曲名の下に出すもの */
  children?: ReactNode
}

const PARTS_FORM = 'song-parts-form'

/**
 * 担当を選ぶ欄だけを入れる、見えないフォーム。予定のフォームの外に置く。
 * これが無いと、「戻る」で帰ったとき、ブラウザが前の選択を上から順に入れ直し、別の人の担当になる。
 * iPhone では、欄ごとの autoComplete="off" は効かない。予定のフォームを off にすると、書きかけの内容も戻らなくなる
 */
export function PartsForm() {
  return <form id={PARTS_FORM} autoComplete="off" hidden />
}

/** 課題曲の1曲分の欄 */
export function SongFields({ number, song, previousParts, members, onChange, onRemove, onMoveUp, onMoveDown, children }: Props) {
  const id = useId()
  const video = useVideoSearch((youtubeUrl) => onChange({ youtubeUrl }))
  const root = useRef<HTMLFieldSetElement>(null)
  // 遅い回線では、画面の準備が終わる前に直せる。React はそれを取り込まないので、最初に1度だけ読む
  const readTyped = useEffectEvent(() => {
    const read = (name: string) => root.current!.querySelector<HTMLInputElement>(`#${CSS.escape(`song-${name}-${id}`)}`)!.value
    const rows = root.current!.querySelectorAll('.part-form')
    const parts = song.parts.map((part, i) => ({ ...part, instrument: readInstrument(rows[i]), player: readPlayer(rows[i]) }))
    const typed = { title: read('title'), youtubeUrl: read('youtube'), sheetUrl: read('sheet'), parts }
    if (JSON.stringify({ ...song, ...typed }) !== JSON.stringify(song)) onChange(typed)
  })
  useLayoutEffect(() => readTyped(), [])
  // 担当の行を見分ける番号。並び順を key にすると、行を外したとき、下の行が、外した行の欄の状態（「その他」に書いた名前など）を引き継ぐ
  const [rowKeys, setRowKeys] = useState(() => partRowKeys([], song.parts.length))
  const keys = partRowKeys(rowKeys, song.parts.length)
  if (keys !== rowKeys) setRowKeys(keys)
  // 押した「外す」は、行ごと消える。キーボードの位置が失われないように、同じ位置（無ければ1つ前）の「外す」か、「担当を追加」へ移す
  const addPart = useRef<HTMLButtonElement>(null)
  const focusAfterRemove = useRef<number | null>(null)
  useEffect(() => {
    if (focusAfterRemove.current === null) return
    const buttons = root.current!.querySelectorAll<HTMLButtonElement>('.part-form > button')
    ;(buttons[Math.min(focusAfterRemove.current, buttons.length - 1)] ?? addPart.current)?.focus()
    focusAfterRemove.current = null
  }, [song.parts.length])
  function removePart(partIndex: number) {
    focusAfterRemove.current = partIndex
    setRowKeys(keys.filter((_, i) => i !== partIndex))
    onChange({ parts: song.parts.filter((_, i) => i !== partIndex) })
  }
  return (
    <fieldset ref={root} style={{ border: '1px solid var(--rule)', borderRadius: 10, padding: '8px 10px', marginBottom: 10 }}>
      <legend style={{ padding: '0 6px', fontWeight: 'bold' }}>
        課題曲 {number}
        {(onMoveUp || onMoveDown) && (
          <span className="song-move">
            <button type="button" className="btn btn-small" aria-label={`課題曲 ${number} を上へ`} disabled={!onMoveUp} onClick={onMoveUp}>
              ↑
            </button>
            <button type="button" className="btn btn-small" aria-label={`課題曲 ${number} を下へ`} disabled={!onMoveDown} onClick={onMoveDown}>
              ↓
            </button>
          </span>
        )}
      </legend>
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
      {children}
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
        <div key={keys[partIndex]} className="part-form">
          <InstrumentInput
            form={PARTS_FORM}
            label={`課題曲 ${number} の担当 ${partIndex + 1} の楽器`}
            value={part.instrument}
            onChange={(instrument) => onChange({ parts: song.parts.map((p, i) => (i === partIndex ? { ...p, instrument } : p)) })}
          />
          <PlayerInput
            form={PARTS_FORM}
            label={`課題曲 ${number} の担当 ${partIndex + 1} の名前`}
            members={members}
            value={part.player}
            onChange={(player) => onChange({ parts: song.parts.map((p, i) => (i === partIndex ? { ...p, player } : p)) })}
          />
          <button type="button" className="btn btn-small" onClick={() => removePart(partIndex)} aria-label={`担当 ${partIndex + 1} を外す`}>
            外す
          </button>
        </div>
      ))}
      <div className="button-row">
        <button ref={addPart} type="button" className="btn btn-small" onClick={() => onChange({ parts: [...song.parts, { instrument: nextInstrument(song.parts), player: '' }] })}>
          担当を追加
        </button>
        {song.parts.length === 0 && previousParts.length > 0 && (
          <button type="button" className="btn btn-small" onClick={() => onChange({ parts: copiedParts(previousParts) })}>
            前の曲と同じ担当
          </button>
        )}
        <button type="button" className="linklike danger" onClick={onRemove}>
          この曲を外す
        </button>
      </div>
    </fieldset>
  )
}
