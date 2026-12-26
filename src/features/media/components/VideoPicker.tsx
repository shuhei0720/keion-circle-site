'use client'

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { VideoUploadProgress } from '../upload/video-upload'
import { useStayAwake } from './useStayAwake'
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
  label: string
  /** 送信中に出す、時間の目安 */
  note: string
  upload: (file: File, options: { signal: AbortSignal; onProgress: (progress: VideoUploadProgress) => void }) => Promise<SentVideo>
  /** 送り終えたあとに出す文 */
  doneText: (video: SentVideo) => string
}

type Item = {
  id: number
  name: string
  state: 'waiting' | 'working' | 'done' | 'failed'
  progress: VideoUploadProgress | null
  /** 選んだときの送り先（あとで送り先が変わっても、この動画には影響しない） */
  destination: VideoDestination
  sent?: SentVideo
  error?: string
}

type Props = {
  /** 送り先。null のときは、新しい動画を選べない */
  destination: VideoDestination | null
  defaultVideos: ExistingVideo[]
  onBusyChange?: (busy: boolean) => void
  /** この画面で送り終えた動画を、保存する前に外したときに呼ばれる（保存先から消すため） */
  onDiscard?: (url: string) => void
}

/** iPhone・iPad か。サーバーでは分からないので、画面が動きはじめてから決まる */
const useAppleMobile = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => /iPhone|iPad/.test(navigator.userAgent),
    () => false
  )

/** 動画を選んで送る欄。1本ずつ順番に、destination の送り方で送る */
export function VideoPicker({ destination, defaultVideos, onBusyChange, onDiscard }: Props) {
  const inputId = useId()
  const [existing, setExisting] = useState(defaultVideos)
  const [items, setItems] = useState<Item[]>([])
  const queue = useRef<{ id: number; file: File; destination: VideoDestination }[]>([])
  const running = useRef(false)
  const controllers = useRef(new Map<number, AbortController>())
  const nextId = useRef(1)
  const appleMobile = useAppleMobile()

  const busy = items.some((item) => item.state === 'waiting' || item.state === 'working')
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange])

  useStayAwake(busy)

  useEffect(() => {
    const all = controllers.current
    return () => all.forEach((controller) => controller.abort())
  }, [])

  const patch = (id: number, change: Partial<Item>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))

  // 1本ずつ順番に送る（同時に変換すると、端末が重くなって結局遅くなるため）
  async function drain() {
    if (running.current) return
    running.current = true
    try {
      for (let next = queue.current.shift(); next; next = queue.current.shift()) {
        const { id, file, destination } = next
        const controller = controllers.current.get(id)
        if (!controller || controller.signal.aborted) continue
        patch(id, { state: 'working' })
        try {
          const sent = await destination.upload(file, { signal: controller.signal, onProgress: (progress) => patch(id, { progress }) })
          patch(id, { state: 'done', sent })
        } catch (err) {
          if (controller.signal.aborted) continue
          patch(id, { state: 'failed', error: err instanceof Error && err.name === 'UploadError' ? err.message : '送信できませんでした。やり直してください。' })
        } finally {
          controllers.current.delete(id)
        }
      }
    } finally {
      running.current = false
    }
  }

  function addFiles(files: File[], destination: VideoDestination) {
    const added = files.map((file) => {
      const id = nextId.current++
      controllers.current.set(id, new AbortController())
      queue.current.push({ id, file, destination })
      return { id, name: file.name, state: 'waiting', progress: null, destination } satisfies Item
    })
    setItems((current) => [...current, ...added])
    void drain()
  }

  function remove(id: number) {
    controllers.current.get(id)?.abort()
    queue.current = queue.current.filter((entry) => entry.id !== id)
    // 送り終えた動画を外したら、保存先からも消す（送信の途中でやめた分は、送信の処理が片付ける）
    const url = items.find((item) => item.id === id)?.sent?.url
    if (url) onDiscard?.(url)
    setItems((current) => current.filter((item) => item.id !== id))
  }

  return (
    <div>
      {existing.map((video) => (
        <input key={video.url} type="hidden" name={video.name} value={video.url} />
      ))}
      {items.map((item) => item.sent && <input key={item.id} type="hidden" name={item.destination.name} value={item.sent.url} />)}

      {(existing.length > 0 || items.length > 0) && (
        <ul className="line-list">
          {existing.map((video, index) => (
            <li key={video.url}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {video.posterUrl && <img src={video.posterUrl} alt="" width={96} loading="lazy" style={{ verticalAlign: 'middle', marginRight: 8, border: '1px solid var(--rule)', borderRadius: 6 }} />}
              登録済みの動画 {index + 1}
              <span className="sep">|</span>
              <button type="button" className="linklike danger" onClick={() => setExisting((current) => current.filter((v) => v.url !== video.url))}>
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
              {item.sent && <div className="meta">{item.destination.doneText(item.sent)}</div>}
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
          <label htmlFor={inputId} className="hint">
            {destination.label}
          </label>
          <input
            id={inputId}
            type="file"
            accept={destination.accept}
            multiple
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]
              event.target.value = ''
              addFiles(files, destination)
            }}
          />
          {/* 「写真」から選んだ動画は、サイトに渡す前に iPhone が変換する。サイトからは止められない */}
          {appleMobile && (
            <p className="meta">
              「写真」から選ぶと、送る前に iPhone が動画を変換します。長い動画は時間がかかります。
              <br />
              先に「ファイル」に保存して、そこから選ぶと待ち時間を減らせます。
            </p>
          )}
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
