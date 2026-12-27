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
    let running: Animation[] = []
    const stop = () => running.forEach((animation) => animation.cancel())
    function apply() {
      stop()
      running = !motionAllowed()
        ? []
        : bars.map((bar, index) => {
            const { steps, duration, start } = barBeat(index)
            return bar.animate(
              steps.map(({ at, level }) => ({ offset: at, transform: `scaleY(${level})`, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' })),
              { duration, iterationStart: start, iterations: Infinity }
            )
          })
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
