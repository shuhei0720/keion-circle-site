'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'

/** Navigation API。iOS 26.1 までの Safari などには無い。TypeScript には、まだ `window.navigation` の型が無い */
type WithNavigation = Window & { navigation?: { currentEntry: NavigationHistoryEntry | null } }

const pageUrl = () => window.location.pathname + window.location.search

/**
 * いまの履歴の印。同じ一覧を2回開いたときも、別々に覚えられる。印の無いブラウザもある。
 * iPhone の Safari（iOS 26.5）では、Next が履歴を書き直すたびに、同じ履歴でも別の印に変わる（戻ったあと、出欠を答えたあと）
 */
const entryKey = () => (window as WithNavigation).navigation?.currentEntry?.key

/** 見ている位置を、印と URL の両方で覚える。印が変わっていたら、URL のほうを使う */
function remember(places: Map<string, number>): void {
  for (const name of [entryKey(), pageUrl()]) if (name) places.set(name, window.scrollY)
}

/**
 * 「戻る」「進む」で着いたページを、見ていた位置に戻す。
 * ふだんはブラウザが戻す。ただし、出欠やコメントを送ると、Next は覚えていたページを捨てるので、戻った先を読み込み直す。
 * その間は開いていたページのままで、ブラウザが戻す位置は、そのページの長さまでで切られる。だから、出そろってからもう一度戻す。
 * @param location 出ているページ。本文が入れ替わると変わる
 */
export function useReturnPlace(location: string): void {
  const places = useRef(new Map<string, number>())
  const returning = useRef<{ url: string; top: number } | null>(null)
  const shown = useRef('')

  useEffect(() => {
    const onScroll = () => {
      // 着くのを待つ間は、ブラウザが切った位置に動く。それで覚え直さない
      if (!returning.current) remember(places.current)
    }
    const onPopState = () => {
      const url = pageUrl()
      const top = places.current.get(entryKey() ?? url) ?? places.current.get(url)
      // 写真を閉じたときなど、ページが変わらない「戻る」では何もしない
      returning.current = top === undefined || url === shown.current ? null : { url, top }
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
    shown.current = pageUrl()
    const place = returning.current
    returning.current = null
    // 待っている間に、別のページへ移ったときは戻さない。印は変わることがあるので、URL で見分ける
    if (place?.url === pageUrl()) window.scrollTo({ top: place.top, behavior: 'instant' })
    // 一度も動かさずに、次のページを開くこともある
    remember(places.current)
  }, [location])
}
