'use client'

import { useLayoutEffect, useSyncExternalStore } from 'react'
import { transitionView } from '@/lib/view-transition'
import { THEME_STORAGE_KEY, themeFromStored, type Theme } from '../shell.logic'

/** 配色が変わったことを、同じページのほかの ThemeSwitch に伝える合図 */
const THEME_EVENT = 'bold-theme-change'

function apply(theme: Theme): void {
  if (theme === 'purple') document.documentElement.dataset.theme = 'purple'
  else delete document.documentElement.dataset.theme
}

function current(): Theme {
  return themeFromStored(document.documentElement.dataset.theme)
}

/** 端末が覚えている配色。読めない端末では null */
function stored(): string | null {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function subscribe(onChange: () => void): () => void {
  // ほかのタブで切り替えたら、このタブも合わせる
  const onStorage = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY) return
    apply(themeFromStored(event.newValue))
    onChange()
  }
  window.addEventListener(THEME_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(THEME_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

/** 新しい配色を、押した場所から円形に広げて見せる */
function reveal(from: DOMRect, change: () => void): void {
  const root = document.documentElement
  root.dataset.transition = 'theme'
  const done = () => delete root.dataset.transition
  const transition = transitionView(change)
  if (!transition) {
    done()
    return
  }
  const x = from.left + from.width / 2
  const y = from.top + from.height / 2
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  transition.ready.then(
    () => root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] }, { duration: 520, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' }),
    () => {}
  )
  transition.finished.then(done, done)
}

/**
 * 配色の切り替え（標準の明るい配色 ⇔ 紫の配色）。選んだ配色は、その端末に覚えさせる。
 * 読み込み時の反映は、<head> の THEME_BOOT_SCRIPT が先に済ませている。
 */
export function ThemeSwitch() {
  // サーバーは端末の設定を知らないので、標準の配色として描く。ブラウザで読み込んだあとに、実際の配色に合わせる
  const theme = useSyncExternalStore<Theme>(subscribe, current, () => 'light')

  // React が画面全体を作り直すと、<html> に付けた配色の印が外れる。描かれる前に付け直す
  useLayoutEffect(() => {
    if (themeFromStored(stored()) === current()) return
    apply(themeFromStored(stored()))
    window.dispatchEvent(new Event(THEME_EVENT))
  }, [])

  function choose(next: Theme, from: DOMRect) {
    reveal(from, () => {
      apply(next)
      window.dispatchEvent(new Event(THEME_EVENT))
    })
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // 保存できない端末では、このページを開いている間だけ切り替わる
    }
  }

  return (
    <button type="button" className="linklike" onClick={(event) => !document.documentElement.dataset.transition && choose(theme === 'purple' ? 'light' : 'purple', event.currentTarget.getBoundingClientRect())}>
      {theme === 'purple' ? '明るい配色にする' : '紫の配色にする'}
    </button>
  )
}
