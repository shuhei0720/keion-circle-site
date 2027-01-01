'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { motionAllowed } from '@/lib/view-transition'
import { finishWaiting, pageUrl, startWaiting } from '../navigation.client'
import { navigationTarget } from '../string.logic'
import { useReturnPlace } from './useReturnPlace'
import { useSamePageLinks } from './useSamePageLinks'

/** 一度に動かす数。多すぎると、読みはじめるまで待たされる */
const MAX_ITEMS = 9

/** 本文のうち、いま画面に見えている部分を上から順に返す。一覧は1件ずつに分ける */
function visibleParts(main: HTMLElement): Element[] {
  const parts = [...main.children].flatMap((child) => (child.classList.contains('line-list') ? [...child.children] : [child]))
  return parts.filter((part) => part.getBoundingClientRect().top < window.innerHeight).slice(0, MAX_ITEMS)
}

/** 本文の枠。サイトの中で別のページへ移ったとき、新しい本文を短く入れる */
export function PageMotion({ children }: { children: React.ReactNode }) {
  const main = useRef<HTMLElement>(null)
  const search = useSearchParams().toString()
  const location = `${usePathname()}?${search}`
  const shown = useRef(location)
  // 本文を動かす前に呼ぶ（どの部分を動かすかは、いまの位置で決まるので）
  useReturnPlace(location, main)
  useSamePageLinks(location)

  // リンクが押されたら「移動中」にする（どこに置いたリンクでも拾えるよう、ページ全体で受ける）
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      const href = link && navigationTarget(link, event, window.location.href)
      if (!href) return
      // いまのページのリンクを押したら、着く前の移動をやめたことになる
      if (href === pageUrl()) finishWaiting()
      else startWaiting({ href, x: event.detail === 0 ? null : event.clientX })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  useLayoutEffect(() => {
    if (shown.current === location) return
    shown.current = location
    finishWaiting()
    if (!main.current || !motionAllowed()) return
    visibleParts(main.current).forEach((part, index) => {
      part.animate(
        [
          { opacity: 0, transform: 'translateY(14px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 320, delay: index * 35, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' }
      )
    })
  }, [location])

  return (
    <main ref={main} className="main">
      {children}
    </main>
  )
}
