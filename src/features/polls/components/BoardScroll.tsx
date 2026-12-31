'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motionAllowed } from '@/lib/view-transition'

/** 1度に送る量。隣の人が1人残るようにして、どこまで見たかが分かるようにする */
const KEEP = 1

/** 画面の外にいる人の数（左と、右） */
type Hidden = { left: number; right: number }

/**
 * 答えの表の枠。人が多いときは横に送れる。日付と時間の列は左に残す。
 * 続きがあることが分かるように、表の上に、外にいる人数のボタンと、いまの位置を出す
 */
export function BoardScroll({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState<Hidden>({ left: 0, right: 0 })
  const [scrolls, setScrolls] = useState(false)

  useEffect(() => {
    // 枠も、ここで1度だけ読む。ページを離れるとき（日程調整を削除したあとなど）、部品が外れてから measure がもう1度呼ばれることがあり、そのとき ref は空になっている
    const [outer, scroller] = [frame.current!, box.current!]
    const measure = () => {
      // 日付の列は中身の幅なので、時間の列を止める位置（--day）は、描いたあとの幅で決める
      const day = scroller.querySelector('.board-day')
      if (day) scroller.style.setProperty('--day', `${day.getBoundingClientRect().width}px`)
      const { scrollLeft, scrollWidth, clientWidth } = scroller
      const canScroll = scrollWidth > clientWidth + 1
      outer.toggleAttribute('data-more', scrollLeft < scrollWidth - clientWidth - 1)
      outer.style.setProperty('--seen', `${(clientWidth / scrollWidth) * 100}%`)
      outer.style.setProperty('--at', `${(scrollLeft / scrollWidth) * 100}%`)
      const next = canScroll ? countHidden(scroller) : { left: 0, right: 0 }
      setScrolls(canScroll)
      setHidden((current) => (current.left === next.left && current.right === next.right ? current : next))
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(scroller)
    resize.observe(scroller.firstElementChild!)
    scroller.addEventListener('scroll', measure, { passive: true })
    return () => {
      resize.disconnect()
      scroller.removeEventListener('scroll', measure)
    }
  }, [])

  function move(direction: 1 | -1) {
    const scroller = box.current!
    const person = scroller.querySelector('.board-person')?.getBoundingClientRect().width ?? 0
    scroller.scrollBy({ left: direction * (scroller.getBoundingClientRect().right - frozenRight(scroller) - person * KEEP), behavior: motionAllowed() ? 'smooth' : 'instant' })
  }

  return (
    <div className="board-frame" ref={frame}>
      {scrolls && (
        <div className="board-nav">
          <button type="button" className="btn btn-small" onClick={() => move(-1)} disabled={hidden.left === 0}>
            ‹ 左に{hidden.left}人
          </button>
          <span className="board-track" aria-hidden="true" />
          <button type="button" className="btn btn-small" onClick={() => move(1)} disabled={hidden.right === 0}>
            右に{hidden.right}人 ›
          </button>
        </div>
      )}
      <div className="board-view">
        <div className="table-scroll board-scroll" ref={box}>
          {children}
        </div>
      </div>
    </div>
  )
}

/** 左に残す列（日付と時間）の、右の端 */
const frozenRight = (scroller: Element) => scroller.querySelector('.board-time')?.getBoundingClientRect().right ?? scroller.getBoundingClientRect().left

/** 列の半分より多く隠れている人を数える */
function countHidden(scroller: Element): Hidden {
  const [from, to] = [frozenRight(scroller), scroller.getBoundingClientRect().right]
  const middles = [...scroller.querySelectorAll('.board-person')].map((cell) => {
    const { left, right } = cell.getBoundingClientRect()
    return (left + right) / 2
  })
  return { left: middles.filter((x) => x < from).length, right: middles.filter((x) => x > to).length }
}
