'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { formatBytes, formatRemaining } from '../media.logic'
import { uploadVideo, type VideoUploadProgress } from '../upload/video-upload'

type Existing = { url: string; posterUrl: string | null }

type Item = {
  id: number
  name: string
  state: 'waiting' | 'working' | 'done' | 'failed'
  progress: VideoUploadProgress | null
  startedAt: number
  url?: string
  converted?: boolean
  bytes?: number
  error?: string
}

type Props = {
  /** フォームの項目名（送り終えた動画の URL を、この名前の hidden で送る） */
  name: string
  defaultVideos: Existing[]
  onBusyChange?: (busy: boolean) => void
  /** この画面で送り終えた動画を、保存する前に外したときに呼ばれる（保存先から消すため） */
  onDiscard?: (url: string) => void
}

const PHASE_LABEL: Record<VideoUploadProgress['phase'], string> = {
  checking: '動画を調べています',
  converting: '再生しやすい形に変換しながら送信しています',
  sending: '送信しています',
  finishing: '仕上げています',
}

/**
 * 動画を選んで送る欄。端末の中で軽い形（720p）に変換しながら、小分けにして送る。
 * 1時間ほどの長い動画でも、途中で通信が切れたところからやり直す。
 */
export function VideoPicker({ name, defaultVideos, onBusyChange, onDiscard }: Props) {
  const inputId = useId()
  const [existing, setExisting] = useState(defaultVideos)
  const [items, setItems] = useState<Item[]>([])
  const queue = useRef<{ id: number; file: File }[]>([])
  const running = useRef(false)
  const controllers = useRef(new Map<number, AbortController>())
  const nextId = useRef(1)

  const busy = items.some((item) => item.state === 'waiting' || item.state === 'working')
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange])

  // 送信中は、画面が消えたりページを閉じたりして中断しないようにする
  useEffect(() => {
    if (!busy) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    let lock: { release: () => Promise<void> } | null = null
    let released = false
    const acquire = () => {
      if (document.visibilityState !== 'visible') return
      void navigator.wakeLock
        ?.request('screen')
        .then((sentinel) => {
          if (released) void sentinel.release()
          else lock = sentinel
        })
        .catch(() => undefined)
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      released = true
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release().catch(() => undefined)
    }
  }, [busy])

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
        const { id, file } = next
        const controller = controllers.current.get(id)
        if (!controller || controller.signal.aborted) continue
        patch(id, { state: 'working', startedAt: Date.now() })
        try {
          const result = await uploadVideo(file, { signal: controller.signal, onProgress: (progress) => patch(id, { progress }) })
          patch(id, { state: 'done', url: result.url, converted: result.converted, bytes: result.bytes })
        } catch (err) {
          if (controller.signal.aborted) continue
          patch(id, { state: 'failed', error: err instanceof Error && err.name === 'UploadError' ? err.message : '送信できませんでした。もう一度お試しください。' })
        } finally {
          controllers.current.delete(id)
        }
      }
    } finally {
      running.current = false
    }
  }

  function addFiles(files: File[]) {
    const added = files.map((file) => {
      const id = nextId.current++
      controllers.current.set(id, new AbortController())
      queue.current.push({ id, file })
      return { id, name: file.name, state: 'waiting', progress: null, startedAt: 0 } satisfies Item
    })
    setItems((current) => [...current, ...added])
    void drain()
  }

  function remove(id: number) {
    controllers.current.get(id)?.abort()
    queue.current = queue.current.filter((entry) => entry.id !== id)
    // 送り終えた動画を外したら、保存先からも消す（送信の途中でやめた分は、送信の処理が片付ける）
    const url = items.find((item) => item.id === id)?.url
    if (url) onDiscard?.(url)
    setItems((current) => current.filter((item) => item.id !== id))
  }

  return (
    <div>
      {existing.map((video) => (
        <input key={video.url} type="hidden" name={name} value={video.url} />
      ))}
      {items.map((item) => item.url && <input key={item.id} type="hidden" name={name} value={item.url} />)}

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
          {items.map((item) => {
            const ratio = item.progress?.ratio ?? 0
            const elapsed = (Date.now() - item.startedAt) / 1000
            const remaining = item.state === 'working' && ratio > 0.03 && elapsed > 5 ? formatRemaining((elapsed * (1 - ratio)) / ratio) : ''
            return (
              <li key={item.id}>
                <strong>{item.name}</strong>
                <span className="sep">|</span>
                <button type="button" className="linklike danger" onClick={() => remove(item.id)}>
                  {item.state === 'done' || item.state === 'failed' ? '外す' : 'やめる'}
                </button>
                {item.state === 'waiting' && <div className="meta">順番を待っています</div>}
                {item.state === 'working' && (
                  <div role="status">
                    <progress className="progress" max={1} value={ratio} aria-label={`${item.name} の進み具合`} />
                    <div className="meta">
                      {PHASE_LABEL[item.progress?.phase ?? 'checking']}… {Math.floor(ratio * 100)}%
                      {remaining && `（残り ${remaining}）`}
                      {item.progress && item.progress.sentBytes > 0 && ` ／ 送信済み ${formatBytes(item.progress.sentBytes)}`}
                    </div>
                  </div>
                )}
                {item.state === 'done' && (
                  <div className="meta">
                    送信が終わりました（{formatBytes(item.bytes ?? 0)}
                    {item.converted ? '・再生しやすい形に変換済み' : '・元の動画のまま'}）
                  </div>
                )}
                {item.state === 'failed' && (
                  <div className="note-error" role="alert">
                    {item.error}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <label htmlFor={inputId} className="hint" style={{ display: 'block' }}>
        動画を選ぶ（1時間ほどの長い動画も送れます。自動で再生しやすい大きさに変換します）
      </label>
      <input
        id={inputId}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.m4v,.webm"
        multiple
        onChange={(event) => {
          const files = [...(event.target.files ?? [])]
          event.target.value = ''
          addFiles(files)
        }}
      />
      {busy && (
        <p className="note" role="status">
          動画を送信しています。<strong>終わるまで、この画面を開いたままにしてください。</strong>
          <br />
          長い動画は時間がかかります（1時間の動画で、端末により10〜30分ほど）。Wi-Fi でのご利用をおすすめします。
        </p>
      )}
    </div>
  )
}
