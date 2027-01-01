'use client'

import { useEffect, useLayoutEffect } from 'react'
import { pageUrl } from '../navigation.client'

/**
 * 同じページの中へ飛ぶリンク（`#…`）で、Next が面倒を見ないところを補う。
 * @param location 出ているページ。本文が入れ替わると変わる
 */
export function useSamePageLinks(location: string): void {
  // ふつうの <a href="#…"> で足された履歴には、Next の印が無い。別のページからそこへ「戻る」と、Next は何もせず、URL だけが変わる
  useLayoutEffect(() => {
    const [page, state] = [pageUrl(), window.history.state]
    const onPopState = (event: PopStateEvent) => {
      if (event.state !== null) return
      // 飛んだところなら、このページの印を付けておく。画面の準備の前に飛ぶと、飛ぶ前の履歴に印が無いまま残る。別のページからそこへ戻ったときは、読み込み直す
      if (pageUrl() === page) window.history.replaceState(state, '')
      else window.location.reload()
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [location])

  // Link は、行き先がいまの URL と同じだと飛ばない（飛んだあと、上に戻ってもう一度押したとき）
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null
      // Link でないものは、ブラウザが飛ばす
      if (link?.hash && link.href === window.location.href && event.defaultPrevented) document.getElementById(link.hash.slice(1))?.scrollIntoView()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}
