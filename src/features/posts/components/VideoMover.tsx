'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useStayAwake } from '@/features/media/components/useStayAwake'
import { VideoProgress } from '@/features/media/components/VideoProgress'
import { UploadError } from '@/features/media/upload/upload-api'
import type { VideoUploadProgress } from '@/features/media/upload/video-upload'
import { moveToYouTube, type MoveSession } from '@/features/youtube/upload/youtube-move'
import { switchMovedVideosAction } from '../posts.actions'

export type MoveTarget = { url: string; postId: string; postTitle: string; dateText: string; number: number }

type Item = MoveTarget & { state: 'idle' | 'waiting' | 'working' | 'done' | 'failed'; progress: VideoUploadProgress | null; error: string | null }

const FAILED = '移せませんでした。通信状態を確認してやり直してください。'
/** YouTube の処理が終わったかを聞く間隔 */
const CHECK_MS = 20_000

type Props = {
  videos: MoveTarget[]
  /** 送り終えて、YouTube の処理を待っている動画の数 */
  waiting: number
  /** 入れ替わったあとで再生できなくなった動画があるか（開いたときに、元の動画に戻す） */
  recheck: boolean
}

/**
 * サイトに保存した動画を、YouTube へ移す。1本ずつ順番に進め、失敗したら止まる。
 * 途中でやめても、終わった分はそのまま残る。
 */
export function VideoMover({ videos, waiting: initialWaiting, recheck }: Props) {
  // 移すとサーバー側の一覧からは消えるが、この画面では「移しました」と残して見せる
  const [items, setItems] = useState<Item[]>(() => videos.map((video) => ({ ...video, state: 'idle', progress: null, error: null })))
  const [waiting, setWaiting] = useState(initialWaiting)
  const running = useRef<AbortController | null>(null)
  // 動画ごとの送信用 URL。通信が切れて止まっても、押し直せば続きから送れる
  const sessions = useRef(new Map<string, MoveSession>())
  const router = useRouter()

  const busy = items.some((item) => item.state === 'waiting' || item.state === 'working')
  useStayAwake(busy)
  useEffect(() => () => running.current?.abort(), [])

  // YouTube の処理が終わった動画から、報告の動画を入れ替える。聞けなかったら、次の回に聞き直す
  useEffect(() => {
    if (waiting === 0 && !recheck) return
    let closed = false
    const check = async () => {
      const result = await switchMovedVideosAction().catch(() => null)
      if (closed || !result) return
      // 止められて入れ替わらなかったときも、理由を下の一覧に出す
      if (result.waiting !== waiting) router.refresh()
      setWaiting(result.waiting)
    }
    void check()
    const timer = waiting > 0 ? setInterval(() => void check(), CHECK_MS) : undefined
    return () => {
      closed = true
      clearInterval(timer)
    }
  }, [waiting, recheck, router])

  const patch = (url: string, change: Partial<Item>) => setItems((current) => current.map((item) => (item.url === url ? { ...item, ...change } : item)))
  /** 順番待ち・送信中の動画を、始める前の表示に戻す */
  const reset = () => setItems((current) => current.map((item) => (item.state === 'waiting' || item.state === 'working' ? { ...item, state: 'idle' } : item)))

  async function start(targets: MoveTarget[]) {
    const { signal } = (running.current = new AbortController())
    const urls = new Set(targets.map((target) => target.url))
    setItems((current) => current.map((item) => (urls.has(item.url) ? { ...item, state: 'waiting', error: null } : item)))
    for (const { url } of targets) {
      if (signal.aborted) return
      patch(url, { state: 'working', progress: null })
      try {
        const session = sessions.current.get(url) ?? { uploadUrl: null }
        sessions.current.set(url, session)
        await moveToYouTube(url, session, { signal, onProgress: (progress) => patch(url, { progress }) })
        // 「中止」と入れ違いに終わったときも、移し終えたことは見せる
        patch(url, { state: 'done' })
        setWaiting((current) => current + 1)
      } catch (err) {
        // 「中止」を押したとき。表示は stop() が戻している
        if (signal.aborted) return
        patch(url, { state: 'failed', error: err instanceof UploadError ? err.message : FAILED })
        return reset()
      }
    }
  }

  function stop() {
    running.current?.abort()
    reset()
  }

  // 失敗した動画は最後に回す（同じ動画で止まり続けないように）
  const rest = [...items.filter((item) => item.state === 'idle'), ...items.filter((item) => item.state === 'failed')]

  return (
    <>
      {rest.length > 0 && !busy && (
        <ul className="dot-list" style={{ margin: '8px 0 16px' }}>
          <li>サイトから YouTube へ直接送ります。スマホの通信量はほとんど使いません。</li>
          <li>YouTube の処理が終わると、報告の動画が入れ替わります。サイトからのダウンロードはできなくなります。</li>
          <li>元の動画はサイトの保存先に残ります。確かめたあとで消せます。</li>
        </ul>
      )}
      <p style={{ marginBottom: 8 }}>
        {busy ? (
          <button type="button" className="btn" onClick={stop}>
            中止
          </button>
        ) : (
          rest.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => void start(rest)}>
              {rest.length === items.length ? `すべて移す（${rest.length}本）` : `残りを移す（${rest.length}本）`}
            </button>
          )
        )}
      </p>
      {busy && (
        <p className="note" role="status">
          移しています。<strong>終わるまでこの画面を閉じないでください。</strong>
          <br />
          途中で中止しても、終わった分は残ります。
        </p>
      )}
      {waiting > 0 && (
        <p className="note" role="status">
          YouTube で処理中: {waiting}本。終わると、報告の動画が入れ替わります。
          <br />
          この画面を閉じても、次に開いたときに入れ替わります。開かなくても、毎朝1回確かめます。
        </p>
      )}
      {items.length > 0 && (
        <ul className="line-list" style={{ marginTop: 12 }}>
          {items.map((item) => {
            const label = `${item.postTitle} 動画 ${item.number}`
            return (
              <li key={item.url}>
                {/* 送信中に押しても止まらないように、別のタブで開く */}
                <Link href={`/posts/${item.postId}`} target={busy ? '_blank' : undefined}>
                  {item.postTitle}
                </Link>{' '}
                の動画 {item.number}
                {(item.state === 'idle' || item.state === 'failed') && !busy && (
                  <>
                    <span className="sep">|</span>
                    <button type="button" className="linklike" onClick={() => void start([item])} aria-label={`${label} を移す`}>
                      移す
                    </button>
                  </>
                )}
                <div className="meta">
                  {item.dateText}
                  {item.state === 'waiting' && ' ・ 順番待ち'}
                </div>
                {item.state === 'working' && <VideoProgress name={label} progress={item.progress} />}
                {item.state === 'done' && <p role="status">移しました</p>}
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
    </>
  )
}
