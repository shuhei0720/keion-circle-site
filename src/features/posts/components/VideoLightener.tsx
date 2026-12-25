'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useStayAwake } from '@/features/media/components/useStayAwake'
import { VideoProgress } from '@/features/media/components/VideoProgress'
import { formatBytes } from '@/features/media/media.logic'
import { UploadError, withRetry } from '@/features/media/upload/upload-api'
import { reconvertVideo, type VideoUploadProgress, type VideoUploadResult } from '@/features/media/upload/video-upload'
import { discardUnsavedMediaAction, registerLightVideoAction } from '../posts.actions'

export type LightenTarget = { url: string; bytes: number | null; postId: string; postTitle: string; dateText: string; number: number }

type Item = LightenTarget & {
  state: 'idle' | 'waiting' | 'working' | 'done' | 'failed'
  progress: VideoUploadProgress | null
  lightBytes: number | null
  error: string | null
}

const FAILED = '終わりませんでした。通信の状態を確かめて、もう一度お試しください。'
const REGISTER_FAILED = '軽くした動画の登録だけが終わりませんでした。通信の状態を確かめて「軽くする」を押すと、続きから始めます。'

/**
 * 保存済みの動画を、このブラウザの中で軽くして、再生用として登録する。
 * 1本ずつ順番に進める。途中でやめても、終わった分はそのまま残る。
 */
export function VideoLightener({ videos }: { videos: LightenTarget[] }) {
  // 登録するとサーバー側の一覧からは消えるが、この画面では「軽くしました」と残して見せる
  const [items, setItems] = useState<Item[]>(() => videos.map((video) => ({ ...video, state: 'idle', progress: null, lightBytes: null, error: null })))
  const running = useRef<AbortController | null>(null)
  // 送り終えたが、まだ登録できていない軽い動画（やり直すときに、変換からやり直さないため）
  const sent = useRef(new Map<string, VideoUploadResult>())

  const busy = items.some((item) => item.state === 'waiting' || item.state === 'working')
  useStayAwake(busy)
  useEffect(() => () => running.current?.abort(), [])

  const patch = (url: string, change: Partial<Item>) => setItems((current) => current.map((item) => (item.url === url ? { ...item, ...change } : item)))

  /** 1本を軽くする。通信の失敗で終わったら false（残りを続けても同じ結果になるので、そこで止める） */
  async function lighten({ url }: LightenTarget, signal: AbortSignal): Promise<boolean> {
    patch(url, { state: 'working', progress: null, error: null })
    try {
      const light = sent.current.get(url) ?? (await reconvertVideo(url, { signal, onProgress: (progress) => patch(url, { progress }) }))
      sent.current.set(url, light)
      const { error } = await withRetry(
        () =>
          registerLightVideoAction(url, light.url).catch(() => {
            throw new UploadError(REGISTER_FAILED, { retryable: true })
          }),
        { signal }
      )
      sent.current.delete(url)
      if (error) {
        // 登録できなかった動画は、保存先に残さない
        void discardUnsavedMediaAction([light.url]).catch(() => undefined)
        patch(url, { state: 'failed', error })
      } else {
        patch(url, { state: 'done', lightBytes: light.bytes })
      }
      return true
    } catch (err) {
      // 「やめる」を押したとき。表示は stop() が戻しているので、何もしない（すぐ始め直した次の回の表示を壊さない）
      if (signal.aborted) return false
      patch(url, { state: 'failed', error: err instanceof UploadError ? err.message : FAILED })
      return !(err instanceof UploadError && err.retryable)
    }
  }

  async function start(targets: LightenTarget[]) {
    const controller = new AbortController()
    running.current = controller
    const urls = new Set(targets.map((target) => target.url))
    setItems((current) => current.map((item) => (urls.has(item.url) ? { ...item, state: 'waiting', error: null } : item)))
    // 同時に変換すると端末が重くなって結局遅くなるので、1本ずつ進める
    for (const target of targets) {
      if (controller.signal.aborted) return
      if (!(await lighten(target, controller.signal))) break
    }
    // 途中で止めたときに、順番待ちのまま残さない
    if (!controller.signal.aborted) setItems((current) => current.map((item) => (item.state === 'waiting' ? { ...item, state: 'idle' } : item)))
  }

  function stop() {
    running.current?.abort()
    setItems((current) => current.map((item) => (item.state === 'waiting' || item.state === 'working' ? { ...item, state: 'idle' } : item)))
  }

  const rest = items.filter((item) => item.state === 'idle' || item.state === 'failed')
  const restBytes = rest.reduce((sum, item) => sum + (item.bytes ?? 0), 0)

  if (items.length === 0) return null
  return (
    <>
      <p style={{ marginBottom: 8 }}>
        {busy ? (
          <button type="button" className="btn" onClick={stop}>
            やめる
          </button>
        ) : (
          rest.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => void start(rest)}>
              {rest.length === items.length ? `すべて軽くする（${rest.length}本）` : `残りを軽くする（${rest.length}本）`}
            </button>
          )
        )}
      </p>
      {!busy && restBytes > 0 && <p className="meta">読み込む動画は、合わせて {formatBytes(restBytes)} です。</p>}
      {busy && (
        <p className="note" role="status">
          動画を軽くしています。<strong>終わるまで、この画面を開いたままにしてください。</strong>
          <br />
          「やめる」を押しても、終わった分はそのまま残ります。続きは、いつでも始められます。
        </p>
      )}
      <ul className="line-list" style={{ marginTop: 12 }}>
        {items.map((item) => {
          const label = `${item.postTitle} 動画 ${item.number}`
          return (
            <li key={item.url}>
              {/* 処理中に押しても止まらないように、別のタブで開く */}
              <Link href={`/posts/${item.postId}`} target={busy ? '_blank' : undefined}>
                {item.postTitle}
              </Link>{' '}
              の動画 {item.number}
              {(item.state === 'idle' || item.state === 'failed') && !busy && (
                <>
                  <span className="sep">|</span>
                  <button type="button" className="linklike" onClick={() => void start([item])} aria-label={`${label} を軽くする`}>
                    軽くする
                  </button>
                </>
              )}
              <div className="meta">
                {item.dateText}
                {item.bytes !== null && ` ・ ${formatBytes(item.bytes)}`}
                {item.state === 'waiting' && ' ・ 順番を待っています'}
              </div>
              {item.state === 'working' && <VideoProgress name={label} progress={item.progress} />}
              {item.state === 'done' && (
                <p role="status">
                  <strong>軽くしました</strong>
                  {item.lightBytes !== null && `（${item.bytes !== null ? `${formatBytes(item.bytes)} → ` : ''}${formatBytes(item.lightBytes)}）`}
                </p>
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
    </>
  )
}
