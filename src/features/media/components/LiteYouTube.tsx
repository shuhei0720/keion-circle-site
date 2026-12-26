'use client'

import { useState } from 'react'

/** YouTube の動画。押すまでは静止画だけを表示し、埋め込みプレーヤーを読み込まない */
export function LiteYouTube({ videoId, label }: { videoId: string; label: string }) {
  const [started, setStarted] = useState(false)
  if (started) {
    return (
      <div className="media-box">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&playsinline=1`}
          title={label}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          // YouTube は、どのサイトから開いたかが分からないと再生を断る
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    )
  }
  return (
    <div className="media-box">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" loading="lazy" decoding="async" style={{ objectFit: 'cover' }} />
      <button type="button" className="play" onClick={() => setStarted(true)} aria-label={`${label}を再生する`}>
        <span className="mark">▶ YouTube を再生する</span>
      </button>
    </div>
  )
}
