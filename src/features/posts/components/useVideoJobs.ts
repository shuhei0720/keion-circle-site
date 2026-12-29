'use client'

import { useEffect, useRef, useState } from 'react'
import { useStayAwake } from '@/features/media/components/useStayAwake'
import { UploadError } from '@/features/media/upload/upload-api'
import type { VideoUploadProgress } from '@/features/media/upload/video-upload'

/** 処理する動画。どの報告の何本目かを一覧に出す */
export type VideoTarget = { url: string; postId: string; postTitle: string; dateText: string; number: number }

export type VideoJob<T extends VideoTarget> = T & {
  /** later: この画面での分は済み、残りはサイトがあとで自動で行う */
  state: 'idle' | 'waiting' | 'working' | 'done' | 'later' | 'failed'
  progress: VideoUploadProgress | null
  /** 軽くしたときの、新しい大きさ */
  newBytes: number | null
  error: string | null
}

type Outcome = { error?: string | null; newBytes?: number; later?: boolean }

type Options<T> = {
  /** 1本を処理する。通信の失敗などは例外で、その動画だけの失敗は error で伝える */
  run: (video: T, options: { signal: AbortSignal; onProgress: (progress: VideoUploadProgress) => void }) => Promise<Outcome>
  /** 理由の分からない失敗のときに出す文 */
  failedText: string
  /**
   * 失敗したあとの進め方。
   * `stop`: 止まる。やり直すときは、失敗した動画を最後に回す（同じ動画で止まり続けないように）
   * `next`: 次の動画へ進む。通信の失敗だけは、続けても同じ結果になるので止まる
   */
  onFailure: 'stop' | 'next'
}

const toJob = <T extends VideoTarget>(video: T): VideoJob<T> => ({ ...video, state: 'idle', progress: null, newBytes: null, error: null })

const isUnfinished = ({ state }: { state: string }) => state === 'waiting' || state === 'working'

/**
 * 保存済みの動画を、1本ずつ順番に処理する（同時に進めると、端末も通信も重くなって結局遅くなる）。
 * 途中でやめても、終わった分はそのまま残る。
 */
export function useVideoJobs<T extends VideoTarget>(videos: T[], { run, failedText, onFailure }: Options<T>) {
  // 終わるとサーバー側の一覧からは消えるが、この画面では「終わった」と残して見せる
  const [items, setItems] = useState<VideoJob<T>[]>(() => videos.map(toJob))
  // 開いている間に増えた動画（YouTube へ移し終えたものなど）も並べる
  const added = videos.filter(({ url }) => !items.some((item) => item.url === url))
  if (added.length > 0) setItems([...items, ...added.map(toJob)])
  const running = useRef<AbortController | null>(null)

  const busy = items.some(isUnfinished)
  useStayAwake(busy)
  useEffect(() => () => running.current?.abort(), [])

  const patch = (url: string, change: Partial<VideoJob<VideoTarget>>) => setItems((current) => current.map((item) => (item.url === url ? { ...item, ...change } : item)))
  /** 順番待ち・処理中の動画を、始める前の表示に戻す */
  const reset = () => setItems((current) => current.map((item) => (isUnfinished(item) ? { ...item, state: 'idle' } : item)))

  async function start(targets: T[]) {
    const { signal } = (running.current = new AbortController())
    const urls = new Set(targets.map((target) => target.url))
    setItems((current) => current.map((item) => (urls.has(item.url) ? { ...item, state: 'waiting', error: null } : item)))
    for (const video of targets) {
      const { url } = video
      if (signal.aborted) return
      patch(url, { state: 'working', progress: null })
      try {
        const { error = null, newBytes = null, later = false } = await run(video, { signal, onProgress: (progress) => patch(url, { progress }) })
        // 「中止」と入れ違いに終わったときも、結果は見せる
        patch(url, error ? { state: 'failed', error } : { state: later ? 'later' : 'done', newBytes })
      } catch (err) {
        // 「中止」を押したとき。表示は stop() が戻しているので、何もしない（すぐ始め直した次の回の表示を壊さない）
        if (signal.aborted) return
        patch(url, { state: 'failed', error: err instanceof UploadError ? err.message : failedText })
        // 途中で止めたときに、順番待ちのまま残さない
        if (onFailure === 'stop' || (err instanceof UploadError && err.retryable)) return reset()
      }
    }
  }

  function stop() {
    running.current?.abort()
    reset()
  }

  const left = items.filter(({ state }) => state === 'idle' || state === 'later' || state === 'failed')
  const rest = onFailure === 'stop' ? [...left.filter((item) => item.state === 'idle'), ...left.filter((item) => item.state !== 'idle')] : left
  return { items, rest, busy, start, stop }
}

export type VideoJobs<T extends VideoTarget> = ReturnType<typeof useVideoJobs<T>>
