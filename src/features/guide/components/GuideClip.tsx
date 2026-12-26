'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import type { Clip } from '../guide.content'

/** この割合より多く見えたら動かす */
const VISIBLE = 0.6

/** 操作の動画1つ。画面に入っている間だけ動く（いくつも同時に動くと、読みにくい）。押すと止まり、もう一度押すと動く */
export function GuideClip({ clip, title }: { clip: Clip; title: string }) {
  const button = useRef<HTMLButtonElement>(null)
  const [playing, setPlaying] = useState(false)
  // 自分で止めた・動かしたあとは、画面に入り直してもそのとおりにする
  const chosen = useRef<'play' | 'stop' | null>(null)

  useEffect(() => {
    const element = button.current
    if (!element) return
    const observer = new IntersectionObserver(
      (entries) => {
        const wanted = chosen.current ? chosen.current === 'play' : motionAllowed()
        setPlaying(entries[entries.length - 1].intersectionRatio >= VISIBLE && wanted)
      },
      { threshold: VISIBLE }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  function toggle() {
    chosen.current = playing ? 'stop' : 'play'
    setPlaying(!playing)
  }

  return (
    <button ref={button} type="button" className="guide-clip" onClick={toggle} aria-label={`「${title}」の動画を${playing ? '止める' : '再生する'}`}>
      <Image src={clip.still} alt="" unoptimized />
      {playing ? <Image src={clip.gif} alt="" unoptimized loading="eager" /> : <span className="play-mark">▶ 再生</span>}
    </button>
  )
}
