'use client'

import { useEffect, useLayoutEffect, useRef } from 'react'

/** Navigation API。iOS 26.1 までの Safari などには無い。TypeScript には、まだ `window.navigation` の型が無い */
type WithNavigation = Window & { navigation?: { currentEntry: NavigationHistoryEntry | null } }

const pageUrl = () => window.location.pathname + window.location.search

/** いまの履歴の印。同じ一覧を2回開いたときも、別々に覚えられる。印の無いブラウザでは、URL で見分ける */
const entryKey = () => (window as WithNavigation).navigation?.currentEntry?.key ?? pageUrl()

// 調べるための記録（あとで外す）
type Noted = Window & { places?: string[]; variant?: string }
function note(what: string) {
  const w = window as Noted
  w.places ??= []
  w.places.push(`${Math.round(performance.now())} ${what} 印${entryKey().slice(-4)} ${window.location.pathname.slice(-5)}${window.location.hash ? '#' : ''} y${Math.round(window.scrollY)} 長さ${document.documentElement.scrollHeight}`)
}

/**
 * 「戻る」「進む」で着いたページを、見ていた位置に戻す。
 * ふだんはブラウザが戻す。ただし、出欠やコメントを送ると、Next は覚えていたページを捨てるので、戻った先を読み込み直す。
 * その間は開いていたページのままで、ブラウザが戻す位置は、そのページの長さまでで切られる。だから、出そろってからもう一度戻す。
 * @param location 出ているページ。本文が入れ替わると変わる
 */
export function useReturnPlace(location: string): void {
  const places = useRef(new Map<string, number>())
  const returning = useRef<{ key: string; top: number } | null>(null)
  const shown = useRef('')

  useEffect(() => {
    const onScroll = () => {
      // 着くのを待つ間は、ブラウザが切った位置に動く。それで覚え直さない
      note(`scroll${returning.current ? '（待ち）' : ''}`)
      if (!returning.current) places.current.set(entryKey(), window.scrollY)
    }
    const onPopState = () => {
      const key = entryKey()
      const top = places.current.get(key)
      // 写真を閉じたときなど、ページが変わらない「戻る」では何もしない
      returning.current = top === undefined || pageUrl() === shown.current ? null : { key, top }
      note(`popstate 覚え${top} 待ち${returning.current !== null}`)
      const end = performance.now() + 2500
      let last = -1
      const watch = () => {
        if (Math.round(window.scrollY) !== last) note('  描画')
        last = Math.round(window.scrollY)
        if (performance.now() < end) requestAnimationFrame(watch)
      }
      requestAnimationFrame(watch)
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
    // 待っている間に、別のページへ移ったときは戻さない
    note(`入れ替わり 待ち${place?.top}（印${place?.key.slice(-4)}）`)
    if (place?.key === entryKey()) window.scrollTo({ top: place.top, behavior: 'instant' })
    note('  戻したあと')
    if (place && (window as Noted).variant === 'b') {
      const end = performance.now() + 1000
      const again = () => {
        if (Math.abs(window.scrollY - place.top) > 2) {
          note('  ずれた → もう一度')
          window.scrollTo({ top: place.top, behavior: 'instant' })
        }
        if (performance.now() < end) requestAnimationFrame(again)
      }
      requestAnimationFrame(again)
    }
    // 一度も動かさずに、次のページを開くこともある
    places.current.set(entryKey(), window.scrollY)
  }, [location])
}
