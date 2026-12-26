'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import type { Clip } from '../guide.content'

/** 操作の動画1つ。画面に入っている間だけ動く（いくつも同時に動くと、読みにくい）。押すと止まり、もう一度押すと動く */
export function GuideClip({ clip, title }: { clip: Clip; title: string }) {
  const button = useRef<HTMLButtonElement>(null)
  const [playing, setPlaying] = useState(false)
  // 自分で止めたものは、画面に入り直しても動かさない
  const stopped = useRef(false)

  useEffect(() => {
    const element = button.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setPlaying(entry.isIntersecting && !stopped.current && motionAllowed()), { threshold: 0.6 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  function toggle() {
    stopped.current = playing
    setPlaying(!playing)
  }

  return (
    <button ref={button} type="button" className="guide-clip" onClick={toggle} aria-label={`「${title}」の動画を${playing ? '止める' : '再生する'}`}>
      <Image src={clip.still} alt="" unoptimized />
      {playing ? <Image src={clip.gif} alt="" unoptimized loading="eager" /> : <span className="play-mark">▶ 再生</span>}
    </button>
  )
}
