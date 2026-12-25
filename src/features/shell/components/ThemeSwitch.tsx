'use client'

import { useSyncExternalStore } from 'react'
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

/**
 * 配色の切り替え（標準の明るい配色 ⇔ 紫の配色）。選んだ配色は、その端末に覚えさせる。
 * 読み込み時の反映は、<head> の THEME_BOOT_SCRIPT が先に済ませている。
 */
export function ThemeSwitch() {
  // サーバーは端末の設定を知らないので、標準の配色として描く。ブラウザで読み込んだあとに、実際の配色に合わせる
  const theme = useSyncExternalStore<Theme>(subscribe, current, () => 'light')

  function choose(next: Theme) {
    apply(next)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // 保存できない端末では、このページを開いている間だけ切り替わる
    }
    window.dispatchEvent(new Event(THEME_EVENT))
  }

  return (
    <button type="button" className="linklike" onClick={() => choose(theme === 'purple' ? 'light' : 'purple')}>
      {theme === 'purple' ? '明るい配色にする' : '紫の配色にする'}
    </button>
  )
}
