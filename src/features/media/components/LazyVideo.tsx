'use client'

import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { formatDuration } from '../media.logic'
import type { VideoInfo } from '../media.types'

/**
 * 保存した動画。再生を押すまで動画を読み込まない（一覧を開いただけで通信を使い切らないため）。
 * 押す前は静止画だけを表示する。
 */
export function LazyVideo({ video, label }: { video: VideoInfo; label: string }) {
  const [started, setStarted] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  const portrait = video.width !== null && video.height !== null && video.height > video.width
  const style = portrait ? { aspectRatio: `${video.width} / ${video.height}`, maxWidth: 360 } : undefined
  const duration = formatDuration(video.duration)

  function start() {
    // 低電力モードの iPhone は、autoPlay では再生を始めない。押した処理の中で始める
    flushSync(() => setStarted(true))
    player.current?.play().catch(() => undefined)
  }

  if (started) {
    return (
      <div className="media-box" style={style}>
        <video ref={player} src={video.playUrl} poster={video.posterUrl ?? undefined} controls playsInline preload="auto" aria-label={label} />
      </div>
    )
  }
  return (
    <div className="media-box" style={style}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {video.posterUrl && <img src={video.posterUrl} alt="" loading="lazy" decoding="async" />}
      <button type="button" className="play" onClick={start} aria-label={`${label}を再生する`}>
        <span className="mark">▶ 再生する</span>
        {duration && <span>{duration}</span>}
      </button>
    </div>
  )
}
