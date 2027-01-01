'use client'

import { useEffect, useId, useState } from 'react'
import type { VideoUploadProgress } from '../upload/video-upload'
import { FileInput } from './FileInput'
import { IPhoneVideoNote } from './IPhoneVideoNote'
import { useStayAwake } from './useStayAwake'
import { useUploadQueue } from './useUploadQueue'
import { VideoProgress } from './VideoProgress'

/** 登録済みの動画。name はフォームの項目名（保存先によって違う） */
export type ExistingVideo = { name: string; url: string; posterUrl: string | null }

/** 送り終えた動画 */
export type SentVideo = { url: string; bytes: number; converted?: boolean }

/** 動画の送り先 */
export type VideoDestination = {
  /** 送り終えた動画の URL を入れる、フォームの項目名 */
  name: string
  accept: string
  /** 選ぶボタンの字と、その横の補足 */
  label: string
  hint: string
  /** 送信中に出す、時間の目安 */
  note: string
  upload: (file: File, options: { signal: AbortSignal; onProgress: (progress: VideoUploadProgress) => void }) => Promise<SentVideo>
  /** 送り終えたあとに出す文 */
  doneText: (video: SentVideo) => string
}

type Props = {
  /** 送り先。null のときは、新しい動画を選べない */
  destination: VideoDestination | null
  defaultVideos: ExistingVideo[]
  /** defaultVideos のうち、まだ保存していない動画の URL（書きかけの続きから始めたとき） */
  unsavedUrls?: string[]
  /** defaultVideos が、書きかけの続きか。あとから true になったら、1度だけ読み直す（PhotoPicker と同じ） */
  resumed: boolean
  /** 送り終えていない本数が変わるたびに呼ばれる */
  onPendingChange?: (count: number) => void
  /** この画面で送り終えた動画を、保存する前に外したときに呼ばれる（保存先から消すため） */
  onDiscard?: (url: string) => void
}

/** 動画を選んで送る欄。1本ずつ順番に、destination の送り方で送る */
export function VideoPicker({ destination, defaultVideos, unsavedUrls, resumed, onPendingChange, onDiscard }: Props) {
  const inputId = useId()
  const [existing, setExisting] = useState(defaultVideos)
  const [shown, setShown] = useState(resumed)
  if (resumed && !shown) {
    setShown(true)
    setExisting(defaultVideos)
  }
  // 送り先は選んだときのものを覚えておく（あとで送り先が変わっても、送った動画には影響しない）
  const { items, busy, add, remove: removeItem } = useUploadQueue<{ destination: VideoDestination; video: SentVideo }>()

  const pending = items.filter((item) => item.state === 'waiting' || item.state === 'working').length
  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange])
  useStayAwake(busy)

  function addFiles(files: File[], to: VideoDestination) {
    add(files.map((file) => ({ name: file.name, run: async (options) => ({ destination: to, video: await to.upload(file, options) }) })))
  }

  function removeExisting(url: string) {
    if (unsavedUrls?.includes(url)) onDiscard?.(url)
    setExisting((current) => current.filter((video) => video.url !== url))
  }

  function remove(id: number) {
    // 送り終えた動画を外したら、保存先からも消す（送信の途中でやめた分は、送信の処理が片付ける）
    const url = items.find((item) => item.id === id)?.sent?.video.url
    if (url) onDiscard?.(url)
    removeItem(id)
  }

  return (
    <div>
      {existing.map((video) => (
        <input key={video.url} type="hidden" name={video.name} value={video.url} />
      ))}
      {items.map((item) => item.sent && <input key={item.id} type="hidden" name={item.sent.destination.name} value={item.sent.video.url} />)}

      {(existing.length > 0 || items.length > 0) && (
        <ul className="line-list">
          {existing.map((video, index) => (
            <li key={video.url}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {video.posterUrl && <img src={video.posterUrl} alt="" width={96} loading="lazy" style={{ verticalAlign: 'middle', marginRight: 8, border: '1px solid var(--rule)', borderRadius: 6 }} />}
              {unsavedUrls?.includes(video.url) ? '送り終えた動画' : '登録済みの動画'} {index + 1}
              <span className="sep">|</span>
              <button type="button" className="linklike danger" onClick={() => removeExisting(video.url)}>
                外す
              </button>
            </li>
          ))}
          {items.map((item) => (
            <li key={item.id}>
              <strong>{item.name}</strong>
              <span className="sep">|</span>
              <button type="button" className="linklike danger" onClick={() => remove(item.id)}>
                {item.state === 'done' || item.state === 'failed' ? '外す' : '中止'}
              </button>
              {item.state === 'waiting' && <div className="meta">順番待ち</div>}
              {item.state === 'working' && <VideoProgress name={item.name} progress={item.progress} />}
              {item.sent && <div className="meta">{item.sent.destination.doneText(item.sent.video)}</div>}
              {item.state === 'failed' && (
                <div className="note-error" role="alert">
                  {item.error}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {destination && (
        <>
          <FileInput id={inputId} noun="動画" accept={destination.accept} multiple button={destination.label} hint={destination.hint} onFiles={(files) => addFiles(files, destination)} />
          <IPhoneVideoNote />
        </>
      )}
      {busy && (
        <p className="note" role="status">
          動画を送信中です。<strong>終わるまでこの画面を閉じないでください。</strong>
          <br />
          {destination?.note}
        </p>
      )}
    </div>
  )
}
