'use client'

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import type { VideoHandle } from '../media.types'

const PLAYER = 'https://www.youtube-nocookie.com'

/** 埋め込みプレーヤーからの知らせ（再生中は、1秒に何回か届く） */
type PlayerMessage = { event?: string; info?: { currentTime?: number } | null }

function readMessage(data: unknown): PlayerMessage | null {
  try {
    const message: unknown = typeof data === 'string' ? JSON.parse(data) : null
    return typeof message === 'object' ? message : null
  } catch {
    return null
  }
}

function send(frame: HTMLIFrameElement | null, message: object): void {
  frame?.contentWindow?.postMessage(JSON.stringify({ ...message, id: 'player', channel: 'widget' }), PLAYER)
}

function seek(frame: HTMLIFrameElement | null, seconds: number): void {
  send(frame, { event: 'command', func: 'seekTo', args: [seconds, true] })
  send(frame, { event: 'command', func: 'playVideo', args: [] })
}

/**
 * YouTube の動画。押すまでは静止画だけを表示し、埋め込みプレーヤーを読み込まない。
 * 再生位置を読む・変えるときは、YouTube のプログラムを読み込まずに、同じ形の知らせを直接やり取りする
 * @param start 押したときに、どこから再生するか（秒）
 */
export function LiteYouTube({ videoId, label, start = 0, ref }: { videoId: string; label: string; start?: number; ref?: Ref<VideoHandle> }) {
  // 読み込んだプレーヤーと、再生を始める位置。まだなら null
  const [player, setPlayer] = useState<{ key: number; start: number } | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const position = useRef(0)
  const ready = useRef(false)

  useEffect(() => {
    if (player === null) return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== PLAYER || event.source !== frame.current?.contentWindow) return
      const message = readMessage(event.data)
      if (typeof message?.info?.currentTime === 'number') position.current = message.info.currentTime
      if (message?.event === 'onReady') ready.current = true
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [player])

  function playFrom(seconds: number) {
    position.current = seconds
    if (ready.current) return seek(frame.current, seconds)
    // 準備ができていなければ、その位置から読み込み直す（圏外で読み込めなかったときも、これで再生できる）
    setPlayer({ key: (player?.key ?? 0) + 1, start: seconds })
  }

  useImperativeHandle(ref, () => ({ now: () => position.current, playFrom }))

  if (player) {
    return (
      <div className="media-box">
        <iframe
          key={player.key}
          ref={frame}
          src={`${PLAYER}/embed/${videoId}?autoplay=1&playsinline=1&enablejsapi=1&start=${player.start}`}
          title={label}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          // YouTube は、どのサイトから開いたかが分からないと再生を断る
          referrerPolicy="strict-origin-when-cross-origin"
          // 「聞いている」と伝えると、プレーヤーが位置を知らせ始める
          onLoad={(event) => send(event.currentTarget, { event: 'listening' })}
        />
      </div>
    )
  }
  return (
    <div className="media-box">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" style={{ objectFit: 'cover' }} />
      <button type="button" className="play" onClick={() => playFrom(start)} aria-label={`${label}を再生する`}>
        <span className="mark">▶ YouTube を再生する</span>
      </button>
    </div>
  )
}
