'use client'

import { useEffect, useRef } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import { currentWaiting, subscribeWaiting } from '../navigation.client'
import { ringTime, stringPath, type Pluck, type StringTone } from '../string.logic'

type Props = {
  className: string
  /** 弦の太さ（px）。上から順に、この本数だけ張る */
  gauges: number[]
  /** 描く範囲の高さ（px） */
  height: number
  /** はじいたときの振れ幅（px） */
  amount: number
}

/** 移動中に、はじき直す間隔 */
const REPEAT_MS = 520
/** 弦から弦へ、順にかき鳴らすときのずれ */
const STRUM_MS = 34

/**
 * 弦の飾り。ページを移っている間は震え、着いたら収まる。マウスで触れるとはじける。
 * 毎秒60回の描き直しを React に任せると重いので、線の形だけを直接書き換える。動いていない間は何もしない
 */
export function Strings({ className, gauges, height, amount }: Props) {
  const svg = useRef<SVGSVGElement>(null)

  useEffect(() => {
    const element = svg.current
    if (!element) return
    const paths = [...element.querySelectorAll('path')]
    const count = paths.length
    const yOf = (index: number) => (height / (count + 1)) * (index + 1)
    // 太い弦ほど、ゆっくり大きく揺れる
    const tones: StringTone[] = paths.map((_, index) => ({ frequency: 7.5 - index * 0.7, damping: 3.4 - index * 0.2 }))
    const plucks: Pluck[][] = paths.map(() => [])
    let width = element.clientWidth
    let frame = 0
    let repeat: ReturnType<typeof setInterval> | undefined

    function draw() {
      const now = performance.now()
      let moving = false
      paths.forEach((path, index) => {
        plucks[index] = plucks[index].filter((pluck) => now - pluck.time < ringTime(pluck.amount, tones[index]))
        moving ||= plucks[index].length > 0
        path.setAttribute('d', stringPath(width, yOf(index), plucks[index].filter((pluck) => pluck.time <= now), now, tones[index]))
      })
      frame = moving ? requestAnimationFrame(draw) : 0
    }

    function pluck(index: number, at: number, strength: number, delay = 0) {
      if (!motionAllowed() || width === 0) return
      // 続けてはじいても、揺れが重なって際限なく大きくならないようにする
      plucks[index] = [...plucks[index].slice(-2), { at, amount: strength, time: performance.now() + delay }]
      if (!frame) frame = requestAnimationFrame(draw)
    }

    /** 画面の横位置を、弦の上の位置（0〜1）に直す */
    const position = (clientX: number) => (clientX - element.getBoundingClientRect().left) / Math.max(1, width)

    function strum(strength: number) {
      const x = currentWaiting()?.x
      const at = x === undefined || x === null ? 0.3 : Math.min(0.9, Math.max(0.1, position(x)))
      paths.forEach((_, index) => pluck(index, at, strength, index * STRUM_MS))
    }

    function onWaiting() {
      clearInterval(repeat)
      if (!currentWaiting()) return
      strum(amount)
      repeat = setInterval(() => strum(amount * 0.8), REPEAT_MS)
    }

    // マウスが弦を横切ったら、その弦をはじく
    let lastY: number | null = null
    function onPointerMove(event: PointerEvent) {
      if (event.pointerType !== 'mouse') return
      const box = element!.getBoundingClientRect()
      const y = event.clientY - box.top
      if (lastY !== null && event.clientX >= box.left && event.clientX <= box.right) {
        const [from, to] = [Math.min(lastY, y), Math.max(lastY, y)]
        paths.forEach((_, index) => {
          if (from < yOf(index) && to >= yOf(index)) pluck(index, position(event.clientX), Math.min(amount, 2 + (to - from) * 0.35))
        })
      }
      lastY = y
    }

    const resize = new ResizeObserver(() => {
      width = element.clientWidth
      if (!frame) draw()
    })
    resize.observe(element)
    const unsubscribe = subscribeWaiting(onWaiting)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(repeat)
      resize.disconnect()
      unsubscribe()
      window.removeEventListener('pointermove', onPointerMove)
    }
  }, [amount, height])

  return (
    <svg ref={svg} className={className} height={height} aria-hidden="true">
      {gauges.map((gauge, index) => (
        <path key={index} d={`M0 ${(height / (gauges.length + 1)) * (index + 1)}H4000`} strokeWidth={gauge} />
      ))}
    </svg>
  )
}
