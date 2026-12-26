'use client'

import { useEffect, useRef, useState } from 'react'
import type { VideoUploadProgress } from '../upload/video-upload'

type RunOptions = { signal: AbortSignal; onProgress: (progress: VideoUploadProgress) => void }

/** これから送るもの1つ。run が送り、送り終えた結果を返す */
export type UploadJob<T> = { name: string; run: (options: RunOptions) => Promise<T> }

export type UploadItem<T> = {
  id: number
  name: string
  state: 'waiting' | 'working' | 'done' | 'failed'
  progress: VideoUploadProgress | null
  sent?: T
  error?: string
}

type Queued<T> = UploadJob<T> & { id: number }

/** 選んだファイルを、1つずつ順番に送る（同時に変換すると、端末が重くなって結局遅くなるため）。画面を離れたら中断する */
export function useUploadQueue<T>() {
  const [items, setItems] = useState<UploadItem<T>[]>([])
  const queue = useRef<Queued<T>[]>([])
  const running = useRef(false)
  const controllers = useRef(new Map<number, AbortController>())
  const nextId = useRef(1)
  const failed = useRef(new Set<number>())
  const drained = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    const all = controllers.current
    return () => all.forEach((controller) => controller.abort())
  }, [])

  const patch = (id: number, change: Partial<UploadItem<T>>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))

  async function drain() {
    running.current = true
    try {
      for (let next = queue.current.shift(); next; next = queue.current.shift()) {
        const { id, run } = next
        const controller = controllers.current.get(id)
        if (!controller || controller.signal.aborted) continue
        patch(id, { state: 'working' })
        try {
          const sent = await run({ signal: controller.signal, onProgress: (progress) => patch(id, { progress }) })
          patch(id, { state: 'done', sent })
        } catch (err) {
          if (controller.signal.aborted) continue
          failed.current.add(id)
          patch(id, { state: 'failed', error: err instanceof Error && err.name === 'UploadError' ? err.message : '送信できませんでした。やり直してください。' })
        } finally {
          controllers.current.delete(id)
        }
      }
    } finally {
      running.current = false
    }
  }

  function add(jobs: UploadJob<T>[]) {
    const added = jobs.map((job) => {
      const id = nextId.current++
      controllers.current.set(id, new AbortController())
      queue.current.push({ ...job, id })
      return { id, name: job.name, state: 'waiting', progress: null } satisfies UploadItem<T>
    })
    setItems((current) => [...current, ...added])
    if (!running.current) drained.current = drain()
  }

  /** 一覧から外す。送信中なら中断する（送りかけの分は、送信の処理が片付ける） */
  function remove(id: number) {
    controllers.current.get(id)?.abort()
    queue.current = queue.current.filter((entry) => entry.id !== id)
    failed.current.delete(id)
    setItems((current) => current.filter((item) => item.id !== id))
  }

  /** すべて送り終わるまで待つ。戻り値は、失敗したまま残っているものの id */
  async function settled(): Promise<number[]> {
    await drained.current
    return [...failed.current]
  }

  return { items, settled, busy: items.some((item) => item.state === 'waiting' || item.state === 'working'), add, remove }
}
