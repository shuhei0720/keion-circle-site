'use client'

import { useEffect, useRef } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import { barBeat, barHeight } from '../wave.logic'

/** 棒の本数。狭い画面では、入る分だけが見える（frame.css） */
const COUNT = 62
const HEIGHTS = Array.from({ length: COUNT }, (_, index) => `${(barHeight(index) * 100).toFixed(1)}%`)

/**
 * 題名の帯の、音の波。棒が1本ずつ、別々に上下する。「動きを減らす」設定の人には、止まった波を出す。
 * CSS の animation にすると、一巡するたびに React へ知らせが飛び、眺めている間ずっと計算が動く。animate() なら飛ばない
 */
export function HeaderWave() {
  const wave = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = wave.current
    if (!element) return
    const bars = [...element.children]
    const beats = new Map<Element, Animation>()
    // 見えている棒だけを動かす。狭い画面で次の行へ送られた棒も、下へ送って画面から出た棒も止めておく
    const seen = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const started = beats.get(target)
          if (!isIntersecting) started?.pause()
          else if (started) started.play()
          else beats.set(target, beat(target, bars.indexOf(target)))
        }
      },
      // 波の高さの分、画面を広めに見る。端で縮んだ棒を「画面の外」として止めると、縮んだまま戻らない
      { rootMargin: '80px 0px' }
    )
    const stop = () => {
      seen.disconnect()
      beats.forEach((animation) => animation.cancel())
      beats.clear()
    }
    function apply() {
      stop()
      if (motionAllowed()) bars.forEach((bar) => seen.observe(bar))
    }
    apply()
    const setting = window.matchMedia('(prefers-reduced-motion: reduce)')
    setting.addEventListener('change', apply)
    return () => {
      setting.removeEventListener('change', apply)
      stop()
    }
  }, [])

  return (
    <div ref={wave} className="header-wave" aria-hidden="true">
      {HEIGHTS.map((height, index) => (
        <i key={index} style={{ height }} />
      ))}
    </div>
  )
}

/** 棒を1本、動かし始める */
function beat(bar: Element, index: number): Animation {
  const { steps, duration, start } = barBeat(index)
  return bar.animate(
    steps.map(({ at, level }) => ({ offset: at, transform: `scaleY(${level})`, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' })),
    { duration, iterationStart: start, iterations: Infinity }
  )
}
