'use client'

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { pageUrl } from '../navigation.client'

/** Navigation API。iOS 26.1 までの Safari などには無い。TypeScript には、まだ `window.navigation` の型が無い */
type WithNavigation = Window & { navigation?: { currentEntry: NavigationHistoryEntry | null } }

/**
 * いまの履歴の印。同じ一覧を2回開いたときも、別々に覚えられる。印の無いブラウザもある。
 * iPhone の Safari（iOS 26.5）では、Next が履歴を書き直すと、同じ履歴でも別の印に変わることがある（戻った直後に変わるのを記録した）
 */
const entryKey = () => (window as WithNavigation).navigation?.currentEntry?.key

/** 位置を覚えるときの名前。印が変わっていたら、URL のほうを使う。`#…` も含めないと、飛んだ先と、同じページをふつうに開いたときが混ざる */
const placeNames = () => [entryKey(), window.location.href].filter((name) => name !== undefined)

function remember(places: Map<string, number>): void {
  for (const name of placeNames()) places.set(name, window.scrollY)
}

function recall(places: Map<string, number>): number | undefined {
  return placeNames().map((name) => places.get(name)).find((top) => top !== undefined)
}

const scrollToPlace = (top: number) => window.scrollTo({ top, behavior: 'instant' })

function scrollBack(top: number): void {
  scrollToPlace(top)
  // `#…` の付いたページへ戻ると、このあとブラウザが `#` の先へ動かす。それが済んでから、もう一度戻す。
  // ほかのページではしない。「AIに頼む」は、このあと、届いた答えの所まで自分で動く
  if (!window.location.hash) return
  const url = pageUrl()
  requestAnimationFrame(() => {
    if (pageUrl() === url) scrollToPlace(top)
  })
}

/**
 * 「戻る」「進む」で着いたページを、見ていた位置に戻す。新しく開いたページは、上から出す。
 * ふだんはブラウザと Next がする。ただし、出欠やコメントを送ると、Next は覚えていたページを捨てるので、戻った先を読み込み直す。
 * その間は開いていたページのままで、ブラウザが戻す位置は、そのページの長さまでで切られる。だから、出そろってからもう一度戻す。
 * @param location 出ているページ。本文が入れ替わると変わる
 * @param main 本文の枠
 */
export function useReturnPlace(location: string, main: RefObject<HTMLElement | null>): void {
  const places = useRef(new Map<string, number>())
  const returning = useRef<{ url: string; top: number | undefined } | null>(null)
  const shown = useRef<{ url: string; path: string } | null>(null)

  useEffect(() => {
    const onScroll = () => {
      // 着くのを待つ間は、ブラウザが切った位置に動く。それで覚え直さない
      if (!returning.current) remember(places.current)
    }
    const onPopState = () => {
      const url = pageUrl()
      // 写真を閉じたときなど、ページが変わらない「戻る」では何もしない
      returning.current = url === shown.current?.url ? null : { url, top: recall(places.current) }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    // 覚えているページは、Next がこの知らせの中ですぐに出す。それより先に受け取る
    window.addEventListener('popstate', onPopState, { capture: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('popstate', onPopState, { capture: true })
    }
  }, [])

  useLayoutEffect(() => {
    const [from, place, url] = [shown.current, returning.current, pageUrl()]
    shown.current = { url, path: window.location.pathname }
    returning.current = null
    // 待っている間に別のページへ移ったときは、新しく開いたページとして扱う。印は変わることがあるので、URL で見分ける
    if (place?.url === url) {
      if (place.top !== undefined) scrollBack(place.top)
    } else if (from && from.path !== window.location.pathname && !window.location.hash && main.current && main.current.getBoundingClientRect().top < 0) {
      // `#…` の付いたページで出欠やコメントを送ると、Next は次に開いたページでもその場所を探し、上に戻さない
      scrollToPlace(0)
    }
    // 一度も動かさずに、次のページを開くこともある
    remember(places.current)
  }, [location, main])
}
