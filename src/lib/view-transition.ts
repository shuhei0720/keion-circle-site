'use client'

import { flushSync } from 'react-dom'

type Transition = { ready: Promise<void>; finished: Promise<void> }
type TransitionDocument = Document & { startViewTransition?: (update: () => void) => Transition }

/** 動きを出してよい端末か（「動きを減らす」設定の人には出さない） */
export function motionAllowed(): boolean {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * 画面の変化を、前の見た目からなめらかにつなぐ。
 * 対応していないブラウザと「動きを減らす」設定の端末では、そのまま変える（戻り値は null）
 */
export function transitionView(update: () => void): Transition | null {
  const target = document as TransitionDocument
  if (!target.startViewTransition || !motionAllowed()) {
    update()
    return null
  }
  // 続けて操作して途中で打ち切られたときの知らせは、画面の変化には関わらないので拾って捨てる
  const transition = target.startViewTransition(() => flushSync(update))
  transition.ready.catch(() => {})
  transition.finished.catch(() => {})
  return transition
}
