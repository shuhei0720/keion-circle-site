'use client'

import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { formatDuration } from '../media.logic'
import type { VideoHandle, VideoInfo } from '../media.types'

/**
 * 保存した動画。再生を押すまで動画を読み込まない（一覧を開いただけで通信を使い切らないため）。
 * 押す前は静止画だけを表示する。
 * @param start 押したときに、どこから再生するか（秒）
 */
export function LazyVideo({ video, label, start: from = 0, ref }: { video: VideoInfo; label: string; start?: number; ref?: Ref<VideoHandle> }) {
  const [started, setStarted] = useState(false)
  const player = useRef<HTMLVideoElement>(null)
  // 動画を読み込めるまでに選ばれた位置
  const waiting = useRef<number | null>(null)
  const portrait = video.width !== null && video.height !== null && video.height > video.width
  const style = portrait ? { aspectRatio: `${video.width} / ${video.height}`, maxWidth: 360 } : undefined
  const duration = formatDuration(video.duration)

  function playFrom(seconds: number) {
    // 低電力モードの iPhone は、autoPlay では再生を始めない。押した処理の中で始める
    flushSync(() => setStarted(true))
    const element = player.current
    if (!element) return
    // 途中で読めなくなった動画は、読み直さないと動かない
    if (element.error) element.load()
    if (element.readyState >= HTMLMediaElement.HAVE_METADATA) element.currentTime = seconds
    else waiting.current = seconds
    element.play().catch(() => undefined)
  }

  function onLoadedMetadata(element: HTMLVideoElement) {
    if (waiting.current) element.currentTime = waiting.current
    waiting.current = null
  }

  useImperativeHandle(ref, () => ({ now: () => waiting.current ?? player.current?.currentTime ?? 0, playFrom }))

  if (started) {
    return (
      <div className="media-box" style={style}>
        <video
          ref={player}
          src={video.playUrl}
          poster={video.posterUrl ?? undefined}
          controls
          playsInline
          preload="auto"
          aria-label={label}
          onLoadedMetadata={(event) => onLoadedMetadata(event.currentTarget)}
        />
      </div>
    )
  }
  return (
    <div className="media-box" style={style}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {video.posterUrl && <img src={video.posterUrl} alt="" loading="lazy" decoding="async" />}
      <button type="button" className="play" onClick={() => playFrom(from)} aria-label={`${label}を再生する`}>
        <span className="mark">▶ 再生する</span>
        {duration && <span>{duration}</span>}
      </button>
    </div>
  )
}
