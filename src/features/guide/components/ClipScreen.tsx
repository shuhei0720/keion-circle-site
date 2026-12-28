'use client'

import { clipUrl, type Clip } from '../guide.logic'
import type { ClipPlayer } from './useClipPlayer'

type Props = {
  player: ClipPlayer
  /** 動画の名前（public/guide-clips の中） */
  name: string
  title: string
  clip: Clip
}

/** 動画の画面。押すと止まり、もう一度押すと動く */
export function ClipScreen({ player, name, title, clip }: Props) {
  const { screen, video, playing, toggle, onPlay, onStopped, onFailed, onLoaded, onTime } = player
  return (
    <button ref={screen} type="button" className="guide-screen" onClick={toggle} aria-label={`「${title}」の動画を${playing ? '止める' : '再生する'}`}>
      <video
        ref={video}
        poster={clipUrl(name, clip, 'webp')}
        width={375}
        height={620}
        preload="none"
        muted
        playsInline
        onPlay={onPlay}
        onPause={onStopped}
        // React では、下の source のエラーもここに届く。1つ目の形式が使えないだけのときは、2つ目で動く
        onError={(event) => event.target === event.currentTarget && onFailed()}
        onLoadedMetadata={onLoaded}
        onTimeUpdate={onTime}
      >
        {/* H.264 を持たないブラウザは、2つ目を使う */}
        <source src={clipUrl(name, clip, 'mp4')} type='video/mp4; codecs="avc1.640032"' />
        <source src={clipUrl(name, clip, 'webm')} type='video/webm; codecs="vp9"' onError={onFailed} />
      </video>
      {!playing && <span className="play-mark">▶ 再生</span>}
    </button>
  )
}
